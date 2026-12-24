#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// `table`（行と列のある表。仕様 13 節）。Compose の `SduiTableView` と同じ並べ方。
///
/// - 列の幅はコアの `SduiTableLayout.columnWidths` が決める。ここはセル（余白を含む）を 1 行で描いた幅を測って渡すだけ。
/// - 行の高さは、その行のセルを列の幅で折り返したときの高さのうち最も高いもの。セルの文字は縦に中央、横は列の `align`。
/// - 幅は親いっぱい（上限の無い横の中では中身の幅）。中身が入らなければ列を縮めて文字を折り返し、下限でも入らなければ
///   親には使える幅を伝えて、中身は書き終わり側へはみ出す（Compose と同じ）。
/// - ノードの `maxLines`・`minimumScaleFactor` はセルに効かせない（行を切らずに全部出す。仕様 13 節）。
/// - セルの塗り・文字の色・太さ・線・アイコンはコアの `Table.lines()` が決めたものを描くだけ（見出しの行・縞・列・セルの塗りを重ねる）。
///   アイコンは文字の前に、文字の大きさ（Dynamic Type に従う）の `SduiTableCellAppearance.iconScale` 倍で置き、文字とは
///   `iconSpacing` 空ける。アイコンの色はセルの文字の色。
/// - 区切りの線（太さ 1）は `gridLines` に従い、行の下（最後の行を除く）と、`all` なら列の右（最後の列を除く）に引く。
/// - `frozenColumns` があり、中身の幅の和が使える幅に収まらないときは、列を中身の幅にして表が自分で横にスクロールし、
///   書き始め側の列を止める（`frozenScroll`）。収まるときは今までどおり。
/// - 読み上げでは、セルを行の順に 1 つずつ読み、見出しのセルは見出しとして読む。セルの `alt` があれば文字の代わりに読む。
/// - `onRowTap` があれば、データの行のセルを押すとその行で `tapRow`（見出しの行は押せない）。読み上げではセルごとのボタン。
/// - `bind` があれば、`sortable` の列の見出しを押すと `tapHeader`（並べ替え）。並べ替えた列の見出しは文字の後ろに向きの印
///   （小さい順は chevronUp、大きい順は chevronDown）を出す。印の場所は並べ替えていなくても空けておく（押しても列の幅が変わらない）。
///   `table` は並べ替えたあとのものを渡す（`Table.sorted(by:)`）。
struct SduiTableView: View {
    let table: SduiComponent.Table
    /// ノードの文字の見た目（セルに使う）。
    let textStyle: SduiTextStyle
    /// `props` の場所（登録の無いアイコンの名前の報告に使う）。
    var location: String = "props"
    var report: SduiIssueReporter?
    /// データの行（`rows` の位置。見出しを数えない）を押したとき（`onRowTap`）。`nil` なら行は押せない。
    var tapRow: ((Int) -> Void)?
    /// 今の並べ替え（`bind` の先を読んだもの。並べ替えていなければ `nil`）。
    var sort: SduiTableSort?
    /// `sortable` の列の見出しを押したとき（列の番号）。`nil` なら見出しは押せない（`bind` が無い表）。
    var tapHeader: ((Int) -> Void)?
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    private struct Cell: Identifiable {
        let id: Int
        let appearance: SduiTableCellAppearance
        let column: Int
        let bottomLine: Bool
        /// データの行の番号（見出しの行は `nil`）。
        let dataRow: Int?
    }

    var body: some View {
        let columns = table.columns
        // セルは 1 回だけ作り、止める表の 3 つの grid（収まるか見る・スクロールする・止めた列の写し）で使い回す。
        let cells = self.cells
        if columns.isEmpty {
            // 枠は大きさ 0 で残す（ノードの padding・background は効く。Compose と同じ）。
            Color.clear.frame(width: 0, height: 0)
        } else if table.frozenColumns > 0 {
            // 中身の幅で収まれば今までどおり（ViewThatFits は上限なしの幅で収まるかを見る）。収まらなければ横にスクロールする。
            ViewThatFits(in: .horizontal) {
                grid(cells)
                frozenScroll(cells)
            }
        } else {
            grid(cells)
        }
    }

