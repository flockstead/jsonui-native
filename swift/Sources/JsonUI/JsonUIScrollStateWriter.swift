#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// 縦にスクロールする `scroll`・`list`・`grid` の `scrollState`（仕様 13 節）の書き先。
struct JsonUIScrollStateSink {
    /// `scroll` の節（`section`。``JsonUIScrollSpy``）を決めるのに使う、すぐ中の子のこと。
    struct Spy: Equatable {
        /// 子の枠を書く `scroll` を区別する文字列（入れ子の `scroll` の子の枠を混ぜない）。
        let owner: String
        /// すぐ中の子の `id`（並びどおり）。
        let ids: [String?]
        /// 貼り付く子の添字。
        let sticky: Set<Int>
        /// 遅延の並び（`sticky` のある `scroll`）で描くか。作っていない前の子は通り過ぎたとみなす。
        let lazy: Bool
        /// `stickyInset`（pt。上端の線をこれだけ下げる）。
        var inset: Double = 0
    }

    let binding: JsonUIScrollStateBinding
    /// `scroll` だけが渡す（`list`・`grid` は `section` を書かない）。
    var spy: Spy?
    /// 様子（``JsonUIScrollPosition/value``）を Store に書く。今の値と同じなら書かない。
    let write: @MainActor (JsonValue) -> Void

    /// `binding` の先に書く `write` を作る。今の値と同じなら書かず、書けなければ（途中のパスが配列・文字列など）
    /// `<props>.scrollState` に `invalidProp` を報告する。
    @MainActor
    static func make(
        _ binding: JsonUIScrollStateBinding?, store: JsonUIStore, propsLocation: String, report: JsonUIIssueReporter?
    ) -> JsonUIScrollStateSink? {
        guard let binding else { return nil }
        return JsonUIScrollStateSink(binding: binding, spy: nil) { value in
            guard !store.value(at: binding.path).strictlyEquals(value) else { return }
            do {
                try store.set(value, at: binding.path)
            } catch {
                report?(JsonUIIssue(.invalidProp, at: "\(propsLocation).scrollState", "cannot write the scroll state: \(error)"))
            }
        }
    }
}

/// スクロールの位置を測って、``JsonUIScrollPosition`` で様子を決め、変わったときだけ書く。
@MainActor
final class JsonUIScrollStateTracker: ObservableObject {
    /// 今の描画の書く先。`onChange` の閉包は前の描画の値を持つので、変わったときはここから ``sink`` に移す。
    var latest: JsonUIScrollStateSink?
    var sink: JsonUIScrollStateSink? {
        // 書く先・しきい値が変わったら、描き始めからやり直して新しい先に書く（Compose と同じ）。
        didSet {
            if oldValue?.binding != sink?.binding {
                written = nil
                position = .initial
            }
        }
    }
    /// スクロールが受け取った上・下の安全領域と、枠の高さ（中身は止まっているとき、上の安全領域の分だけ下から始まる）。
    /// iOS 18 より前の測り方（``scroll`` が無いとき）で使う。
    var restTop: CGFloat = 0
    var restBottom: CGFloat = 0
    var viewportHeight: CGFloat = 0
    /// スクロールの実の形から測った、動いた量と動かせる最大（iOS 18 以降。``JsonUIScrollExtent``）。あれば安全領域より先に使う（#471）。
    /// 最初に実の形が届くまで（と、見えている高さが 0 の間）は `nil` で、安全領域から推す今までの式で測る。
    var scroll: JsonUIScrollExtent? {
        didSet { if oldValue != scroll { remeasure() } }
    }
    private var position = JsonUIScrollPosition.initial
    private var written: JsonValue?
    /// 今置かれている子の枠（スクロールの枠の座標）。`scroll` ごと（`Spy/owner`）に持つ（`sink` が入る前に測った枠も捨てない）。
    private var frames: [String: [Int: CGRect]] = [:]
    /// `scrollTo` で動かしている行き先の節（着くまで、途中の節に揺れないように、これを書く）。
    private var held: JsonUIScrollSpy.Hold?
    /// 子の枠の変化で決め直すのを、1 回の実行ループに 1 回にまとめる。
    private var remeasureScheduled = false
    /// 最後に測った中身の先頭の位置と高さ（枠を測り直したときに、決め直すため）。
    private var content: (minY: CGFloat, height: CGFloat)?

    /// 枠を測り直した後に、最後に測った中身の位置で決め直す（中身を先に測ったときも、描き始めの様子を書くように）。
    func remeasure() {
        if let content { update(minY: content.minY, contentHeight: content.height) }
    }

