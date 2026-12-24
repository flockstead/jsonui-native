/// `html` の表の列の幅と行の高さ（仕様 13.7.1 節）。各 OS は、マス（余白を含む）を測って渡し、返った幅・高さで置くだけにする
/// （共有の表 `schema/samples/table/html-layout.json`。Kotlin の `SduiHtmlTableLayout` と同じ）。長さは pt / dp。
public enum SduiHtmlTableLayout {
    /// マスの内側の余白。
    public static let horizontalPadding: Double = 12
    public static let verticalPadding: Double = 8
    /// 列がこれより細くなるなら、表を横にスクロールさせる（中身がこれより狭い列は中身の幅まで）。
    public static let minReadableWidth: Double = 96
    /// 横にスクロールする表の列の幅の上限と、2 列以上にまたがるマスが列を広げる幅の上限。
    public static let maxContentWidth: Double = 240

    /// 列の幅。`cells` はマスごとの、1 行で描いた幅（書いた改行では分ける。``SduiMarkdownTable/cells`` と同じ並び）、`available` は
    /// 使える幅（`nil`・無限大・NaN なら上限なし）。どの列も読める幅を取れるなら `available` いっぱいに分ける（和は `available`）。取れなければ
    /// 中身の幅（``maxContentWidth`` まで）で、和が `available` を超える（表を横にスクロールさせる）。
    public static func columnWidths(_ table: SduiMarkdownTable, cells: [Double], available: Double?) -> [Double] {
        let needs = Needs(table, cells)
        guard let available, available.isFinite, needs.readable.reduce(0, +) <= available + 1e-6 else { return needs.content }
        return SduiTableLayout.columnWidths(
            natural: needs.natural, words: needs.words, fixed: [Double?](repeating: nil, count: needs.natural.count), available: available
        )
    }

    /// どの列も読める幅の和。使える幅がこれより狭ければ、表を横にスクロールさせる。
    public static func readableWidth(_ table: SduiMarkdownTable, cells: [Double]) -> Double { Needs(table, cells).readable.reduce(0, +) }

    /// 行の高さ。`cells` はマスごとの、またいだ列の幅の和で折り返した高さ。2 行以上にまたがるマスの足りない分は、またいだ行に等しく足す。
    public static func rowHeights(_ table: SduiMarkdownTable, cells: [Double]) -> [Double] {
        var heights = [Double](repeating: 0, count: max(table.rowCount, 0))
        spread(&heights, table.cells.indices.map { (table.cells[$0].row, table.cells[$0].rowSpan, clean(cells, $0)) })
        return heights
    }

    private struct Needs {
        var natural: [Double]
        var words: [Double]

        init(_ table: SduiMarkdownTable, _ cells: [Double]) {
            natural = [Double](repeating: 0, count: max(table.columnCount, 0))
            words = natural
            var needs: [(start: Int, span: Int, size: Double)] = []
            for (i, cell) in table.cells.enumerated() {
                let width = clean(cells, i)
                if cell.columnSpan == 1, cell.keepsOneLine, words.indices.contains(cell.column) {
                    words[cell.column] = max(words[cell.column], width)
                }
                needs.append((cell.column, cell.columnSpan, cell.columnSpan > 1 ? min(width, maxContentWidth) : width))
            }
            spread(&natural, needs)
        }

        /// 読める幅: 中身の幅・`minReadableWidth`・折り返さない語のうち、必要なだけの幅。
        var readable: [Double] { zip(natural, words).map { max(min($0, minReadableWidth), $1) } }
        /// 上限なしの幅。
        var content: [Double] { zip(natural, words).map { max(min($0, maxContentWidth), $1) } }
    }

    /// またぐ数の少ないマスから順に（同じなら書いた順）、またいだ列・行の和が足りない分を等しく足す。
    private static func spread(_ sizes: inout [Double], _ needs: [(start: Int, span: Int, size: Double)]) {
        // `sorted` は同じものの順を保証しないので、書いた順も比べる。
        for (_, need) in needs.enumerated().sorted(by: { ($0.element.span, $0.offset) < ($1.element.span, $1.offset) }) {
            let range = need.start..<(need.start + max(need.span, 1))
            guard sizes.indices.contains(range.lowerBound), range.upperBound <= sizes.count else { continue }
            let short = need.size - sizes[range].reduce(0, +)
            if short > 0 { for i in range { sizes[i] += short / Double(range.count) } }
        }
    }

    private static func clean(_ values: [Double], _ i: Int) -> Double {
        values.indices.contains(i) && values[i].isFinite && values[i] > 0 ? values[i] : 0
    }
}
