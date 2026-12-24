#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// 画面の中で `scrollTo`（仕様 9 節）が動かせる並び。自分でスクロールする `scroll`・`list`・`grid` が、出ている間 `id` で入る。
/// Kotlin の `SduiScrollTargets` と同じ。
///
/// - 同じ `id` の並びが 2 つ以上出ていれば、後に出たものを動かす。それが消えたら、まだ出ている中で後に出たものに戻る。
/// - `id` は Unicode スカラーの並びで比べる（NFC と NFD は別の `id`。Kotlin の `String` と同じ）。
/// - 行き先は次の描画の後に引く（同じ列の前の `setState` で増えた項目・出てきた並びが見えるように）。
/// - 動かし始めたら `handled`。並びが無い・行き先が無いなら `notHandled`（ランナーが報告して続ける）。
@MainActor
final class SduiScrollTargets {
    /// 行き先へ動かし始めたら `true`。行き先が無ければ `false`。
    typealias Scroller = @MainActor (SduiScrollRequest.Position, _ animated: Bool) -> Bool

    /// 出ていない `id` の並びが、`firstFit` の下にあるか（``SduiHiddenScrollTargets``）。
    private let hidden: (String) -> Bool

    init(hidden: @escaping (String) -> Bool = { _ in false }) {
        self.hidden = hidden
    }

    /// `id` ごとの、出た順の並び（最後のものを動かす）。
    private var entries: [[Unicode.Scalar]: [(token: UUID, scroll: Scroller)]] = [:]

    /// [id] の並びが出た。いちばん後に出たものにする。
    func register(_ id: String, token: UUID, _ scroll: @escaping Scroller) {
        let key = Array(id.unicodeScalars)
        var list = entries[key, default: []].filter { $0.token != token }
        list.append((token, scroll))
        entries[key] = list
    }

    /// 出ている並びの動かし方を、今の描画のものに差し替える（出た順は変えない。出ていなければ何もしない）。
    func update(_ id: String, token: UUID, _ scroll: @escaping Scroller) {
        let key = Array(id.unicodeScalars)
        guard var list = entries[key], let i = list.firstIndex(where: { $0.token == token }) else { return }
        list[i] = (token, scroll)
        entries[key] = list
    }

    /// [id] の並びが消えた。ほかの並び（[token] が違う）は残す。
    func unregister(_ id: String, token: UUID) {
        let key = Array(id.unicodeScalars)
        let list = (entries[key] ?? []).filter { $0.token != token }
        entries[key] = list.isEmpty ? nil : list
    }

    /// 次の描画を待ってから、今出ている [request] の `target` の並びを動かす。
    func scroll(_ request: SduiScrollRequest) async -> SduiActionResult {
        await Self.nextFrame()
        // 待つ間に列が取り消されたら動かさない（ランナーは取り消しとして抜ける。`SduiSwipeTargets`・Kotlin と同じ）。
        if Task.isCancelled { return .notHandled }
        return scrollNow(request)
    }

    /// 待たずに、今出ている並びを動かす。`firstFit` の下の並びが出ていないだけなら、何もせずに済んだことにする（報告しない）。
    func scrollNow(_ request: SduiScrollRequest) -> SduiActionResult {
        guard let entry = entries[Array(request.target.unicodeScalars)]?.last else {
            return hidden(request.target) ? .handled() : .notHandled
        }
        return entry.scroll(request.position, request.animated) ? .handled() : .notHandled
    }

    /// 書いた state が描かれるまで待つ。SwiftUI には描画の時計が無いので、モデルの購読が回るのを譲ってから、
    /// 1 フレーム分（描画は実行ループの終わりにまとめて行う）待つ。取り消されたらすぐ戻る。
    private static func nextFrame() async {
        await Task.yield()
        try? await Task.sleep(nanoseconds: 17_000_000)
    }
}

/// `ScrollViewReader` で動かす先の印。持ち主（並びのノード）ごとに分け、入れ子の並びの印と取り違えないようにする。
struct SduiScrollAnchor: Hashable {
    enum Kind: Hashable {
        case top
        case bottom
        /// `scroll` の何番目の子か（同じ `id` の子が 2 つあっても、先の子だけを指す）。
        case child(Int)
        /// `scroll` の何番目の子の、子そのものの枠（真ん中に合わせるとき。`child` の印は、止める位置を決めるために子の枠と違うことがある）。
        case body(Int)
        /// `list`・`grid` の項目（`SduiListEntry.id`）。
        case entry([Unicode.Scalar])
    }

    let owner: String
    let kind: Kind

    /// 並びの先頭・末尾に置く、大きさ 0 の印。
    @MainActor
    static func marker(owner: String, _ kind: Kind) -> some View {
        Color.clear.frame(width: 0, height: 0).id(SduiScrollAnchor(owner: owner, kind: kind))
    }

