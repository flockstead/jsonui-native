#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// `html` の中の表（仕様 13.7.1 節）。Compose の `SduiHtmlTableView` と同じ並べ方。
///
/// 列の幅・行の高さはコアの `SduiHtmlTableLayout` が決め、ここはマス（余白を含む）を測って渡すだけ。どの列も読める幅を取れない表は、
/// 表だけを横にスクロールさせる。読み上げでは、マスを行の順に 1 つずつ読む。マスの中のリンクは表の外と同じに選べる。
struct SduiHtmlTableView: View {
    let table: SduiMarkdownTable
    let markdown: SduiComponent.Markdown
    /// ノードの文字の見た目。
    let style: SduiTextStyle
    /// リンクを押したとき。`nil` なら（`onLink` が無ければ）リンクにしない。
    let onLink: ((JsonValue) -> Void)?

    var body: some View {
        // ViewThatFits は、上限なしの幅で聞いた大きさが収まる最初のものを選ぶ。1 つ目は、中身の幅で収まるときと、親の幅に上限が
        // 無いとき（横の scroll の中など）。2 つ目は、折り返せば読める幅で収まるとき。
        ViewThatFits(in: .horizontal) {
            grid(.content)
            grid(.readable)
            ScrollView(.horizontal, showsIndicators: false) {
                grid(.scrolling)
            }
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func grid(_ fit: SduiHtmlTableGrid.Fit) -> some View {
        SduiHtmlTableGrid(table: table, fit: fit) {
            ForEach(table.cells.indices, id: \.self) { index in
                // 読む順は文字の位置でなくマスの順にする（またぐマスの文字は縦の中央にあり、1 行目の文字より下に来る）。
                cellView(table.cells[index]).accessibilitySortPriority(-Double(index))
            }
        }
        .accessibilityElement(children: .contain)
    }

    private func cellView(_ cell: SduiMarkdownTable.Cell) -> some View {
        let align = cell.align.map(SduiTextAlign.init) ?? style.textAlign ?? .start
        var style = style
        style.textAlign = align
        let line = Color.secondary.opacity(0.3)
        return SduiSpanText(spans: cell.spans, style: style, linkColor: markdown.linkColor, onLink: onLink)
            .fixedSize(horizontal: false, vertical: true)
            // 読み上げは文字に付ける（マスの塗り・線は読まない）。
            .accessibilityAddTraits(cell.header ? .isHeader : [])
            .padding(.horizontal, CGFloat(SduiHtmlTableLayout.horizontalPadding))
            .padding(.vertical, CGFloat(SduiHtmlTableLayout.verticalPadding))
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: align.cellAlignment)
            .background { if cell.header { markdown.codeBackground.swiftUI } }
            .overlay(alignment: .bottom) { if cell.row + cell.rowSpan < table.rowCount { line.frame(height: 1) } }
            .overlay(alignment: .trailing) { if cell.column + cell.columnSpan < table.columnCount { line.frame(width: 1) } }
    }
}

extension SduiTextAlign {
    fileprivate init(_ align: SduiAlignment) {
        switch align {
        case .start: self = .start
        case .center: self = .center
        case .end: self = .end
        }
    }

    fileprivate var cellAlignment: Alignment {
        switch self {
        case .start: .leading
        case .center: .center
        case .end: .trailing
        }
    }
}

/// 表のマス（子は `table.cells` と同じ並び）を、列の幅と行の高さで並べる。
private struct SduiHtmlTableGrid: Layout {
    /// 幅の決め方。
    enum Fit {
        /// 使える幅いっぱいに分ける。上限なしで聞かれたら、中身の幅を答える。
        case content
        /// 使える幅いっぱいに分ける。上限なしで聞かれたら、どの列も読める幅の和を答える。
        case readable
        /// 使える幅を見ず、列を中身の幅にする（横にスクロールする表）。
        case scrolling
    }

    let table: SduiMarkdownTable
    let fit: Fit

    /// 列・行の境目（0 から。数は列・行の数 + 1）。
    struct Grid {
        let x: [Double]
        let y: [Double]

        init(widths: [Double], heights: [Double]) {
            x = Self.edges(widths)
            y = Self.edges(heights)
        }

        static func edges(_ sizes: [Double]) -> [Double] {
            var out: [Double] = [0]
            for size in sizes { out.append(out[out.count - 1] + size) }
            return out
        }
    }

    /// マスの中身の幅（提案に関係しないので 1 回だけ測る）と、提案の幅ごとの結果。子が変われば `updateCache` で捨てる。
    struct Cache {
        var natural: [Double]?
        var grids: [CGFloat?: Grid] = [:]
    }

    func makeCache(subviews: Subviews) -> Cache { Cache() }

    func updateCache(_ cache: inout Cache, subviews: Subviews) { cache = Cache() }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) -> CGSize {
        let grid = grid(proposal, subviews: subviews, cache: &cache)
        var width = grid.x.last ?? 0
        if fit == .readable, available(proposal) == nil {
            width = SduiHtmlTableLayout.readableWidth(table, cells: natural(subviews, cache: &cache))
        }
        return CGSize(width: width, height: grid.y.last ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) {
        // sizeThatFits と同じ提案で測る（キャッシュに当たり、決め方もそろう）。
        let grid = grid(proposal, subviews: subviews, cache: &cache)
        for (i, cell) in table.cells.enumerated() where i < subviews.count {
            let x = grid.x[cell.column]
            let y = grid.y[cell.row]
            let width = grid.x[cell.column + cell.columnSpan] - x
            let height = grid.y[cell.row + cell.rowSpan] - y
            subviews[i].place(
                at: CGPoint(x: bounds.minX + x, y: bounds.minY + y), anchor: .topLeading, proposal: ProposedViewSize(width: width, height: height)
            )
        }
    }

    private func available(_ proposal: ProposedViewSize) -> CGFloat? {
        fit == .scrolling ? nil : proposal.width.flatMap { $0.isFinite ? $0 : nil }
    }

    /// マスごとの、1 行で描いた幅。
    private func natural(_ subviews: Subviews, cache: inout Cache) -> [Double] {
        if let natural = cache.natural { return natural }
        let natural = subviews.map { Double($0.sizeThatFits(.unspecified).width) }
        cache.natural = natural
        return natural
    }

    private func grid(_ proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) -> Grid {
        let key = available(proposal)
        if let cached = cache.grids[key] { return cached }
        let widths = SduiHtmlTableLayout.columnWidths(table, cells: natural(subviews, cache: &cache), available: key.map { Double($0) })
        let x = Grid.edges(widths)
        let heights = zip(table.cells, subviews).map { cell, subview in
            let width = x[cell.column + cell.columnSpan] - x[cell.column]
            return Double(subview.sizeThatFits(ProposedViewSize(width: width, height: nil)).height)
        }
        let grid = Grid(widths: widths, heights: SduiHtmlTableLayout.rowHeights(table, cells: heights))
        // 提案の幅は数通りしか来ないが、念のため溜めすぎない。
        if cache.grids.count >= 8 { cache.grids.removeAll() }
        cache.grids[key] = grid
        return grid
    }
}
#endif
