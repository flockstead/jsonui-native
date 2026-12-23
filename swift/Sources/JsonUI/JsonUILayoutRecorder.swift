#if canImport(SwiftUI)
import Foundation
import JsonUICore
import SwiftUI

/// 描いた各ノードの配置を集める記録係（見本の画面の配置の検査。#1075。Compose の `JsonUILayoutRecorder` と同じ役目）。
/// ``View/jsonUILayoutRecording(_:)`` を付けた中で描いた ``JsonUIView`` が、置いたノードごとに 1 つずつ ``Frame`` を残す
/// （同じノードを置き直したら最後のもの。描かなくなったノードは消す）。
///
/// テストのためのもので、アプリの描画には使わない（記録係が無ければ何も測らない）。
///
/// Compose と違う所：SwiftUI は文字が … で切れたかを外に出さないので、`maxLines` を書いていない `text` は、同じ文字を同じ幅で
/// 高さを決めずに描いた大きさと比べて ``Frame/truncated`` を決める（Compose は文字の配置の結果から読むので持たない）。
/// 先祖の枠で切った見えている所（Compose の `visibleBounds`）は持たない（使う側が先祖の枠から決める）。
@MainActor
public final class JsonUILayoutRecorder {
    /// 1 つのノードの配置。座標は窓の pt（`global`）。
    public struct Frame: Sendable, CustomStringConvertible {
        /// ノードの場所（`body.children.0`）。
        public let location: String
        /// 囲む `list` / `grid` などの項目のキー（外側から順）。同じテンプレートの項目を見分ける。
        public let itemKeys: [String]
        /// ノードの `type`（部品を使うノードは展開した中身の `type`）。
        public let type: String
        /// ノードの `id`（無ければ nil）。
        public let id: String?
        /// 置いた外枠（padding・背景を含む）。
        public let bounds: CGRect
        /// JSON の `props.maxLines`（名前付きのスタイルを重ねた後。書いていなければ nil）。
        public let maxLines: Int?
        /// 評価した `props` の `text`（無ければ `title`、それも無ければ `label`）。文字でなければ nil。
        public let text: String?
        /// `maxLines` を書いていない `text` が、置いた枠に収まらず切れているか（測っていなければ nil）。
        public let truncated: Bool?
        /// JSON に書いた文字の色（`props.color`。テーマ・見た目の明暗を通した後の sRGB）。書いていない・グラデーションなら nil
        /// （文字が地に溶けていないかの検査。#1107。Compose は描いた文字の配置から色を読むので持たない）。
        public var textColor: JsonUIColor?
        /// 塗りの色（`props.background` の 1 色。テーマ・見た目の明暗を通した後）。書いていない・グラデーションなら nil
        /// （塗った印が地に溶けていないかの検査。#1107）。
        public var background: JsonUIColor?
        /// 行数を決めていない文字が、1 行で描いた幅が置いた幅に収まらず、次の行へ折り返しているか（測っていなければ nil。
        /// 短い札・ボタンの文字が幅を取られて「受け取 / る」と割れた崩れの検査。#1075）。
        public var wrapped: Bool?
        /// レンダラが解いたこのノードのスタイル（名前付きのスタイル・テーマ・部品ごとの直しを通した後。値の動きは SwiftUI が描くときに掛ける。list・grid の
        /// padding をスクロールの内側へ移す・button のスタイルをラベルに掛けるといった、枠に掛ける前の付け替えは含まない）。
        /// 描画の記録（部品が使った塗り・角丸・余白などを文字で書き出して比べる検査。#1107。Compose と同じ）が読む。
        public var style: JsonUIStyle?
        /// レンダラがこのノードの文字に使う見た目（名前付きのスタイル・テーマを通した後。描画の記録が読む。#1107）。
        public var textStyle: JsonUITextStyle?
        /// 評価した `props`（名前付きのスタイルを重ねた後）。揃え・大きさの指定と描いた枠を比べる検査（#1075）が読む。
        public var props: [String: JsonValue] = [:]

        public init(
            location: String, itemKeys: [String], type: String, id: String?, bounds: CGRect, maxLines: Int?, text: String?,
            truncated: Bool? = nil
        ) {
            self.location = location
            self.itemKeys = itemKeys
            self.type = type
            self.id = id
            self.bounds = bounds
            self.maxLines = maxLines
            self.text = text
            self.truncated = truncated
        }

