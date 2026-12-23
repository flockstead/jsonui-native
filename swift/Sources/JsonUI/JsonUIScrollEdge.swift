#if canImport(SwiftUI)
import SwiftUI

/// 画面の中身が縦にスクロールして、バーの下に潜っているか（仕様 1.4 節の `barStyle: scrollEdge`）。
///
/// iOS の `toolbarBackground(.automatic)` は、骨格（アプリ）が外から掛けた `.visible` に負け、iOS 26 以降のガラスのバーでは
/// 色の背景も付けない。そこで、中の縦の `scroll`・`list`・`grid` が先頭から動いたかを自分で測り、`.visible` と `.hidden` を
/// 切り替える（Android の `JsonUINavigationBarState.isScrolled` と同じ考え方）。`scrollEdge` の画面のバーだけが作って渡す。
@MainActor
final class JsonUIScrollEdgeState: ObservableObject {
    /// 中の縦のスクロールのどれかが、先頭より下へ動いている。
    @Published private(set) var scrolled = false

    /// 測ったスクロールの状態を書く。同じ値なら書かない（バーを描き直させない）。
    func report(_ value: Bool) {
        if scrolled != value { scrolled = value }
    }
}

/// 縦のスクロールの座標の名前。入れ子のスクロールでは、いちばん近い祖先のものが使われる。
private let scrollEdgeSpace = "io.github.flockstead.jsonui.scrollEdge"

/// 潜ったとみなす量（pt。指の震えで背景が点かないように。Android の 0.5px と同じ考え方）。
private let scrolledThreshold: CGFloat = 0.5

/// 縦の `ScrollView` に付ける。`scrollEdge` の画面の中でなければ何もしない。
///
/// iOS 18 以降は、スクロールが動いた量（`contentOffset` に上の余白 `contentInsets` を足したもの）が 0 より大きければ潜ったとみなす
/// （Android の `JsonUINavigationBarState.isScrolled` と同じく、動いた量で決める）。スクロールがバーの下まで敷いているかに
/// 左右されない。それより前は、中身の先頭（``JsonUIScrollEdgeMarker``）が、スクロールの先頭の位置（スクロールが受け取った
/// 上の安全領域の分だけ下）より上へ動いたかで決める。
struct JsonUIScrollEdgeReporter: ViewModifier {
    /// 縦のスクロールか（横のスクロールは測らない）。
    var vertical = true
    @Environment(\.jsonUIScrollEdge) private var edge
    @Environment(\.jsonUIHidesTopScrollEdgeEffect) private var hidesEdgeEffect
    /// スクロールが受け取った上の安全領域（中身は止まっているとき、ここから始まる）。
    @State private var restTop: CGFloat = 0

    func body(content: Content) -> some View {
        measured(content)
            .modifier(TopScrollEdgeEffect(hidden: hidesEdgeEffect && vertical))
            // 上のバーを隠した画面では、状態バーの裏に中身を通さない（Android と同じ。仕様 1.4 節）。
            .modifier(JsonUITopSafeAreaClip(vertical: vertical))
    }

    @ViewBuilder
    private func measured(_ content: Content) -> some View {
        if let edge, vertical {
            #if compiler(>=6.0)
            if #available(iOS 18.0, macOS 15.0, *), !JsonUIOldOS.forced {
                content
                    .onScrollGeometryChange(for: Bool.self) { geometry in
                        geometry.contentOffset.y + geometry.contentInsets.top > scrolledThreshold
                    } action: { _, scrolled in
                        edge.report(scrolled)
                    }
                    // action は値が変わったときしか呼ばれない。現れたスクロールは先頭から始まるので、iOS 17 までの印の
                    // onAppear と同じく、現れたときに書き直す（中身を作り直したあと、前のスクロールの状態を残さない）。
                    .onAppear { edge.report(false) }
                    // 中身の先頭の印には測らせない（既定の nil のままだが、印で測るスクロールの中に置かれても書かないように）。
                    .environment(\.jsonUIScrollEdgeRestTop, nil)
            } else {
                measuredByMarker(content)
            }
            #else
            measuredByMarker(content)
            #endif
        } else {
            content
        }
    }

    /// iOS 18 より前の測り方。中身の先頭の印の位置を、スクロールが受け取った上の安全領域と比べる。
    private func measuredByMarker(_ content: Content) -> some View {
        content
            .coordinateSpace(name: scrollEdgeSpace)
            .onGeometryChange(for: CGFloat.self) { $0.safeAreaInsets.top } action: { restTop = $0 }
            .environment(\.jsonUIScrollEdgeRestTop, restTop)
    }
}