    /// セル（`cells` を 1 回だけ作って渡す）を並べたもの。[unbounded] なら列は上限なしの幅（中身の幅）、[visibleColumns] なら枠の幅をその数の列の和にする。
    private func grid(_ cells: [Cell], unbounded: Bool = false, visibleColumns: Int? = nil) -> some View {
        SduiTableGrid(
            columnCount: table.columns.count, fixed: table.columns.map(\.width), oneLine: cells.map(\.appearance.keepsOneLine),
            unbounded: unbounded, visibleColumns: visibleColumns
        ) {
            ForEach(cells) { cell in
                cellView(cell)
            }
        }
    }

    /// 横にスクロールする表。表全体をスクロールさせ、その上の書き始め側に、止めた列だけを切り出した同じ表を重ねる
    /// （同じ表なので行の高さがそろう）。重ねた方は止めた列の地を敷き、書き終わり側に線を引き、読み上げと押す操作は下の表に任せる。
    /// 止める列の数は、写しが受ける提案の幅（スクロールする表の幅）からコアが決める（止めた列が幅の半分を超えるなら減らす）。
    /// 0 列になれば写しは幅 0 で、線も地も切れて見えない。高さは中身に合わせる（親が高さを広く渡しても、写しと行がずれない）。
    private func frozenScroll(_ cells: [Cell]) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            grid(cells, unbounded: true)
        }
        .fixedSize(horizontal: false, vertical: true)
        .overlay(alignment: .topLeading) {
            grid(cells, unbounded: true, visibleColumns: table.frozenColumns)
                .background(table.frozenBackground?.swiftUI ?? Self.screenBackground)
                .overlay(alignment: .trailing) { (table.dividerColor?.swiftUI ?? Color.secondary.opacity(0.3)).frame(width: 1) }
                .clipped()
                .accessibilityHidden(true)
                .allowsHitTesting(false)
        }
    }

    /// 止めた列の地の既定（画面の地の色）。
    private static var screenBackground: Color {
        #if os(iOS) || os(visionOS)
        Color(uiColor: .systemBackground)
        #elseif os(macOS)
        Color(nsColor: .windowBackgroundColor)
        #else
        Color.clear
        #endif
    }

    /// 見出し（`header` のとき）とデータの行のセルを、行の順・列の順に並べたもの。
    private var cells: [Cell] {
        let lines = table.lines()
        var out: [Cell] = []
        for (r, line) in lines.enumerated() {
            for c in table.columns.indices {
                out.append(Cell(
                    id: out.count, appearance: c < line.count ? line[c] : SduiTableCellAppearance(text: ""),
                    column: c, bottomLine: r < lines.count - 1,
                    dataRow: table.header ? (r == 0 ? nil : r - 1) : r
                ))
            }
        }
        return out
    }

    private func cellView(_ cell: Cell) -> some View {
        let column = table.columns[cell.column]
        let a = cell.appearance
        var style = textStyle
        style.textAlign = column.align.textAlign
        style.maxLines = nil
        style.minimumScaleFactor = nil
        if let weight = a.fontWeight { style.fontWeight = weight }
        // セルはグラデーションで塗らない（Compose と同じ。ノードの color がグラデーションなら最初の色）。
        style.colorGradient = nil
        if let color = a.color { style.color = color }
        if let decoration = a.textDecoration { style.textDecoration = decoration }
        let line = table.dividerColor?.swiftUI ?? Color.secondary.opacity(0.3)
        let rowLine = table.gridLines != .none && cell.bottomLine
        let columnLine = table.gridLines == .all && cell.column < table.columns.count - 1
        // 描く行は読めない行を飛ばし、オブジェクトの行は key で引くので、アイコンの報告の場所は rows までにする（仕様 13 節）。
        let sortable = cell.dataRow == nil && tapHeader != nil && column.sortable
        let sorted = sortable && sort?.column == cell.column
        return cellContent(a, style: style, at: "\(location).rows", sortMark: sortable ? (sorted ? sortIcon : "") : nil)
            .padding(table.cellPadding.swiftUI)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: Alignment(horizontal: column.align.horizontal, vertical: .center))
            .background { fills(a.fills) }
            .overlay(alignment: .bottom) { if rowLine { line.frame(height: 1) } }
            .overlay(alignment: .trailing) { if columnLine { line.frame(width: 1) } }
            .modifier(CellLabel(alt: a.alt))
            .accessibilityAddTraits(a.header ? .isHeader : [])
            .modifier(RowTap(action: sortable ? headerAction(cell) : rowAction(cell), selected: sorted))
    }

    /// 並べ替えた列の見出しの印の名前（組み込みのアイコン）。
    private var sortIcon: String { sort?.descending == true ? "chevronDown" : "chevronUp" }

    /// 見出しのセルを押したときの動き（`sortable` の列で `tapHeader` があるときだけ）。
    private func headerAction(_ cell: Cell) -> (() -> Void)? {
        guard let tapHeader else { return nil }
        let column = cell.column
        return { tapHeader(column) }
    }

    /// セルの行を押したときの動き（データの行で `tapRow` があるときだけ）。
    private func rowAction(_ cell: Cell) -> (() -> Void)? {
        // 出どころの無い行（アプリが rowSources を渡さずに作った表など）は押せない。
        guard let row = cell.dataRow, let tapRow, table.rowSources.indices.contains(row) else { return nil }
        return { tapRow(row) }
    }

    /// 押せる行のセル。セルの枠全体（余白・塗りを含む）を押せ、読み上げではボタンとして扱う。押したときの見た目の反応は無い
    /// （iOS の既定。`onTap` と同じ）。止めた列の写しは押す操作を通すので、止めた列を押しても下の表のこのセルが受ける。
    /// 並べ替える見出しも同じ形で押せる（並べ替えた列の見出しは選ばれたものとして読む）。
    private struct RowTap: ViewModifier {
        let action: (() -> Void)?
        var selected = false

        func body(content: Content) -> some View {
            if let action {
                // 文字の無いセル（空・アイコンだけ）も読み上げで押せるよう、1 つの要素にまとめてからボタンにする。
                content
                    .contentShape(Rectangle())
                    .onTapGesture(perform: action)
                    .accessibilityElement(children: .combine)
                    .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
                    .accessibilityAction { action() }
            } else {
                content
            }
        }
    }

    /// 文字（とその前のアイコン）。[sortMark] があれば、文字の後ろに並べ替えの印を置く（空の文字なら場所だけ空ける）。
    @ViewBuilder
    private func cellContent(_ a: SduiTableCellAppearance, style: SduiTextStyle, at: String, sortMark: String?) -> some View {
        if let sortMark {
            let fontSize = sduiScaledTextSize(style.fontSize ?? SduiTextStyle.defaultFontSize, dynamicTypeSize: dynamicTypeSize)
            HStack(spacing: CGFloat(SduiTableCellAppearance.iconSpacing)) {
                plainCellContent(a, style: style, at: at)
                // 印は飾り（向きは選ばれた見出しとして読む）。並べ替えていない列は同じ大きさの空きにする。
                SduiIconView(
                    icon: SduiComponent.Icon(
                        name: sortMark.isEmpty ? "chevronUp" : sortMark, size: fontSize * SduiTableCellAppearance.iconScale, color: style.color
                    ),
                    location: at, report: nil
                )
                .opacity(sortMark.isEmpty ? 0 : 1)
                .accessibilityHidden(true)
            }
        } else {
            plainCellContent(a, style: style, at: at)
        }
    }

    @ViewBuilder
    private func plainCellContent(_ a: SduiTableCellAppearance, style: SduiTextStyle, at: String) -> some View {
        let text = SwiftUI.Text(verbatim: a.text).sduiTextStyle(style).fixedSize(horizontal: false, vertical: true)
        if let name = a.icon {
            let fontSize = sduiScaledTextSize(style.fontSize ?? SduiTextStyle.defaultFontSize, dynamicTypeSize: dynamicTypeSize)
            HStack(spacing: CGFloat(SduiTableCellAppearance.iconSpacing)) {
                // セルの読み上げは文字か alt にするので、アイコンは飾り（alt なし）。
                SduiIconView(
                    icon: SduiComponent.Icon(name: name, size: fontSize * SduiTableCellAppearance.iconScale, color: style.color),
                    location: at, report: iconReport()
                )
                if !a.text.isEmpty { text }
            }
        } else {
            text
        }
    }

    /// アイコンの報告の場所を、`.name` を付けない `rows` の場所にする（Compose と同じ）。
    private func iconReport() -> SduiIssueReporter? {
        guard let report else { return nil }
        return { issue in
            let at = issue.location.hasSuffix(".name") ? String(issue.location.dropLast(5)) : issue.location
            report(SduiIssue(issue.code, at: at, issue.message))
        }
    }

    /// 塗りを下から重ねる（行・列・セル）。
    private func fills(_ colors: [SduiColor]) -> some View {
        ZStack {
            ForEach(colors.indices, id: \.self) { colors[$0].swiftUI }
        }
    }

    /// `alt` があれば、セルの文字の代わりに読む。
    private struct CellLabel: ViewModifier {
        let alt: String?

        func body(content: Content) -> some View {
            if let alt {
                content.accessibilityElement(children: .ignore).accessibilityLabel(SwiftUI.Text(verbatim: alt))
            } else {
                content
            }
        }
    }
}