    /// 中身の先頭の位置 `minY`（スクロールの枠の座標）と中身の高さから、様子を決めて書く。
    func update(minY: CGFloat, contentHeight: CGFloat) {
        content = (minY, contentHeight)
        guard let sink else { return }
        // 末尾を越えて引っ張った分（跳ね返り）は数えない（向きが上に変わって、隠した行が出ないように）。
        let extent = scroll ?? JsonUIScrollExtent(
            offset: Double(restTop - minY), maxOffset: Double(max(contentHeight + restTop + restBottom - viewportHeight, 0))
        )
        let offset = min(extent.offset, extent.maxOffset)
        position = position.next(offset: offset, threshold: sink.binding.threshold)
        // 節の線（中身が止まっているときに始まる位置）は、中身の先頭に、末尾で丸める前の動いた量を足した所。安全領域から推すときは
        // `restTop` そのもの（今までと同じ）、実の形から測るときは中身の余白の上端になる。
        let line = Double(minY) + extent.offset
        let value = sink.spy.map {
            position.value(section: section($0, line: line, offset: offset, maxOffset: extent.maxOffset))
        } ?? position.value
        if written != value {
            written = value
            sink.write(value)
        }
    }
}

extension JsonUIScrollStateTracker {
    /// すぐ中の子の枠を書く（`owner` は、どの `scroll` の子か）。`nil` は置かれなくなった。
    /// 決め直しは 1 回の実行ループにまとめる（スクロールのたびに全部の子の枠が変わるので）。
    func child(_ index: Int, owner: String, frame: CGRect?) {
        if let frame {
            guard frames[owner, default: [:]][index] != frame else { return }
            frames[owner, default: [:]][index] = frame
        } else {
            guard frames[owner]?.removeValue(forKey: index) != nil else { return }
        }
        guard sink?.spy?.owner == owner, !remeasureScheduled else { return }
        remeasureScheduled = true
        Task { @MainActor [weak self] in
            self?.remeasureScheduled = false
            self?.remeasure()
        }
    }

    /// `scrollTo` で動かし始めた（`key` は節へ動かすときの行き先、`nil` は先頭・末尾へ）。行き先が節なら、着くまで
    /// （``JsonUIScrollSpy/resolve(_:found:offset:atEnd:now:)``）`section` に行き先を書く（仕様 13.8 節）。先頭・末尾へ動かすなら外す。
    func hold(_ key: String?) {
        guard let spy = sink?.spy else { return }
        held = key.flatMap {
            JsonUIScrollSpy.hold($0, ids: spy.ids, sticky: spy.sticky, offset: position.offset, now: ProcessInfo.processInfo.systemUptime)
        }
        remeasure()
        guard held != nil else { return }
        // 着いたと分からないまま止まったときも、上限の後に決め直して外す。
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: UInt64((JsonUIScrollSpy.holdLimit + 0.05) * 1_000_000_000))
            self?.remeasure()
        }
    }

    /// 行き先を外す（節の作りが変わったとき）。
    func resetSpy() {
        held = nil
    }

    /// 上端に来ている節（``JsonUIScrollSpy/section(ids:sticky:frames:lazy:atEnd:)``）。`scrollTo` の行き先を待っている間は行き先。
    /// `line` は節の線（スクロールの枠の座標）、`offset` は動いた量（末尾で丸めた値）。
    fileprivate func section(_ spy: JsonUIScrollStateSink.Spy, line: Double, offset: Double, maxOffset: Double) -> String? {
        // 子の枠を、節の線からの位置にする。
        let measured = (frames[spy.owner] ?? [:]).mapValues {
            JsonUIScrollSpy.Frame(top: Double($0.minY) - line, bottom: Double($0.maxY) - line)
        }
        let atEnd = maxOffset > 0 && offset >= maxOffset - JsonUIScrollSpy.tolerance
        let found = JsonUIScrollSpy.section(ids: spy.ids, sticky: spy.sticky, frames: measured, lazy: spy.lazy, atEnd: atEnd, inset: spy.inset)
        if let current = held {
            held = JsonUIScrollSpy.resolve(current, found: found, offset: offset, atEnd: atEnd, now: ProcessInfo.processInfo.systemUptime)
        }
        return held?.key ?? found
    }
}

/// スクロールの枠の座標の名前（`scrollState` を測る）。
private let scrollStateSpace = "io.github.flockstead.jsonui.scrollState"

