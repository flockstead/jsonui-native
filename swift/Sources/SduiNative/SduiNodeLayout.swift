#if canImport(SwiftUI)
import Foundation
import SwiftUI

extension SduiComponent {
    /// `padding` をスクロールの内側（項目の並びの外側）に付けるか（`list`・`grid`。仕様 14.1 節）。
    var padsInsideScroll: Bool {
        switch self {
        case .list, .grid: true
        default: false
        }
    }

    /// `column` / `row`（[parentAxis]）の中で、ほかの子を測った残りを分け合うか。判定はコアの
    /// ``SduiComponent/stretches(style:axis:mainUnbounded:emptyFills:)``（SwiftUI の並べ方は上限の無い向きでは分け合う子も
    /// 中身の大きさで測るので、`mainUnbounded` は渡さない）。親が並べる向きを持たなければ分け合わない。
    func stretches(style: SduiStyle, parentAxis: SduiAxis?, emptyFills: @autoclosure () -> Bool = false) -> Bool {
        guard let parentAxis else { return false }
        return stretches(style: style, axis: parentAxis, emptyFills: emptyFills())
    }

    /// 交わる向きの `scroll` で主軸の長さが無いか（コアの ``SduiComponent/hugsCrossAxis(style:axis:)``）。
    func hugsCrossAxis(style: SduiStyle, parentAxis: SduiAxis?) -> Bool {
        guard let parentAxis else { return false }
        return hugsCrossAxis(style: style, axis: parentAxis)
    }

    /// 交わる向きをほかの子に合わせるか（コアの ``SduiComponent/followsCrossAxis(style:axis:)``）。
    func followsCrossAxis(style: SduiStyle, parentAxis: SduiAxis?) -> Bool {
        guard let parentAxis else { return false }
        return followsCrossAxis(style: style, axis: parentAxis)
    }

    /// 押した場所で、`stack` の下に重なった兄弟へ押す操作を通さないもの（Compose の `blocksTapsBelow` と同じ判定。仕様 13 節）。
    /// 自分で何かを描くもの（`text`・`image`・`video`・`map`・`icon`・`divider`・`markdown`・`html`・`progress`・`skeleton`・`qrCode`・`barcode`・`table`）と、塗り・すりガラスのあるもの。
    /// 止めるのはノードの枠全体（`padding` を含む）で、描いた所だけではない（`width: fill` の短い文字の空いた所も止める）。
    /// 塗りの無い `column`・`row`・`stack`・`spacer` の空いた所と、`border` だけの枠の内側は通す。
    func blocksTapsBelow(style: SduiStyle) -> Bool {
        if style.background != nil || style.backgroundGradient != nil || style.material != nil { return true }
        switch self {
        case .text, .image, .video, .map, .icon, .divider, .markdown, .progress, .skeleton, .qrCode, .barcode, .table, .chart: return true
        default: return false
        }
    }

    /// 枠（`width`・`height`・`fill`）が中身より大きいときの中身の置き場所（仕様 12・13 節）。
    /// `column` は横を自分の揃え・縦は上、`row` は横は先頭・縦を自分の揃え、`stack` は自分の揃え。
    /// `text`・`button` は横を `textAlign`（無ければ先頭）・縦は上。それ以外は左上。
    func contentAlignment(textAlign: SduiTextAlign? = nil) -> Alignment {
        switch self {
        case let .column(column): Alignment(horizontal: column.alignment.horizontal, vertical: .top)
        case let .row(row): Alignment(horizontal: .leading, vertical: row.alignment.vertical)
        case let .marquee(marquee): Alignment(horizontal: .leading, vertical: marquee.alignment.vertical)
        case let .stack(stack): stack.alignment.alignment
        case .text, .button: Alignment(horizontal: (textAlign ?? .start).horizontal, vertical: .top)
        default: .topLeading
        }
    }
}

/// [SduiComponent.blocksTapsBelow] のノードの当たりを、枠全体の四角にする（何も描いていない所でも当たる）。
/// 外側（祖先）の `onTap`・スクロールは今までどおり受ける（当たりの形を決めるだけで、押す操作は受けない）。
///
/// [enabled] は式の値（`background` が null か色か）で変わるので、`if` で View の形を分けない。分けると、切り替えのたびに
/// 中身の木が作り直され、子の @State・スクロールの位置・フォーカスが消える。形を保ったまま、枠全体の当たりを
/// 後ろに敷いた透明な四角で取り、止めないときはその四角の当たりだけを切る。
struct SduiBlocksTapsBelow: ViewModifier {
    let enabled: Bool

