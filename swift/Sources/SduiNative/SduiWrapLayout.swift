#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// `row` の `wrap: true`（折り返しの並び。仕様 13 節）の並べ方。子を行の幅を上限として測り、置き方はコアの
/// `SduiFlowLayout.place` で決める（Compose の `SduiWrapLayout` と同じ）。右から左の画面では SwiftUI が左右を入れ替える。
/// `minColumnWidth` があれば同じ幅の列に並べ、子は列の幅を上限として測る（`grid` が自分でスクロールしないときもこれで並べる）。
/// 置いた場所で場所も間隔も取らない子（`panel`。`SduiOutOfFlowKey`）は並べない。`spacer` は描く側が渡さない。
struct SduiWrapLayout: Layout {
    let spacing: CGFloat
    let lineSpacing: CGFloat
    let alignment: SduiAlignment
    var lineAlignment: SduiAlignment = .start
    /// 1 列の最小の幅。
    var minColumnWidth: CGFloat?
    /// 列の数を子の数までにする（少ない子が行を分け合う。`row`）。`grid` は升を空けておくので `false`。
    var limitsColumnsToChildren = true
    /// 幅が決まらない所で測るときの列の数（`grid` の `columns`。この数ごとに行を変えて、中身の幅で測る）。`nil` なら 1 行。
    var unboundedColumns: Int?

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        if let unboundedColumns, proposal.width.map({ !$0.isFinite }) ?? true { return unboundedSize(columns: max(unboundedColumns, 1), subviews: subviews) }
        let placement = place(proposal: proposal, subviews: subviews)
        return CGSize(width: placement.size.width, height: placement.size.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let flow = flowIndices(subviews)
        let placement = place(proposal: ProposedViewSize(width: bounds.width, height: proposal.height), subviews: subviews)
        let child = childProposal(width: bounds.width, count: flow.count)
        for (position, index) in flow.enumerated() {
            guard position < placement.positions.count else { break }
            let point = placement.positions[position]
            subviews[index].place(at: CGPoint(x: bounds.minX + point.x, y: bounds.minY + point.y), anchor: .topLeading, proposal: child)
        }
        for index in subviews.indices where subviews[index][SduiOutOfFlowKey.self] {
            subviews[index].place(at: CGPoint(x: bounds.minX, y: bounds.minY), anchor: .topLeading, proposal: .zero)
        }
    }

    /// 幅が決まらない所の大きさ。`columns` 個ごとの行を、中身の幅のまま並べる。
    private func unboundedSize(columns: Int, subviews: Subviews) -> CGSize {
        let sizes = flowIndices(subviews).map { subviews[$0].sizeThatFits(ProposedViewSize(width: nil, height: nil)) }
        let rows = stride(from: 0, to: sizes.count, by: columns).map { sizes[$0 ..< min($0 + columns, sizes.count)] }
        let width = rows.map { row in row.reduce(CGFloat(0)) { $0 + $1.width } + spacing * CGFloat(row.count - 1) }.max() ?? 0
        let height = rows.reduce(CGFloat(0)) { total, row in total + (row.map(\.height).max() ?? 0) } + lineSpacing * CGFloat(max(rows.count - 1, 0))
        return CGSize(width: width, height: height)
    }

    private func flowIndices(_ subviews: Subviews) -> [Int] {
        subviews.indices.filter { !subviews[$0][SduiOutOfFlowKey.self] }
    }

    private func columns(width: CGFloat?, count: Int) -> SduiFlowLayout.Columns? {
        minColumnWidth.flatMap {
            SduiFlowLayout.columns(
                width: width.map { Double($0) }, spacing: Double(spacing), minColumnWidth: Double($0),
                limit: limitsColumnsToChildren ? count : nil
            )
        }
    }

    /// 子に提案する大きさ（幅は行の幅か列の幅まで、高さは決めない）。行の幅が決まらなければ、子の中身の大きさ。
    private func childProposal(width: CGFloat?, count: Int) -> ProposedViewSize {
        guard let width, width.isFinite else { return ProposedViewSize(width: nil, height: nil) }
        return ProposedViewSize(width: max(0, columns(width: width, count: count).map { CGFloat($0.width) } ?? width), height: nil)
    }

    private func place(proposal: ProposedViewSize, subviews: Subviews) -> SduiFlowLayout.Placement {
        let width = proposal.width.flatMap { $0.isFinite ? Double($0) : nil }
        let flow = flowIndices(subviews)
        let child = childProposal(width: proposal.width, count: flow.count)
        let sizes = flow.map { index -> SduiFlowLayout.Size in
            let size = subviews[index].sizeThatFits(child)
            return SduiFlowLayout.Size(width: Double(size.width), height: Double(size.height))
        }
        return SduiFlowLayout.place(
            sizes: sizes, width: width, spacing: Double(spacing), lineSpacing: Double(lineSpacing), alignment: alignment,
            lineAlignment: lineAlignment, columns: columns(width: proposal.width, count: flow.count)
        )
    }
}
#endif