        public var description: String {
            "Frame(\(type) at \(location)\(itemKeys.isEmpty ? "" : "\(itemKeys)")\(id.map { " #\($0)" } ?? ""): \(bounds))"
        }
    }

    private var recorded: [String: Frame] = [:]
    /// キーごとに、最後に記録したプローブ（同じ場所のノードを作り直したとき、古いプローブの onDisappear が新しい記録を消さないように）。
    private var owners: [String: UUID] = [:]
    private var order: [String] = []
    /// 文字の高さ（置いた枠・高さを決めずに描いたとき）。枠より先に測れることがあるので、ノードとは別に持つ。
    private var textHeights: [String: TextFit] = [:]

    /// 文字を測った長さ。`placed`・`needed` は高さ（1 行の文字は幅）、`placedWidth`・`idealWidth` は行数を決めていない文字の
    /// 置いた幅と 1 行で描いた幅。
    private struct TextFit {
        var placed: CGFloat = 0
        var needed: CGFloat = 0
        /// 行数を決めていない文字を、親が置くときに出した幅で高さを決めずに測った高さ（測っていなければ nil）。
        var neededAtProposal: CGFloat?
        var placedWidth: CGFloat?
        var idealWidth: CGFloat?

        /// 置いた枠に収まらず切れているか。行数を決めていない文字は、置いた幅＋1 で測った高さと、親が置くときに出した幅で
        /// 測った高さの小さい方で見る。文字は与えた幅で改行の位置が変わり、置いた枠の幅（行のいちばん長い幅）で測り直すと
        /// 行が増えることがある（#1112。日本語と英字が混ざる説明文が、幅 370 で 3 行・幅 349.67 だったのに、幅 350.67 では
        /// 4 行になった）。Lazy の並びの中は置く提案が途中の値のことがあるので、片方だけでは決めない。縁・丸めのゆらぎ（1pt 未満）は
        /// 切れとみなさない。
        var truncated: Bool {
            min(needed, neededAtProposal ?? needed) > placed + 1
        }
    }

    public init() {}

    /// 記録した配置（初めて置いた順）。
    public var frames: [Frame] {
        order.compactMap { key in
            guard let frame = recorded[key] else { return nil }
            guard let heights = textHeights[key] else { return frame }
            // 縁・丸めのゆらぎ（1pt 未満）は切れとみなさない。
            var measured = Frame(
                location: frame.location, itemKeys: frame.itemKeys, type: frame.type, id: frame.id, bounds: frame.bounds,
                maxLines: frame.maxLines, text: frame.text, truncated: heights.truncated
            )
            measured.textColor = frame.textColor
            measured.background = frame.background
            measured.props = frame.props
            measured.style = frame.style
            measured.textStyle = frame.textStyle
            if let placedWidth = heights.placedWidth, let idealWidth = heights.idealWidth { measured.wrapped = idealWidth > placedWidth + 1 }
            return measured
        }
    }

    func record(_ frame: Frame, probe: UUID) {
        let key = Self.key(frame.location, frame.itemKeys)
        owners[key] = probe
        if recorded.updateValue(frame, forKey: key) == nil, !order.contains(key) { order.append(key) }
    }

    /// 文字を置いた枠の長さ（`placed`）か、大きさを決めずに描いた長さ（`needed`）を残す。2 つは別の GeometryReader が測る
    /// （片方の大きさだけが変わったときに、もう片方の古い値と組まないように、それぞれ変わったときに書く）。
    func recordText(
        location: String, itemKeys: [String], placed: CGFloat? = nil, needed: CGFloat? = nil, neededAtProposal: CGFloat? = nil,
        placedWidth: CGFloat? = nil, idealWidth: CGFloat? = nil
    ) {
        let key = Self.key(location, itemKeys)
        var fit = textHeights[key] ?? TextFit()
        if let placed { fit.placed = placed }
        if let needed { fit.needed = needed }
        if let neededAtProposal { fit.neededAtProposal = neededAtProposal }
        if let placedWidth { fit.placedWidth = placedWidth }
        if let idealWidth { fit.idealWidth = idealWidth }
        textHeights[key] = fit
    }

    func forget(location: String, itemKeys: [String], probe: UUID) {
        let key = Self.key(location, itemKeys)
        guard owners[key] == probe else { return }
        owners[key] = nil
        recorded[key] = nil
        textHeights[key] = nil
        order.removeAll { $0 == key }
    }