    func body(content: Content) -> some View {
        content.background(Color.clear.contentShape(Rectangle()).allowsHitTesting(enabled))
    }
}

extension SduiNodeView {
    /// 項目も `empty` も頭・末尾も無い `list`・`grid`・`pager`・`swipeCards` か（何も描かず、場所も並びの間隔も取らない。仕様 14 節）。
    func drawsNothing(_ component: SduiComponent) -> Bool {
        let isEmpty = switch component {
        case let .list(list): list.entries.isEmpty && node.slots["header"] == nil && node.slots["footer"] == nil
        case let .grid(grid): grid.entries.isEmpty && node.slots["header"] == nil && node.slots["footer"] == nil
        case let .pager(pager): pager.entries.isEmpty
        case let .swipeCards(cards): cards.entries.isEmpty
        default: false
        }
        return isEmpty && node.slots["empty"] == nil
    }
}

/// 並べるもの（`column`・`row`・`stack`）を、親が渡す大きさより大きくしない（仕様 13 節のはみ出し）。
///
/// SwiftUI の `VStack`・`HStack`・`ZStack` は、はみ出す子の大きさまで広がる。Compose の `Column`・`Row`・`Box` は親の制約より
/// 大きくならず、はみ出す子を自分の揃えで置く。両方をそろえるため、渡された大きさに収め、中身を [alignment]（自分の揃え）で置く。
/// 中身が収まるときは、中身の大きさのまま（何も変えない）。
///
/// 収めるのは、親の並べる向き [parentAxis] と交わる向きだけ（`column` の中なら横、`row` の中なら縦、`stack`・ルートの中なら両方）。
/// 親の `VStack`・`HStack` は、並べる向きでは残りを子の数で割った大きさを順に提案するので、その向きで収めると、収まるはずの子まで
/// 縮んでしまう。並べる向きのはみ出しは決めない（仕様 13 節）。
///
/// 大きさが 0 の提案（縮められる下限を測るもの）と、無限・未指定の提案（`scroll` の中など）では収めない。
/// 0 に収めると、親が「いくらでも縮められる」と見て、中身の大きさを割り当てなくなる。
struct SduiContainerFrame: Layout {
    let alignment: Alignment
    let parentAxis: SduiAxis?

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let child = subviews.first else { return .zero }
        let size = child.sizeThatFits(proposal)
        return CGSize(
            width: parentAxis == .horizontal ? size.width : Self.fit(size.width, in: proposal.width),
            height: parentAxis == .vertical ? size.height : Self.fit(size.height, in: proposal.height)
        )
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let child = subviews.first else { return }
        // 測ったときと同じ提案で並べる（中身の大きさを提案し直すと、fill の子が広がり、文字の折り返しも変わる）。
        let size = child.sizeThatFits(proposal)
        let x: CGFloat = switch alignment.horizontal {
        case .center: bounds.midX - size.width / 2
        case .trailing: bounds.maxX - size.width
        default: bounds.minX
        }
        let y: CGFloat = switch alignment.vertical {
        case .center: bounds.midY - size.height / 2
        case .bottom: bounds.maxY - size.height
        default: bounds.minY
        }
        child.place(at: CGPoint(x: x, y: y), anchor: .topLeading, proposal: proposal)
    }

    /// 提案 [limit] が正の有限の値なら、[value] をそれ以下にする。
    static func fit(_ value: CGFloat, in limit: CGFloat?) -> CGFloat {
        guard let limit, limit.isFinite, limit > 0 else { return value }
        return min(value, limit)
    }
}

/// レイアウトのテストが、`id` の付いたノードの外枠を集める（共有の表 `schema/samples/layout/`）。
/// アプリには出さない。環境に入れたときだけ測る。
@MainActor
final class SduiFrameRecorder {
    private(set) var frames: [String: CGRect] = [:]

