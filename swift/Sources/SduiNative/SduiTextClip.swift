#if canImport(SwiftUI)
import SwiftUI

/// 入りきらない文字を `…` なしで切る（仕様 12 節の `textOverflow: "clip"`）。
///
/// SwiftUI の `Text` は、入りきらないと必ず末尾を `…` にする。そこで、大きさだけを決める写し（行を制限する。描かない）と、
/// 行を制限しない本文を重ね、写しの高さ（丸ごと入る行の下端）で本文を切る。折り返しは制限しないときのままなので、最後に見える行に
/// 入らない語は次の（見えない）行へ行く（Compose・ブラウザと同じ）。読み上げは本文の全部を読む。
struct SduiTextClip: ViewModifier {
    let maxLines: Int?
    /// 文字の色のグラデーション。描いた行の範囲に掛ける（本文は見えない行まであるので、`Text` に直に掛けると範囲がずれる）。
    let gradient: AnyShapeStyle?

    func body(content: Content) -> some View {
        if let gradient {
            // 色を書いていない文字は透明にして、後ろに敷いた文字の形のグラデーションを見せる（自分の色を持つ部分とリンクは上に描く）。
            clipped(content.foregroundColor(.clear))
                .background {
                    Rectangle().fill(gradient)
                        .mask { clipped(content.foregroundColor(.black)) }
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
        } else {
            clipped(content)
        }
    }

    private func clipped(_ content: some View) -> some View {
        SduiTextClipLayout {
            limited(content).hidden().accessibilityHidden(true)
            // 外側の picker などが掛けた行の制限も外す。
            content.lineLimit(nil)
        }
        .clipped()
        // 切った行のリンクを、枠の外で押せないようにする。
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private func limited(_ content: some View) -> some View {
        if let maxLines { content.lineLimit(maxLines) } else { content }
    }
}

/// 1 つ目（行を制限した写し）の高さを自分の高さにし、2 つ目（本文）を上端から置く。
///
/// 幅は 2 つの狭いほう。見えない行がいちばん長くても写しの幅まで、写しの末尾の … が長くても本文の幅まで詰める（見える行はどちらにも入る）。
private struct SduiTextClipLayout: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard subviews.count == 2 else { return .zero }
        let limited = subviews[0].sizeThatFits(proposal)
        let full = subviews[1].sizeThatFits(ProposedViewSize(width: proposal.width, height: nil))
        return CGSize(width: min(limited.width, full.width), height: limited.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard subviews.count == 2 else { return }
        subviews[0].place(at: bounds.origin, anchor: .topLeading, proposal: ProposedViewSize(bounds.size))
        subviews[1].place(at: bounds.origin, anchor: .topLeading, proposal: ProposedViewSize(width: bounds.width, height: nil))
    }

    /// 文字の並びの線（ベースライン）は本文のもの。
    func explicitAlignment(
        of guide: VerticalAlignment, in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
    ) -> CGFloat? {
        guard guide == .firstTextBaseline, subviews.count == 2 else { return nil }
        return subviews[1].dimensions(in: ProposedViewSize(width: bounds.width, height: nil))[guide]
    }
}
#endif