/// 縦のスクロールが止まっている位置から動いた量と、動かせる最大（pt）。
struct JsonUIScrollExtent: Equatable {
    var offset: Double
    var maxOffset: Double

    /// スクロールの実の形（iOS 18 以降の `ScrollGeometry` の値）から決める。`contentOffset` は中身の上の余白の分だけ負から始まり、
    /// 見えている高さ `visibleHeight`（`visibleRect` の高さ。バーの下まで敷いた分を含む）から余白を除いた所まで中身を動かせる。
    /// `containerSize` はバーの下まで敷いた分を含まないことがあるので使わない（#471）。
    /// 見えている高さが 0 以下（まだ置かれていない）なら `nil`（安全領域から推す今までの式に任せる）。
    static func from(
        contentOffset: Double, contentHeight: Double, insetTop: Double, insetBottom: Double, visibleHeight: Double
    ) -> JsonUIScrollExtent? {
        guard visibleHeight > 0 else { return nil }
        return JsonUIScrollExtent(
            offset: contentOffset + insetTop, maxOffset: max(contentHeight + insetTop + insetBottom - visibleHeight, 0)
        )
    }
}

/// 縦の `ScrollView` に付ける。`sink` が `nil` なら何もしない。中身には ``JsonUIScrollStateMarker`` を付ける。
struct JsonUIScrollStateModifier: ViewModifier {
    let sink: JsonUIScrollStateSink?
    @StateObject private var tracker = JsonUIScrollStateTracker()

    func body(content: Content) -> some View {
        if let sink {
            // 描き直しの合図ではないので、描画中に書いてよい。
            let _ = (tracker.latest = sink)
            content
                .coordinateSpace(name: scrollStateSpace)
                .onGeometryChange(for: JsonUIScrollViewport.self, of: JsonUIScrollViewport.init) { measure($0, sink: sink) }
                .environment(\.jsonUIScrollStateTracker, tracker)
                .environment(\.jsonUIScrollHold, { [weak tracker = tracker] key in tracker?.hold(key) })
                .onChange(of: sink.binding) { _ in
                    tracker.sink = tracker.latest
                    tracker.remeasure()
                }
                .onChange(of: sink.spy) { _ in
                    tracker.sink = tracker.latest
                    tracker.resetSpy()
                    tracker.remeasure()
                }
        } else {
            // 外の scroll の測り手に、この中の子の枠・scrollTo を渡さない。
            content
                .environment(\.jsonUIScrollStateTracker, nil)
                .environment(\.jsonUIScrollHold, nil)
        }
    }

    private func measure(_ viewport: JsonUIScrollViewport, sink: JsonUIScrollStateSink) {
        tracker.sink = sink
        tracker.restTop = viewport.top
        tracker.restBottom = viewport.bottom
        tracker.viewportHeight = viewport.height
        tracker.remeasure()
    }
}

/// 縦の `ScrollView` そのものに付ける（``View/jsonUIScrollStateGeometry()``）。iOS 18 以降は、動いた量と動かせる最大を
/// スクロールの実の形（`ScrollGeometry`）から測る。安全領域は、スクロールが中身の余白にするとは限らない（バーの下まで敷いた
/// スクロールでは、枠の外に余白が付く）ので、それから推すと末尾まで動かしても末尾と分からなかった（#471）。
/// `scrollEdge`（``JsonUIScrollEdgeReporter``）と同じく ScrollView に直接付ける（外に付けると、中の縦の `list`・`scroll` の
/// 値で上書きされうる）。測り手は ``JsonUIScrollStateModifier`` が渡す（`scrollState` の無いスクロールでは `nil`）。
struct JsonUIScrollStateGeometry: ViewModifier {
    @Environment(\.jsonUIScrollStateTracker) private var tracker

    func body(content: Content) -> some View {
        if let tracker {
            #if compiler(>=6.0)
            if #available(iOS 18.0, macOS 15.0, *), !JsonUIOldOS.forced {
                content.onScrollGeometryChange(for: JsonUIScrollExtent?.self) { geometry in
                    JsonUIScrollExtent.from(
                        contentOffset: Double(geometry.contentOffset.y), contentHeight: Double(geometry.contentSize.height),
                        insetTop: Double(geometry.contentInsets.top), insetBottom: Double(geometry.contentInsets.bottom),
                        visibleHeight: Double(geometry.visibleRect.height)
                    )
                } action: { _, extent in
                    tracker.scroll = extent
                }
            } else {
                content
            }
            #else
            content
            #endif
        } else {
            content
        }
    }
}