    func record(_ id: String, _ frame: CGRect) {
        frames[id] = frame
    }
}

private struct FrameRecorderKey: EnvironmentKey {
    static let defaultValue: SduiFrameRecorder? = nil
}

extension EnvironmentValues {
    var sduiFrameRecorder: SduiFrameRecorder? {
        get { self[FrameRecorderKey.self] }
        set { self[FrameRecorderKey.self] = newValue }
    }
}

/// ノードの外枠を測って記録する。記録先が無ければ何もしない。
struct SduiFrameProbe: View {
    let id: String
    @Environment(\.sduiFrameRecorder) private var recorder

    var body: some View {
        if let recorder {
            GeometryReader { proxy in
                let _ = recorder.record(id, proxy.frame(in: .global))
                Color.clear
            }
        }
    }
}

extension SduiAlignment {
    var horizontal: HorizontalAlignment {
        switch self {
        case .start: .leading
        case .center: .center
        case .end: .trailing
        }
    }

    var vertical: VerticalAlignment {
        switch self {
        case .start: .top
        case .center: .center
        case .end: .bottom
        }
    }
}

extension SduiStackAlignment {
    var alignment: Alignment {
        switch self {
        case .topStart: .topLeading
        case .top: .top
        case .topEnd: .topTrailing
        case .start: .leading
        case .center: .center
        case .end: .trailing
        case .bottomStart: .bottomLeading
        case .bottom: .bottom
        case .bottomEnd: .bottomTrailing
        }
    }
}
#endif

#if canImport(SwiftUI)
/// button の見た目。押したとき・押せないときの見た目を SwiftUI に任せない（押せないときの 0.4 はノードで掛ける。仕様 13 節）。
struct SduiButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
    }
}

extension View {
    /// `action` があれば引っ張って更新できるようにする（iOS 標準の `refreshable`。インジケータは `action` が終わるまで出る）。
    @ViewBuilder
    func sduiRefreshable(_ action: (@Sendable () async -> Void)?) -> some View {
        if let action {
            refreshable { await action() }
        } else {
            self
        }
    }
}

private struct ScrollingAxesKey: EnvironmentKey {
    static let defaultValue: Set<SduiAxis> = []
}

private struct UnboundedAxesKey: EnvironmentKey {
    static let defaultValue: Set<SduiAxis> = []
}

extension EnvironmentValues {
    /// 外側の `scroll` がスクロールさせている向き。
    var sduiScrollingAxes: Set<SduiAxis> {
        get { self[ScrollingAxesKey.self] }
        set { self[ScrollingAxesKey.self] = newValue }
    }

    /// 外側の `scroll`・`marquee` が並べていて、大きさに上限の無い向き（``sduiScrollingAxes`` から、間にその向きの固定の大きさ
    /// （`width`・`height`・`aspectRatio`）か上限（`maxWidth`・`maxHeight`）を持つノードがある向きを外したもの。Compose の `LocalSduiUnboundedAxes` と、スクロールが
    /// 測る制約の上限の有無に当たる）。`scroll`・`list`・`grid` は、この向きに動くときだけ自分ではスクロールせずに並べる（仕様 13 節）。
    var sduiUnboundedAxes: Set<SduiAxis> {
        get { self[UnboundedAxesKey.self] }
        set { self[UnboundedAxesKey.self] = newValue }
    }
}

/// `onTap` を書けば枠全体（padding・背景を含む）が押せるもの。`button` は自分で押せる。入力系・`scroll`・繰り返し・
/// カスタムコンポーネント・`zoomable` の `image`（押す操作は拡大に使う）は対象外（仕様 13 節。Compose の `tapsByFrame` と同じ）。
extension SduiComponent {
    var tapsByFrame: Bool {
        switch self {
        case .text, .icon, .column, .row, .stack: return true
        case let .image(image): return !image.zoomable
        default: return false
        }
    }
}

