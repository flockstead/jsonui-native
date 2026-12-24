#if canImport(SwiftUI)
import SwiftUI

/// `firstFit`（仕様 13 節）を描く。
extension SduiNodeView {
    /// 出ている子（`visible`）を候補にし、前から順に中身の大きさのまま入る最初の 1 つを描く。どれも入らなければ最後の候補。
    /// 描かなかった候補は出ない（`onAppear`・`data` の取得・読み上げは走らない）。
    @ViewBuilder
    func firstFitContent(_ fit: SduiComponent.FirstFit, style: SduiStyle, inner: SduiRenderContext) -> some View {
        let scope = childScope(inner)
        let shown = node.children.indices.filter { node.children[$0].visible?.evaluate(in: scope, report: context.report).isTruthy ?? true }
        let tooDeep = inner.fitDepth > SduiComponent.FirstFit.maxDepth
        // 外側の scroll の中などで上限が無ければ、いつも最初の候補を描くので測らない。
        let unlimited = unscrolledAxes(style).contains(fit.axis)
        let _ = tooDeep ? context.report?(SduiIssue(.invalidNode, at: location, SduiComponent.FirstFit.tooDeep)) : nil
        if let last = shown.last, let first = shown.first {
            if tooDeep {
                fitCandidate(last, fit: fit, inner: inner)
            } else if unlimited {
                fitCandidate(first, fit: fit, inner: inner)
            } else {
                ViewThatFits(in: fit.axis == .horizontal ? .horizontal : .vertical) {
                    ForEach(shown, id: \.self) { index in
                        // 最後の候補は、入らなくても描くので測らない（中の scroll は、いつもどおり見える所から組む）。
                        fitCandidate(index, fit: fit, inner: index == last ? inner : inner.measuring(fit.axis))
                    }
                }
            }
        } else {
            // 描くものが無くても、枠は大きさ 0 で残す（Compose と同じ）。
            Color.clear.frame(width: 0, height: 0)
        }
    }

    /// 候補 1 つ。測る向きと交わる向きに並べる column / row に 1 つだけ置いたのと同じに描く（横の scroll は中身の高さになる）。
    /// 何も描かない候補（項目の無い list など）も大きさ 0 の候補に数えるよう、いつも 1 つの View にする（Compose と同じ）。
    private func fitCandidate(_ index: Int, fit: SduiComponent.FirstFit, inner: SduiRenderContext) -> some View {
        ZStack(alignment: .topLeading) { child(index, axis: fit.axis == .horizontal ? .vertical : .horizontal, inner: inner) }
    }
}

extension SduiRenderContext {
    /// [component] の子孫に渡す文脈。``fitAxes`` から、中身を上限なしで並べる向きを外す（同じ向きに動く `scroll`・`list`・`grid`・`marquee`）。
    /// `firstFit` の中では、重なりの数を 1 つ増やす。
    func fitting(inside component: SduiComponent) -> SduiRenderContext {
        var copy = self
        switch component {
        case .firstFit: copy.fitDepth += 1
        case let .scroll(scroll): copy.fitAxes.remove(scroll.axis)
        case let .list(list): copy.fitAxes.remove(list.axis)
        case .grid: copy.fitAxes.remove(.vertical)
        case .marquee: copy.fitAxes.remove(.horizontal)
        default: break
        }
        return copy
    }

    /// `axis` の向きに入るかを測る候補に渡す文脈。
    func measuring(_ axis: SduiAxis) -> SduiRenderContext {
        var copy = self
        copy.fitAxes.insert(axis)
        return copy
    }
}
#endif