    /// [proxy] で [kind] の印へ動かす。縦の並びは印の上端（末尾は下端）、横の並びは書く向きの始まりの側（末尾は終わりの側）を枠に合わせる（`leading`・`trailing` は書く向きに従う）。
    /// [anchor] を渡せば、それに合わせる（貼り付く見出しの直下に止めるとき。``SduiStickyStops``）。
    @MainActor
    static func scroll(_ proxy: ScrollViewProxy, owner: String, to kind: Kind, axis: SduiAxis, animated: Bool, anchor: UnitPoint? = nil) {
        let fallback: UnitPoint = switch (kind, axis) {
        case (.bottom, .horizontal): .trailing
        case (.bottom, .vertical): .bottom
        case (_, .horizontal): .leading
        case (_, .vertical): .top
        }
        let anchor = anchor ?? fallback
        let id = SduiScrollAnchor(owner: owner, kind: kind)
        if animated {
            withAnimation(.easeInOut(duration: Double(SduiScrollRequest.animationMillis) / 1000)) { proxy.scrollTo(id, anchor: anchor) }
        } else {
            proxy.scrollTo(id, anchor: anchor)
        }
    }
}

/// [kind] の印を付ける（`scroll` の子・`list`・`grid` の項目）。
struct SduiScrollAnchorModifier: ViewModifier {
    let owner: String
    let kind: SduiScrollAnchor.Kind

    func body(content: Content) -> some View {
        content.id(SduiScrollAnchor(owner: owner, kind: kind))
    }
}

/// 出ている間、[id] の並びを画面の `SduiScrollTargets` に入れる。[id] が `nil` なら何もしない。
/// 動かし方（[scroll]）は、出ている間は描くたびに今のものに差し替える（項目が変わっても、古い項目のキーで探さないように）。
/// 出た順（同じ `id` のどれを動かすか）は、出たときだけ決める（描き直しの順で入れ替わらない）。
struct SduiScrollTargetModifier: ViewModifier {
    let id: String?
    let targets: SduiScrollTargets
    let scroll: SduiScrollTargets.Scroller
    @State private var presence = Presence()
    /// 節へ動かし始めたことを `scrollState` の測り手に伝える（仕様 13.8 節の `section`）。
    @Environment(\.sduiScrollHold) private var hold

    /// 出ているか（`onAppear` から `onDisappear` まで）。描き直しの合図にしないので、`@State` の値でなく箱に持つ。
    @MainActor
    final class Presence {
        let token = UUID()
        var shown = false
    }

    /// 動かし始めたら、測り手にも伝える。
    private var scroller: SduiScrollTargets.Scroller {
        guard let hold else { return scroll }
        let scroll = scroll
        return { position, animated in
            let started = scroll(position, animated)
            if started {
                // 節へなら着くまで行き先を書き、先頭・末尾へなら前の行き先を外す（`visible` が偽の子は節にならないので書かない）。
                if case let .key(key, _) = position { hold(key) } else { hold(nil) }
            }
            return started
        }
    }

    func body(content: Content) -> some View {
        if let id {
            let scroll = scroller
            // 描画中に書くが、描き直しの合図ではない（表は購読されない）。消えた後の描き直しでは入れない。
            let _ = presence.shown ? targets.update(id, token: presence.token, scroll) : ()
            content
                .onAppear {
                    presence.shown = true
                    targets.register(id, token: presence.token, scroll)
                }
                .onDisappear {
                    presence.shown = false
                    targets.unregister(id, token: presence.token)
                }
        } else {
            content
        }
    }
}
/// 遅延で描く縦の `scroll` の中身（仕様 1.1 節・13 節）。かたまりごとに `Section` にし、貼り付く子をその見出しにする。
/// 並びは `scroll` の縦と同じ（間隔 0・横を `alignment` で揃え、枠の幅ちょうどの中身に `alignment` で置く）。
///
/// `scrollTo` の印は、子の直前に置いた高さ ``SduiStickyStops/markerHeight`` の行（子をその高さだけ上に重ね、並びは変えない）。
/// 見出しの高さを測って [stops] に書き、節へ動かすと、子の上端が貼り付いた見出しの直下に来る（見出しの裏に潜らない。仕様 9 節。
/// Compose と同じ。止め方は ``SduiStickyStops``）。
///
/// `stickyInset`（[inset]）があれば、見出しを上端からその長さだけ下に貼り付ける（``SduiStickyInsetTracker`` が測って決めた長さだけ、
/// 描く位置を下げる。並びは変えない）。節へ動かすときも、その長さだけ手前で止める。
struct SduiStickyScrollContent<Row: View>: View {
    let owner: String
    let sections: [SduiScrollSection]
    let alignment: SduiAlignment
    /// `stickyInset`（pt）。
    var inset: CGFloat = 0
    /// `scrollTo` で止める位置（見出しの高さを書く）。
    let stops: SduiStickyStops
    /// [index] 番目の子を描くか（`visible`。描かない子には印の行を置かない。`scrollTo` は描いていない子へは動かさない）。
    let shown: (Int) -> Bool
    /// 子の添字から、子を描く（`scrollTo` の印は付けない）。
    let row: (Int) -> Row
    /// `stickyInset` の所に貼り付けるために見出しをずらす長さ（``SduiStickyInsetModifier`` が渡す。無ければずらさない）。
    @Environment(\.sduiStickyInsetTracker) private var tracker