extension SduiAlignment {
    /// 文字の揃えに直したもの（表のセル）。
    fileprivate var textAlign: SduiTextAlign {
        switch self {
        case .start: .start
        case .center: .center
        case .end: .end
        }
    }
}

/// 表のセルを、列の幅と行の高さで並べる（子は行の順・列の順。数は列の数の倍数）。
private struct SduiTableGrid: Layout {
    let columnCount: Int
    let fixed: [Double?]
    /// 子ごとの、途中で折り返さないセルか（``SduiTableCellAppearance/keepsOneLine``。並びは子と同じ）。
    let oneLine: [Bool]
    /// 提案の幅を見ず、列をいつも上限なしの幅（中身の幅）にする（横にスクロールする表）。
    var unbounded = false
    /// 止めた列を切り出す写しにする。書いた `frozenColumns` を渡すと、提案の幅（下のスクロールする表の幅）でコアの
    /// `SduiTableLayout.frozenColumns` が決めた数の列の幅の和を枠の幅にする（中身はその外にも置く）。
    var visibleColumns: Int?

    /// 列ごとの中身の幅と、途中で折り返さないセルだけの幅（どちらも 1 行で描いた幅のうち最も広いもの。固定の列は 0）。
    struct ColumnWidths {
        var natural: [Double]
        var words: [Double]
    }