    private static func key(_ location: String, _ itemKeys: [String]) -> String {
        ([location] + itemKeys).joined(separator: "\u{0}")
    }
}

extension View {
    /// この中で描いた ``JsonUIView`` のノードの配置を `recorder` に集める（テスト用。#1075）。
    public func jsonUILayoutRecording(_ recorder: JsonUILayoutRecorder) -> some View {
        environment(\.jsonUILayoutRecorder, recorder)
    }
}

private struct LayoutRecorderKey: EnvironmentKey {
    static let defaultValue: JsonUILayoutRecorder? = nil
}

extension EnvironmentValues {
    var jsonUILayoutRecorder: JsonUILayoutRecorder? {
        get { self[LayoutRecorderKey.self] }
        set { self[LayoutRecorderKey.self] = newValue }
    }
}

/// ノードの外枠を測って記録係に残す。記録係が無ければ何もしない。描かなくなったら記録から消す。
struct JsonUILayoutProbe: View {
    let location: String
    let itemKeys: [String]
    let type: String
    let id: String?
    /// 評価した `props`（名前付きのスタイルを重ねた後）。記録係があるときだけ読む。
    let props: [String: JsonValue]
    let propsLocation: String
    let theme: JsonUITheme?
    /// レンダラがこのノードに掛けたスタイル（描画の記録。#1107）。
    var style: JsonUIStyle? = nil
    @Environment(\.jsonUILayoutRecorder) private var recorder
    /// 前もって組んだだけでスクロールの枠の外にある行（``JsonUIPrebuiltScrollContent``）の中では測らない。`LazyVStack` が組まない行と
    /// 同じに、記録に残さず、枠から出たら消す（`if` が外れて `onDisappear` が走る）。毎フレーム組んだ行の全部を測ると重い（#1046）。
    @Environment(\.jsonUIRowInBounds) private var shown
    /// このプローブの印（``JsonUILayoutRecorder/forget(location:itemKeys:probe:)`` が、後から記録したプローブの枠を消さないように）。
    @State private var probe = UUID()

    var body: some View {
        if let recorder, shown {
            let textStyle = JsonUITextStyle.resolve(props, location: propsLocation, theme: theme, report: nil)
            let maxLines = textStyle.maxLines
            let background = JsonUIStyle.resolve(props, location: propsLocation, theme: theme, report: nil).background
            let text: String? = {
                guard case let .string(value)? = props["text"] ?? props["title"] ?? props["label"] else { return nil }
                return value
            }()
            GeometryReader { proxy in
                let _ = recorder.record(JsonUILayoutRecorder.Frame(
                    location: location, itemKeys: itemKeys, type: type, id: id, bounds: proxy.frame(in: .global),
                    maxLines: maxLines, text: text
                ).with(textColor: textStyle.colorGradient == nil ? textStyle.color : nil, background: background, props: props)
                    .painted(style: style, textStyle: textStyle), probe: probe)
                Color.clear
            }
            .onDisappear { recorder.forget(location: location, itemKeys: itemKeys, probe: probe) }
        }
    }
}

/// 文字が切れていないかを測るノード（`text` はそのノード、`picker`・`datePicker` の中の文字はその部品のノード）。
struct JsonUILayoutOwner: Equatable {
    let location: String
    let itemKeys: [String]
}

private struct LayoutOwnerKey: EnvironmentKey {
    static let defaultValue: JsonUILayoutOwner? = nil
}

extension EnvironmentValues {
    /// 中に文字を描く部品（`picker`・`datePicker`）が、中の文字の切れを残す先のノード。
    var jsonUILayoutOwner: JsonUILayoutOwner? {
        get { self[LayoutOwnerKey.self] }
        set { self[LayoutOwnerKey.self] = newValue }
    }
}

/// 文字が置いた枠に収まっているかを測る。同じ文字（`measured`）を見えないように描き、置いた枠と比べる。
/// 行数を決めていない文字は高さを決めずに測った高さ（置いた幅＋1 と、親が置くときに出した幅の 2 つ）を、1 行の文字
/// （`singleLine`）は幅を決めずに描いた幅を比べる。残す先は `owner`（nil なら環境の ``EnvironmentValues/jsonUILayoutOwner``）。記録係が無ければ何もしない。
struct JsonUITextFitProbe<Measured: View>: ViewModifier {
    var owner: JsonUILayoutOwner? = nil
    let enabled: Bool
    var singleLine = false
    let measured: Measured
    @Environment(\.jsonUILayoutRecorder) private var recorder
    @Environment(\.jsonUILayoutOwner) private var environmentOwner
    /// 前もって組んだだけでスクロールの枠の外にある行の中では測らない（``JsonUILayoutProbe`` と同じ。#1046）。中身の形は変えず、
    /// 測る所だけを外す（枠に入ったときに文字を作り直さないように）。
    @Environment(\.jsonUIRowInBounds) private var shown