    var body: some View {
        // 先頭・末尾の印は遅延の並びの外に置く（中に置くと、末尾へ動かすとき、まだ測っていない子の高さを見積もった位置に止まる）。
        VStack(alignment: alignment.horizontal, spacing: 0) {
            SduiScrollAnchor.marker(owner: owner, .top)
            LazyVStack(alignment: alignment.horizontal, spacing: 0, pinnedViews: [.sectionHeaders]) {
                ForEach(Array(sections.enumerated()), id: \.offset) { _, section in
                    Section {
                        // 描く子の前に `scrollTo` の印の行を挟む（印は負の数 `-1 - 子の添字`。並びの中で子の添字と重ならない）。
                        // 描かない子（`visible` が偽）には置かない（置くと、隠れた子ごとに印の高さの隙間ができる）。
                        ForEach(section.rows.flatMap { shown($0) ? [-1 - $0, $0] : [$0] }, id: \.self) { item in
                            if item < 0 {
                                SduiStickyStops.marker(owner: owner, index: -1 - item)
                            } else {
                                row(item)
                                    .modifier(SduiScrollAnchorModifier(owner: owner, kind: .body(item)))
                                    // 見出しの貼り付かなかったときの位置を、すぐ後の子（かたまりの最初の子）の上端から知る。
                                    .background(SduiStickyFrameMarker(index: item, tracker: inset > 0 && item == section.rows.first ? tracker : nil))
                                    // 印の行の高さだけ子を上に重ね、並びを変えない（子の描く位置・全体の高さは印が無いときと同じ）。
                                    // 描かない子は印が無いので重ねない（式を変えず、長さだけ変える）。
                                    .padding(.top, shown(item) ? -CGFloat(SduiStickyStop.markerHeight) : 0)
                            }
                        }
                    } header: {
                        if let header = section.header {
                            StickyHeader(index: header, tracker: tracker) { row(header) }
                                // 後に子の無い見出しへ動かすときの行き先（``SduiStickyStops/target(of:)``）。
                                .modifier(SduiScrollAnchorModifier(owner: owner, kind: .child(header)))
                                // 並びの位置（ずらす前）を測る（offset の後に付けると、ずらす前の枠になる）。
                                .background(SduiStickyFrameMarker(index: header, tracker: inset > 0 ? tracker : nil))
                                .background(
                                    GeometryReader { proxy in
                                        Color.clear
                                            .onAppear { stops.headerHeights[header] = proxy.size.height }
                                            .onChange(of: proxy.size.height) { stops.headerHeights[header] = $0 }
                                            // 区切りが組み替わって同じ位置の見出しが別の子になったら、作り直して測り直す
                                            // （外側の ForEach は位置で区別するので、高さが同じだと onChange が走らない）。
                                            .id(header)
                                    }
                                )
                                // ずらした見出しを、後の子より手前に描く。
                                .zIndex(1)
                        }
                    }
                }
            }
            SduiScrollAnchor.marker(owner: owner, .bottom)
        }
        .frame(minWidth: 0, maxWidth: .infinity, alignment: Alignment(horizontal: alignment.horizontal, vertical: .top))
        .onAppear { tracker?.layout(sections) }
        .onChange(of: sections) {
            // 子が組み替わったら、見出しでなくなった子の高さを使わない（見出しのままの子の高さは残す）。
            stops.keepHeaders(of: $0)
            tracker?.layout($0)
        }
    }

    /// 見出しを、``SduiStickyInsetTracker`` の決めた長さだけ下げて描く（決め直したときだけ描き直す）。
    private struct StickyHeader<Content: View>: View {
        let index: Int
        let tracker: SduiStickyInsetTracker?
        @ViewBuilder let content: () -> Content

        var body: some View {
            if let tracker {
                Shifted(index: index, tracker: tracker, content: content)
            } else {
                content()
            }
        }

        private struct Shifted: View {
            let index: Int
            @ObservedObject var tracker: SduiStickyInsetTracker
            @ViewBuilder let content: () -> Content