    struct Grid {
        var widths: [CGFloat]
        var heights: [CGFloat]
    }

    /// 中身の幅（提案に関係しないので 1 回だけ測る）と、提案の幅ごとの結果。子が変われば `updateCache` で捨てる。
    struct Cache {
        var natural: ColumnWidths?
        var grids: [CGFloat?: Grid] = [:]
    }

    func makeCache(subviews: Subviews) -> Cache { Cache() }

    func updateCache(_ cache: inout Cache, subviews: Subviews) { cache = Cache() }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) -> CGSize {
        let grid = measure(width: unbounded ? nil : proposal.width, subviews: subviews, cache: &cache)
        if let visibleColumns {
            let widths = grid.widths.map { Double($0) }
            let available = proposal.width.map { Double($0) }
            let count = SduiTableLayout.frozenColumns(widths, available: available, frozen: visibleColumns) ?? 0
            let width = SduiTableLayout.frozenWidth(widths, frozen: count)
            return CGSize(width: CGFloat(width), height: grid.heights.reduce(0, +))
        }
        var width = grid.widths.reduce(0, +)
        // 下限でも入らないとき、親に伝える幅は使える幅まで（中身は書き終わり側へはみ出す）。
        if let proposed = proposal.width, proposed.isFinite { width = min(width, max(proposed, 0)) }
        return CGSize(width: width, height: grid.heights.reduce(0, +))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) {
        // sizeThatFits と同じ提案で測る（キャッシュに当たり、決め方もそろう）。
        let grid = measure(width: unbounded ? nil : proposal.width, subviews: subviews, cache: &cache)
        var y = bounds.minY
        for (r, height) in grid.heights.enumerated() {
            var x = bounds.minX
            for (c, width) in grid.widths.enumerated() {
                let i = r * columnCount + c
                guard i < subviews.count else { return }
                subviews[i].place(at: CGPoint(x: x, y: y), anchor: .topLeading, proposal: ProposedViewSize(width: width, height: height))
                x += width
            }
            y += height
        }
    }

    private func measure(width: CGFloat?, subviews: Subviews, cache: inout Cache) -> Grid {
        let key: CGFloat? = width.flatMap { $0.isFinite ? $0 : nil }
        if let cached = cache.grids[key] { return cached }
        let natural = cache.natural ?? naturalWidths(subviews: subviews)
        cache.natural = natural
        let grid = measure(width: key, natural: natural, subviews: subviews)
        // 提案の幅は数通りしか来ないが、念のため溜めすぎない。
        if cache.grids.count >= 8 { cache.grids.removeAll() }
        cache.grids[key] = grid
        return grid
    }

    /// 中身から決める列の、見出しとセルを 1 行で描いた幅のうち最も広いもの（固定の列は 0）。
    private func naturalWidths(subviews: Subviews) -> ColumnWidths {
        guard columnCount > 0 else { return ColumnWidths(natural: [], words: []) }
        let rowCount = subviews.count / columnCount
        var natural = [Double](repeating: 0, count: columnCount)
        var words = natural
        for (i, subview) in subviews.enumerated() where i < rowCount * columnCount {
            let c = i % columnCount
            guard fixed.indices.contains(c), fixed[c] == nil else { continue }
            let width = Double(subview.sizeThatFits(.unspecified).width)
            natural[c] = max(natural[c], width)
            if oneLine.indices.contains(i), oneLine[i] { words[c] = max(words[c], width) }
        }
        return ColumnWidths(natural: natural, words: words)
    }

    /// 列の幅（コアが決める）と行の高さ。[width] が無ければ上限なし。
    private func measure(width: CGFloat?, natural: ColumnWidths, subviews: Subviews) -> Grid {
        guard columnCount > 0 else { return Grid(widths: [], heights: []) }
        let rowCount = subviews.count / columnCount
        let widths = SduiTableLayout.columnWidths(
            natural: natural.natural, words: natural.words, fixed: fixed, available: width.map { Double($0) }
        ).map { CGFloat($0) }
        var heights = [CGFloat](repeating: 0, count: rowCount)
        for r in 0..<rowCount {
            for c in 0..<columnCount where c < widths.count {
                let size = subviews[r * columnCount + c].sizeThatFits(ProposedViewSize(width: widths[c], height: nil))
                heights[r] = max(heights[r], size.height)
            }
        }
        return Grid(widths: widths, heights: heights)
    }
}
#endif
