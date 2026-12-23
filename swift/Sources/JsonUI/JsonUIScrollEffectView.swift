#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// `scrollEffect`（仕様 13.9 節）を描く。自分でスクロールする縦の `scroll` に ``JsonUIScrollEffectHost`` を、
/// 効果のあるすぐ中の子に ``JsonUIScrollEffectModifier`` を掛ける。位置は `state` に書かず、子ごとに測って見た目だけを変える。

/// `scroll` の座標の名前（入れ子の `scroll` を混ぜないよう、`scroll` ごとに分ける）。
func jsonUIScrollEffectSpace(owner: String) -> String { "io.github.flockstead.jsonui.scrollEffect.\(owner)" }

/// `scroll` の中身の座標の名前（子の、中身の中での位置を測る）。
func jsonUIScrollEffectContentSpace(_ space: String) -> String { space + ".content" }

/// 縦の `ScrollView` に付ける。子を測る座標の名前を付け、中身が止まっているときの上の位置（上の安全領域）と、末尾を越えて
/// 引っ張った長さ（跳ね返り）を子に渡す。スクロールの量は ``JsonUIScrollStateTracker`` と同じく、上の安全領域の分と、末尾を
/// 越えて引っ張った分を数えない（仕様 13.8 節・13.9 節。Android の `ScrollState.value` も末尾を越えない）。
/// 中身には ``JsonUIScrollEffectContentMarker`` を付ける。
struct JsonUIScrollEffectHost: ViewModifier {
    let space: String
    @State private var restTop: CGFloat = 0
    @State private var restBottom: CGFloat = 0
    @State private var viewportHeight: CGFloat = 0
    /// 末尾を越えて引っ張った長さ（跳ね返りの間だけ 0 より大きい）。
    @State private var bottomExcess: CGFloat = 0

    /// iOS 18 以降で、スクロールの量（上の余白を足した `contentOffset`。末尾を越えた分は数えず、先頭より手前へ引っ張ると負）。
    @State private var offset: CGFloat?

    func body(content: Content) -> some View {
        measured(content)
            .environment(\.jsonUIScrollEffectOffset, offset)
    }

    /// iOS 18 以降はスクロールの量を `onScrollGeometryChange` で読む（`scrollEdge` と同じ。スクロールがバーの下まで敷いているかに
    /// 左右されない）。それより前は、上の安全領域と中身の枠から出す。
    @ViewBuilder
    private func measured(_ content: Content) -> some View {
        #if compiler(>=6.0)
        if #available(iOS 18.0, macOS 15.0, *), !JsonUIOldOS.forced {
            byMarker(content)
                .onScrollGeometryChange(for: CGFloat.self) { g in
                    let maxOffset = max(g.contentSize.height + g.contentInsets.top + g.contentInsets.bottom - g.containerSize.height, 0)
                    return min(g.contentOffset.y + g.contentInsets.top, maxOffset)
                } action: { _, new in
                    offset = new
                }
                // action は値が変わったときしか呼ばれない。現れたスクロールは先頭から始まるので、まだ読んでいなければ 0 にする
                // （nil のままだと印の測り方に落ちる）。
                .onAppear { if offset == nil { offset = 0 } }
        } else {
            byMarker(content)
        }
        #else
        byMarker(content)
        #endif
    }

    private func byMarker(_ content: Content) -> some View {
        content
            .coordinateSpace(name: space)
            .onGeometryChange(for: JsonUIScrollViewport.self, of: JsonUIScrollViewport.init) { viewport($0) }
            .environment(\.jsonUIScrollEffectRestTop, restTop)
            .environment(\.jsonUIScrollEffectBottomExcess, bottomExcess)
            .environment(\.jsonUIScrollEffectContent, { [self] frame in measureContent(frame) })
    }

    private func viewport(_ viewport: JsonUIScrollViewport) {
        restTop = viewport.top
        restBottom = viewport.bottom
        viewportHeight = viewport.height
    }

    /// 中身の枠（`scroll` の座標）から、末尾を越えて引っ張った長さを決める（tracker の `maxOffset` と同じ）。
    private func measureContent(_ frame: CGRect) {
        let maxOffset = max(frame.height + restTop + restBottom - viewportHeight, 0)
        let excess = max(restTop - frame.minY - maxOffset, 0)
        if bottomExcess != excess { bottomExcess = excess }
    }
}

/// 縦の `ScrollView` の中身に付ける（中身の位置と高さを ``JsonUIScrollEffectHost`` に渡す）。
struct JsonUIScrollEffectContentMarker: ViewModifier {
    let space: String
    @Environment(\.jsonUIScrollEffectContent) private var report

    @ViewBuilder
    func body(content: Content) -> some View {
        if let report {
            let space = space
            content.onGeometryChange(for: CGRect.self) { $0.frame(in: .named(space)) } action: { report($0) }
        } else {
            content
        }
    }
}

/// 効果のある子の枠（`scroll` の座標）と、中身の中での上端。
struct JsonUIScrollEffectPlacement: Equatable, Sendable {
    let frame: CGRect
    let inContent: CGFloat
}