/// 使えないときに、ノードの背景・枠線・`padding` を含めて全体を不透明度 0.4 で描く入力（仕様 13.1 節。`button` と同じ）。
/// ライブラリが描く入力（`picker`・`datePicker`・`calendar`・`checkbox` の `toggle`・範囲の `slider`）だけ。OS の部品
/// （`switch` の `toggle`・1 つの値の `slider`）は OS の使えない見た目のままにする（重ねて薄くすると見えなくなるため）。
/// 薄くするのは描く側（`SduiNodeView`）で、スタイルを掛けた外側に掛ける（Compose の入力と同じ形）。
extension SduiComponent {
    var dimsWhenDisabled: Bool {
        switch self {
        case let .picker(picker): return picker.disabled || picker.bind == nil
        case let .datePicker(picker): return picker.disabled || picker.bind == nil
        case let .calendar(calendar): return calendar.disabled || calendar.bind == nil
        case let .toggle(toggle): return toggle.variant == .checkbox && (toggle.disabled || toggle.bind == nil)
        case let .slider(slider): return slider.isRange && (slider.disabled || slider.bind == nil || !(slider.max > slider.min))
        default: return false
        }
    }
}

extension SduiStyle {
    /// スタイルが自分の枠の大きさを決めるか（`width`・`height` とその下限・上限、`aspectRatio`・`padding`・`ignoresSafeArea` のどれかがある）。
    /// 無ければ（背景・枠線・角丸・影・opacity などの見た目だけなら）、`async` は自分の枠を持たず、中身が親の並びに直に置いたように
    /// 大きさを決める（仕様 14.2 節。Compose の `ownsFrame` と同じ判定）。
    var ownsFrame: Bool {
        width != nil || height != nil || limitsSize || aspectRatio != nil || padding != nil || ignoresSafeArea != nil
    }

    /// 幅・高さの下限か上限があるか（数の幅・高さには、読むときに当て終わっている。仕様 12 節）。
    var limitsSize: Bool {
        minWidth != nil || maxWidth != nil || minHeight != nil || maxHeight != nil
    }

    /// `props` に下限・上限のキーがあるか（値が `null` でも）。枠で包むかをこれで決め、式の値が変わっても包み方を変えない
    /// （包み方が変わると、中身の状態・スクロールの位置・フォーカスが作り直される）。
    static func writesLimits(_ props: [String: JsonValue]) -> Bool {
        ["minWidth", "maxWidth", "minHeight", "maxHeight"].contains { props[$0] != nil }
    }

    /// 下限・上限を外した写し。
    var withoutLimits: SduiStyle {
        var style = self
        style.minWidth = nil
        style.maxWidth = nil
        style.minHeight = nil
        style.maxHeight = nil
        return style
    }

    /// 既定の大きさ [length] の部品が使う長さ。上限（余白を引いたもの）より大きくしない（Compose は制約で縮む）。
    func fitted(_ length: Double, _ axis: SduiAxis) -> CGFloat {
        let padded = switch axis {
        case .horizontal: maxWidth.map { $0 - (padding?.start ?? 0) - (padding?.end ?? 0) }
        case .vertical: maxHeight.map { $0 - (padding?.top ?? 0) - (padding?.bottom ?? 0) }
        }
        return CGFloat(max(0, min(length, padded ?? length)))
    }

    /// 並べる向き [axis] の上限。残りを分け合う子は、分けた長さとこの長さの小さい方になる（余りはほかの子に配らない。仕様 13 節）。
    func maxLength(_ axis: SduiAxis?) -> CGFloat? {
        switch axis {
        case .horizontal?: maxWidth.map { CGFloat($0) }
        case .vertical?: maxHeight.map { CGFloat($0) }
        case nil: nil
        }
    }
}

extension SduiStyle {
    /// 固定の大きさで上限ができる向き（`width` の数・`maxWidth` は横、`height` の数・`maxHeight` は縦、`aspectRatio` は両方）。外側の `scroll` の中でも、
    /// このノードの中（と自分）はその向きに上限がある（``SwiftUI/EnvironmentValues/sduiUnboundedAxes``。仕様 13 節）。
    var boundedAxes: Set<SduiAxis> {
        if aspectRatio != nil { return [.horizontal, .vertical] }
        var axes: Set<SduiAxis> = []
        if maxWidth != nil { axes.insert(.horizontal) }
        if maxHeight != nil { axes.insert(.vertical) }
        if case .fixed = width { axes.insert(.horizontal) }
        if case .fixed = height { axes.insert(.vertical) }
        return axes
    }
}
#endif