            var body: some View {
                content().offset(y: tracker.shifts[index] ?? 0)
            }
        }
    }
}

/// 遅延で描く縦の `scroll` の `stickyInset`（仕様 13 節）。見出しを上端からこの長さだけ下に貼り付けるために、見出しと
/// かたまりの最初の子の並びの位置（スクロールの枠の座標）を測り、見出しをずらす長さを決める（コアの
/// ``SduiScrollSection/stickyShifts(headers:frames:inset:)``。Compose と同じ決め方）。
/// `LazyVStack` は見出しをスクロールの枠の上端に貼り付ける（バーの下に置いた scroll も、`ignoresSafeArea` で広げた scroll も同じ。
/// バーの下では枠がバーの下端から始まり、広げた scroll は中身を上の余白なしで置く）ので、位置はその上端（座標の 0）から測る。
/// 安全領域の高さは足さない（枠の背景の `GeometryReader` は、バーの下に置いた scroll でもバーの高さを上の安全領域として返し、
/// 足すとその分だけ見出しが下にずれる）。
@MainActor
final class SduiStickyInsetTracker: ObservableObject {
    /// 見出しの添字ごとの、下へずらす長さ（pt。0 のものは入れない）。変わったときだけ出す。
    @Published private(set) var shifts: [Int: CGFloat] = [:]
    /// `stickyInset`（pt）。
    var inset: CGFloat = 0 { didSet { if oldValue != inset { recompute() } } }
    /// 見出しの添字（並びどおり）。
    private var headers: [Int] = []
    /// 測った並びの位置（ずらす前。置かれていない子は無い）。
    private var frames: [Int: CGRect] = [:]

    /// 子の区切りが変わった。
    func layout(_ sections: [SduiScrollSection]) {
        headers = sections.compactMap(\.header)
        recompute()
    }

    /// 子の並びの位置を書く（`nil` は置かれなくなった）。
    func frame(_ index: Int, _ frame: CGRect?) {
        guard frames[index] != frame else { return }
        frames[index] = frame
        recompute()
    }

    private func recompute() {
        // 材料の組み立て（すぐ後の子・次の見出し）はコアが決める。ここでは枠を渡すだけ（貼り付く線は座標の 0）。
        let measured = frames.mapValues { SduiScrollSpy.Frame(top: Double($0.minY), bottom: Double($0.maxY)) }
        let result = SduiScrollSection.stickyShifts(headers: headers, frames: measured, inset: Double(inset)).mapValues { CGFloat($0) }
        if result != shifts { shifts = result }
    }
}

/// 縦の `ScrollView` に付け、``SduiStickyInsetTracker`` を中身に渡す（ずらすのは、`stickyInset` が正で、遅延で描く縦の `scroll` のときだけ）。
struct SduiStickyInsetModifier: ViewModifier {
    let inset: CGFloat
    let enabled: Bool
    @StateObject private var tracker = SduiStickyInsetTracker()

    func body(content: Content) -> some View {
        // 値が変わっても ScrollView・見出しを作り直さない（スクロールの位置・見出しの中の状態を保つ）よう、形は変えない。
        // stickyInset が 0 なら、測り手はずらさない（測るのは中身の側で、stickyInset が正のときだけ）。
        let active = enabled && inset > 0
        content
            .coordinateSpace(name: stickyInsetSpace)
            .environment(\.sduiStickyInsetTracker, tracker)
            .onAppear { tracker.inset = active ? inset : 0 }
            .onChange(of: active ? inset : 0) { tracker.inset = $0 }
    }
}

/// スクロールの枠の座標の名前（`stickyInset` で見出しをずらす長さを測る）。
private let stickyInsetSpace = "io.github.flockstead.sdui.stickyInset"

/// 見出しと、かたまりの最初の子の並びの位置を ``SduiStickyInsetTracker`` に書く（測り手がいるときだけ）。
struct SduiStickyFrameMarker: View {
    let index: Int
    let tracker: SduiStickyInsetTracker?

    var body: some View {
        if let tracker {
            GeometryReader { proxy in
                let frame = proxy.frame(in: .named(stickyInsetSpace))
                Color.clear
                    .onAppear { tracker.frame(index, frame) }
                    .onChange(of: frame) { tracker.frame(index, $0) }
                    .onDisappear { tracker.frame(index, nil) }
            }
        }
    }
}

private struct StickyInsetTrackerKey: EnvironmentKey {
    static let defaultValue: SduiStickyInsetTracker? = nil
}

extension EnvironmentValues {
    /// いちばん近い、`stickyInset` で見出しをずらす長さの測り手。
    var sduiStickyInsetTracker: SduiStickyInsetTracker? {
        get { self[StickyInsetTrackerKey.self] }
        set { self[StickyInsetTrackerKey.self] = newValue }
    }
}

#endif