/// `scroll` のすぐ中の、効果のある子に付ける。子の上端を `scroll` の座標で測り、``JsonUIScrollEffect/transform(scrolled:pulled:height:reduceMotion:)``
/// で倍率・ずれ・不透明度を決めて掛ける。測るのは効果を掛ける前の枠（掛けた後の枠を測ると、ずらした分がまた位置に入る）。
struct JsonUIScrollEffectModifier: ViewModifier {
    let effect: JsonUIScrollEffect
    let space: String
    /// 引き伸ばす子か（``JsonUIScrollEffect/stretchIndex(children:shown:refreshes:)``）。
    let stretches: Bool
    @Environment(\.jsonUIScrollEffectRestTop) private var restTop
    @Environment(\.jsonUIScrollEffectBottomExcess) private var bottomExcess
    @Environment(\.jsonUIScrollEffectOffset) private var scrollOffset
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// 子の上端（`scroll` の座標）と高さ。
    @State private var top: CGFloat?
    @State private var height: CGFloat = 0
    /// 子の上端の、中身の中での位置（iOS 18 以降の測り方で使う）。
    @State private var contentTop: CGFloat?

    func body(content: Content) -> some View {
        let t = currentTransform()
        content
            .scaleEffect(CGFloat(t.scale), anchor: .bottom)
            .offset(y: CGFloat(t.translateY))
            .opacity(t.opacity)
            .onGeometryChange(for: JsonUIScrollEffectPlacement.self) { [space] proxy in
                JsonUIScrollEffectPlacement(
                    frame: proxy.frame(in: .named(space)),
                    inContent: proxy.frame(in: .named(jsonUIScrollEffectContentSpace(space))).minY
                )
            } action: { placed in
                measure(placed.frame, inContent: placed.inContent)
            }
    }

    /// 今の位置での見た目の変化。
    private func currentTransform() -> JsonUIScrollEffect.Transform {
        // 中身が止まっているとき、最初の子の上端は上の安全領域の下（restTop）にある。そこより上へ動いた分（末尾の跳ね返りの分を
        // 除く）が s、下へずれた分が d。測るまで（最初のコマ）は何も変えない。
        // iOS 18 以降は、スクロールの量から中身の中での上端を引いたものが s、先頭より手前へ引っ張った量が d。
        if let scrollOffset, let contentTop {
            return effect.transform(
                scrolled: Double(scrollOffset - contentTop), pulled: stretches ? Double(-scrollOffset) : 0,
                height: Double(height), reduceMotion: reduceMotion
            )
        } else if scrollOffset == nil, let top {
            return effect.transform(
                scrolled: Double(restTop - top - bottomExcess), pulled: stretches ? Double(top - restTop) : 0,
                height: Double(height), reduceMotion: reduceMotion
            )
        } else {
            return .identity
        }
    }

    private func measure(_ frame: CGRect, inContent: CGFloat) {
        if top != frame.minY { top = frame.minY }
        if contentTop != inContent { contentTop = inContent }
        if height != frame.height { height = frame.height }
    }
}

private struct ScrollEffectRestTopKey: EnvironmentKey {
    static let defaultValue: CGFloat = 0
}

private struct ScrollEffectBottomExcessKey: EnvironmentKey {
    static let defaultValue: CGFloat = 0
}

private struct ScrollEffectOffsetKey: EnvironmentKey {
    static let defaultValue: CGFloat? = nil
}

private struct ScrollEffectContentKey: EnvironmentKey {
    static let defaultValue: (@MainActor (CGRect) -> Void)? = nil
}

extension EnvironmentValues {
    /// いちばん近い、効果のある子を持つ縦の `scroll` の、中身が止まっているときの上の位置（上の安全領域）。
    fileprivate var jsonUIScrollEffectRestTop: CGFloat {
        get { self[ScrollEffectRestTopKey.self] }
        set { self[ScrollEffectRestTopKey.self] = newValue }
    }

    /// いちばん近い、効果のある子を持つ縦の `scroll` の、末尾を越えて引っ張った長さ。
    fileprivate var jsonUIScrollEffectBottomExcess: CGFloat {
        get { self[ScrollEffectBottomExcessKey.self] }
        set { self[ScrollEffectBottomExcessKey.self] = newValue }
    }

    /// iOS 18 以降で、いちばん近い、効果のある子を持つ縦の `scroll` のスクロールの量（`nil` なら印で測る）。
    fileprivate var jsonUIScrollEffectOffset: CGFloat? {
        get { self[ScrollEffectOffsetKey.self] }
        set { self[ScrollEffectOffsetKey.self] = newValue }
    }

    /// 中身の枠を ``JsonUIScrollEffectHost`` に渡す。
    fileprivate var jsonUIScrollEffectContent: (@MainActor (CGRect) -> Void)? {
        get { self[ScrollEffectContentKey.self] }
        set { self[ScrollEffectContentKey.self] = newValue }
    }
}

extension View {
    /// 効果があれば ``JsonUIScrollEffectModifier`` を掛ける。
    @ViewBuilder
    func jsonUIScrollEffect(_ effect: JsonUIScrollEffect?, space: String, stretches: Bool) -> some View {
        if let effect {
            modifier(JsonUIScrollEffectModifier(effect: effect, space: space, stretches: stretches))
        } else {
            self
        }
    }

    /// 効果のある子があれば、中身に ``JsonUIScrollEffectContentMarker`` を付ける。
    @ViewBuilder
    func jsonUIScrollEffectContent(_ enabled: Bool, space: String) -> some View {
        if enabled {
            modifier(JsonUIScrollEffectContentMarker(space: space))
                // 子の、中身の中での位置を測る座標（スクロールの量に依らない）。
                .coordinateSpace(name: jsonUIScrollEffectContentSpace(space))
        } else {
            self
        }
    }

    /// 効果のある子があれば ``JsonUIScrollEffectHost`` を掛ける。
    @ViewBuilder
    func jsonUIScrollEffectHost(_ enabled: Bool, space: String) -> some View {
        if enabled {
            modifier(JsonUIScrollEffectHost(space: space))
        } else {
            self
        }
    }
}
#endif