/// スクロールの枠の高さと上下の安全領域（`onGeometryChange` で測る。幅は見ない）。
struct JsonUIScrollViewport: Equatable, Sendable {
    let height: CGFloat
    let top: CGFloat
    let bottom: CGFloat

    init(_ proxy: GeometryProxy) {
        height = proxy.size.height
        top = proxy.safeAreaInsets.top
        bottom = proxy.safeAreaInsets.bottom
    }
}

/// 枠の縦の位置と高さ（横の位置・幅が変わっても測り直さない）。
struct JsonUIVerticalSpan: Equatable, Sendable {
    let minY: CGFloat
    let height: CGFloat

    init(_ frame: CGRect) {
        minY = frame.minY
        height = frame.height
    }
}

/// 縦の `ScrollView` の中身に付ける（中身の先頭の位置と高さを測る）。
struct JsonUIScrollStateMarker: ViewModifier {
    @Environment(\.jsonUIScrollStateTracker) private var tracker

    @ViewBuilder
    func body(content: Content) -> some View {
        if let tracker {
            content.onGeometryChange(for: JsonUIVerticalSpan.self) { proxy in
                JsonUIVerticalSpan(proxy.frame(in: .named(scrollStateSpace)))
            } action: { span in
                tracker.update(minY: span.minY, contentHeight: span.height)
            }
        } else {
            content
        }
    }
}

extension View {
    /// 縦の `ScrollView` に、`scrollState` を書く仕組みを付ける（中身には ``jsonUIScrollStateContent(_:)`` を付ける）。
    func jsonUIScrollState(_ sink: JsonUIScrollStateSink?) -> some View {
        modifier(JsonUIScrollStateModifier(sink: sink))
    }

    /// 縦の `ScrollView` そのものに付け、iOS 18 以降はスクロールの実の形を測る（``JsonUIScrollStateGeometry``）。
    func jsonUIScrollStateGeometry() -> some View {
        modifier(JsonUIScrollStateGeometry())
    }

    /// 縦の `ScrollView` の中身の先頭を測る（`sink` が無ければ何もしない）。
    @ViewBuilder
    func jsonUIScrollStateContent(_ sink: JsonUIScrollStateSink?) -> some View {
        if sink != nil {
            modifier(JsonUIScrollStateMarker())
                // 中の list・scroll への scrollTo を、この scroll の行き先にしない（自分の scrollTo だけが伝える）。
                .environment(\.jsonUIScrollHold, nil)
        } else {
            self
        }
    }
}

private struct ScrollStateTrackerKey: EnvironmentKey {
    static let defaultValue: JsonUIScrollStateTracker? = nil
}

private struct ScrollHoldKey: EnvironmentKey {
    static let defaultValue: (@MainActor (String?) -> Void)? = nil
}

/// `scroll` のすぐ中の子に付ける（`section` を決めるのに、子の枠を測る）。
struct JsonUIScrollSpyMarker: ViewModifier {
    let index: Int
    let owner: String
    /// 測るか（節にも線にもならない子は測らない）。
    let enabled: Bool
    @Environment(\.jsonUIScrollStateTracker) private var tracker
    @State private var last = JsonUILastMeasured<CGRect>()

    @ViewBuilder
    func body(content: Content) -> some View {
        if enabled, let tracker {
            content
                .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(scrollStateSpace)) } action: { frame in
                    last.value = frame
                    tracker.child(index, owner: owner, frame: frame)
                }
                // 消えると枠を忘れる。同じ枠で出直したときは onGeometryChange が呼ばないので、最後の枠を送り直す。
                .onAppear { if let frame = last.value { tracker.child(index, owner: owner, frame: frame) } }
                .onDisappear { tracker.child(index, owner: owner, frame: nil) }
        } else {
            content
        }
    }
}

extension EnvironmentValues {
    /// いちばん近い、`scrollState` を書く縦のスクロールの測り手。
    fileprivate var jsonUIScrollStateTracker: JsonUIScrollStateTracker? {
        get { self[ScrollStateTrackerKey.self] }
        set { self[ScrollStateTrackerKey.self] = newValue }
    }

    /// `scrollTo` で節へ動かし始めたことを、いちばん近い `scrollState` の測り手に伝える（``JsonUIScrollTargetModifier`` が呼ぶ）。
    var jsonUIScrollHold: (@MainActor (String?) -> Void)? {
        get { self[ScrollHoldKey.self] }
        set { self[ScrollHoldKey.self] = newValue }
    }
}
#endif