    func body(content: Content) -> some View {
        if let recorder, enabled, let owner = owner ?? environmentOwner {
            if singleLine {
                content.background(alignment: .topLeading) {
                    if shown {
                        GeometryReader { placed in
                            let _ = recorder.recordText(location: owner.location, itemKeys: owner.itemKeys, placed: placed.size.width)
                            // 幅を決めずに描いた幅。
                            measured
                                .fixedSize(horizontal: true, vertical: false)
                                .background {
                                    GeometryReader { needed in
                                        let _ = recorder.recordText(location: owner.location, itemKeys: owner.itemKeys, needed: needed.size.width)
                                        Color.clear
                                    }
                                }
                                .hidden()
                        }
                        .accessibilityHidden(true)
                    }
                }
            } else {
                // 要る高さは、置いた幅＋1 と、親が置くときに出した幅の 2 つで測る（``JsonUILayoutRecorder`` の TextFit.truncated）。
                JsonUITextFitLayout(needed: { height in
                    guard shown else { return }
                    // 並べ方は主スレッドで描いている間に呼ばれる。
                    MainActor.assumeIsolated {
                        recorder.recordText(location: owner.location, itemKeys: owner.itemKeys, neededAtProposal: height)
                    }
                }) {
                    content
                }
                .background(alignment: .topLeading) {
                    if shown {
                        GeometryReader { placed in
                            let _ = recorder.recordText(
                                location: owner.location, itemKeys: owner.itemKeys, placed: placed.size.height, placedWidth: placed.size.width
                            )
                            // 置いた幅で高さを決めずに描いた高さ（置いた幅ちょうどだと、小数の丸めで 1 語だけ次の行へ折れることがあるので 1pt の余裕）。
                            measured
                                .fixedSize(horizontal: false, vertical: true)
                                .background {
                                    GeometryReader { needed in
                                        let _ = recorder.recordText(location: owner.location, itemKeys: owner.itemKeys, needed: needed.size.height)
                                        Color.clear
                                    }
                                }
                                .frame(width: placed.size.width + 1, alignment: .topLeading)
                                .hidden()
                            // 行数を決めていない文字を 1 行で描いた幅（置いた幅より広ければ、折り返している）。
                            measured
                                .fixedSize()
                                .background {
                                    GeometryReader { ideal in
                                        let _ = recorder.recordText(location: owner.location, itemKeys: owner.itemKeys, idealWidth: ideal.size.width)
                                        Color.clear
                                    }
                                }
                                .hidden()
                        }
                        .accessibilityHidden(true)
                    }
                }
            }
        } else {
            content
        }
    }
}

/// 中の 1 つの物をそのまま置き、置くときに出された幅で高さを決めずに測った高さを [needed] に渡す（``JsonUITextFitProbe``）。
/// 大きさ・位置は中の物のまま変えない。
private struct JsonUITextFitLayout: Layout {
    /// 測った高さを受ける（描いている間に主スレッドで呼ぶ）。
    let needed: (CGFloat) -> Void

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        subviews.first?.sizeThatFits(proposal) ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let subview = subviews.first else { return }
        subview.place(at: bounds.origin, anchor: .topLeading, proposal: proposal)
        needed(subview.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil)).height)
    }
}

extension JsonUILayoutRecorder.Frame {
    /// 文字の色を [textColor]、塗りの色を [background]、評価した props を [props] にしたもの。
    func with(textColor: JsonUIColor?, background: JsonUIColor?, props: [String: JsonValue]) -> Self {
        var frame = self
        frame.textColor = textColor
        frame.background = background
        frame.props = props
        return frame
    }

    /// 枠に掛けたスタイルを [style]、文字の見た目を [textStyle] にしたもの（描画の記録。#1107）。
    func painted(style: JsonUIStyle?, textStyle: JsonUITextStyle?) -> Self {
        var frame = self
        frame.style = style
        frame.textStyle = textStyle
        return frame
    }
}
#endif
