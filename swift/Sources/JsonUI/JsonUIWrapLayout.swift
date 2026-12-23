#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// `row` の `wrap: true`（折り返しの並び。仕様 13 節）の並べ方。子を行の幅を上限として測り、置き方はコアの
/// `JsonUIFlowLayout.place` で決める（Compose の `JsonUIWrapLayout` と同じ）。右から左の画面では SwiftUI が左右を入れ替える。
/// 置いた場所で場所も間隔も取らない子（`panel`。`JsonUIOutOfFlowKey`）は並べない。`spacer` は描く側が渡さない。
struct JsonUIWrapLayout: Layout {
    let spacing: CGFloat
    let lineSpacing: CGFloat
    let alignment: JsonUIAlignment

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let placement = place(proposal: proposal, subviews: subviews)
        return CGSize(width: placement.size.width, height: placement.size.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let flow = flowIndices(subviews)
        let placement = place(proposal: ProposedViewSize(width: bounds.width, height: proposal.height), subviews: subviews)
        let child = childProposal(width: bounds.width)
        for (position, index) in flow.enumerated() {
            guard position < placement.positions.count else { break }
            let point = placement.positions[position]
            subviews[index].place(at: CGPoint(x: bounds.minX + point.x, y: bounds.minY + point.y), anchor: .topLeading, proposal: child)
        }
        for index in subviews.indices where subviews[index][JsonUIOutOfFlowKey.self] {
            subviews[index].place(at: CGPoint(x: bounds.minX, y: bounds.minY), anchor: .topLeading, proposal: .zero)
        }
    }

    private func flowIndices(_ subviews: Subviews) -> [Int] {
        subviews.indices.filter { !subviews[$0][JsonUIOutOfFlowKey.self] }
    }

    /// 子に提案する大きさ（幅は行の幅まで、高さは決めない）。行の幅が決まらなければ、子の中身の大きさ。
    private func childProposal(width: CGFloat?) -> ProposedViewSize {
        guard let width, width.isFinite else { return ProposedViewSize(width: nil, height: nil) }
        return ProposedViewSize(width: max(0, width), height: nil)
    }

    private func place(proposal: ProposedViewSize, subviews: Subviews) -> JsonUIFlowLayout.Placement {
        let width = proposal.width.flatMap { $0.isFinite ? Double($0) : nil }
        let child = childProposal(width: proposal.width)
        let sizes = flowIndices(subviews).map { index -> JsonUIFlowLayout.Size in
            let size = subviews[index].sizeThatFits(child)
            return JsonUIFlowLayout.Size(width: Double(size.width), height: Double(size.height))
        }
        return JsonUIFlowLayout.place(sizes: sizes, width: width, spacing: Double(spacing), lineSpacing: Double(lineSpacing), alignment: alignment)
    }
}
#endif