/// 透かしたバーの下で、OS がスクロールの上の縁に掛けるぼかし（iOS 26 以降のスクロールの縁の効果）を消す。
/// 掛けたままだと、透かしたバーの所に敷いた画像がぼけて、透明に見えない。iOS 26 より前と、その SDK より前のコンパイラでは何もしない。
private struct TopScrollEdgeEffect: ViewModifier {
    let hidden: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
        #if compiler(>=6.2) && os(iOS)
        if #available(iOS 26.0, *), !JsonUIOldOS.forced {
            content.scrollEdgeEffectHidden(hidden, for: .top)
        } else {
            content
        }
        #else
        content
        #endif
    }
}

/// 縦の `ScrollView` の中身に `background` で付ける（中身の先頭の位置を測る）。
struct JsonUIScrollEdgeMarker: View {
    /// 縦のスクロールの中身か（横のスクロールは測らない）。
    var vertical = true
    @Environment(\.jsonUIScrollEdge) private var edge
    @Environment(\.jsonUIScrollEdgeRestTop) private var restTop

    var body: some View {
        if let edge, vertical, let restTop {
            GeometryReader { proxy in
                let scrolled = proxy.frame(in: .named(scrollEdgeSpace)).minY < restTop - scrolledThreshold
                Color.clear
                    .onAppear { edge.report(scrolled) }
                    .onChange(of: scrolled) { edge.report($0) }
            }
        }
    }
}

extension View {
    /// 縦の `ScrollView` の中身の先頭を測り、`scrollEdge` のバーに伝える（``JsonUIScrollEdgeReporter`` と組で使う）。
    func jsonUIScrollEdgeContent(vertical: Bool = true) -> some View {
        background(JsonUIScrollEdgeMarker(vertical: vertical))
    }
}

private struct ScrollEdgeKey: EnvironmentKey {
    static let defaultValue: JsonUIScrollEdgeState? = nil
}

private struct HidesTopScrollEdgeEffectKey: EnvironmentKey {
    static let defaultValue = false
}

private struct ScrollEdgeRestTopKey: EnvironmentKey {
    static let defaultValue: CGFloat? = nil
}

extension EnvironmentValues {
    /// `scrollEdge` の画面のバーが受け取る、中のスクロールの状態（それ以外の画面では `nil`）。
    var jsonUIScrollEdge: JsonUIScrollEdgeState? {
        get { self[ScrollEdgeKey.self] }
        set { self[ScrollEdgeKey.self] = newValue }
    }

    /// バーを透かす画面（`barStyle` が `transparent`・`scrollEdge`）か。中の縦のスクロールの上の縁のぼかしを消す。
    var jsonUIHidesTopScrollEdgeEffect: Bool {
        get { self[HidesTopScrollEdgeEffectKey.self] }
        set { self[HidesTopScrollEdgeEffectKey.self] = newValue }
    }

    /// いちばん近い縦のスクロールの、中身が止まっているときの先頭の位置。そのスクロールが印で測らないとき（iOS 18 以降）は `nil`。
    fileprivate var jsonUIScrollEdgeRestTop: CGFloat? {
        get { self[ScrollEdgeRestTopKey.self] }
        set { self[ScrollEdgeRestTopKey.self] = newValue }
    }
}
#endif
