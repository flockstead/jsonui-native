#if canImport(SwiftUI)
import SwiftUI

extension SduiAnimation {
    /// SwiftUI の動き。1 ミリ秒に満たない長さ（0.5 未満。Android はミリ秒に丸める）はすぐ切り替える（`nil`）。
    var swiftUI: Animation? {
        guard duration >= 0.5 else { return nil }
        let seconds = duration / 1000
        switch curve {
        case .easeInOut: return .timingCurve(0.42, 0, 0.58, 1, duration: seconds)
        case .easeIn: return .timingCurve(0.42, 0, 1, 1, duration: seconds)
        case .easeOut: return .timingCurve(0, 0, 0.58, 1, duration: seconds)
        case .linear: return .linear(duration: seconds)
        // 周期 = response。減衰比はコアの決まり（仕様 12 節）。
        case .spring: return .spring(response: seconds, dampingFraction: 0.825)
        }
    }
}

extension SduiTransition {
    /// SwiftUI の出入り（仕様 1.1 節）。`slide` は自分の大きさだけ辺の側へ動かし、`scale` は 0.8 倍。どちらも透明にもする。
    var swiftUI: AnyTransition {
        switch kind {
        case .fade:
            return .opacity
        case .scale:
            return AnyTransition.scale(scale: 0.8).combined(with: .opacity)
        case .slide:
            let edge: Edge = switch self.edge {
            case .top: .top
            case .bottom: .bottom
            // leading / trailing は画面の向きに従う。
            case .start: .leading
            case .end: .trailing
            }
            return AnyTransition.move(edge: edge).combined(with: .opacity)
        }
    }
}

extension View {
    /// `animation` があれば、`style` が変わったときに動かす（仕様 12 節）。無い間は値を `nil` のまま変えないので何もしない
    /// （有り無しで枝を分けると、切り替えたときに中身が作り直されるので、形は固定する）。
    /// 幅・高さの下限・上限だけが変わったときは動かさない（Compose と同じ）。
    func sduiAnimation(_ style: SduiStyle) -> some View {
        self.animation(style.animation?.swiftUI, value: style.animation == nil ? nil : style.withoutLimits)
    }

    /// ノードの出入り（仕様 1.1 節）。無ければ動かさずに出し入れする（周りの子が動く間も、フェードしない）。
    func sduiTransition(_ transition: SduiTransition?) -> some View {
        self.transition(transition?.swiftUI ?? .identity)
    }
}

extension SduiNode {
    /// `transition` を持つ子の、今の `visible`（`transition` の無い子は入れない）。並びを持つノードが、変わったときに
    /// 周りの子を同じ動きで動かすために比べる。報告は子の描画で出すので、ここでは出さない。
    @MainActor
    func transitioningVisibilities(in scope: SduiScope) -> [Bool] {
        children.compactMap { child in
            guard child.transition != nil else { return nil }
            return child.visible?.evaluate(in: scope, report: nil).isTruthy ?? true
        }
    }

    /// `template` を繰り返す `row`・`column` で、`visible` が偽の項目（[entries] のうち）のキー。``transitioningVisibilities(in:)`` の代わりに
    /// 比べる。隠れた項目だけを集めるのは、出ている項目が増えた・減っただけでは動かさないため（Compose も新しい項目は出た状態で始める）。
    @MainActor
    func hiddenTransitioningItems(in scope: SduiScope, entries: [SduiListEntry]) -> Set<[Unicode.Scalar]> {
        guard repeatsTemplate, let template = slots["template"], template.transition != nil, let visible = template.visible else { return [] }
        return Set(entries.filter { !visible.evaluate(in: scope.adding($0.locals), report: nil).isTruthy }.map(\.id))
    }

    /// `transition` を持つ最初の子（`template` を繰り返す `row`・`column` では `template`）の動き（周りの子を動かすときに使う）。
    var firstChildTransitionAnimation: Animation? {
        if repeatsTemplate { return slots["template"]?.transition?.animation.swiftUI }
        return children.lazy.compactMap(\.transition).first?.animation.swiftUI
    }
}
#endif
