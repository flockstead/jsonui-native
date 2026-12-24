/// 表の区切り。行はこの順に置く。
enum SduiHtmlTableSection: CaseIterable {
    case head, body, foot
}

/// `html` の表（仕様 13.7.1 節）の、マスの置き場所（結合を解いた行・列）を決める。Kotlin の `SduiHtmlTable` と同じ
/// （共有の表 `schema/samples/components/html.json`）。
enum SduiHtmlTable {
    /// 列・行の上限（部品 `table` と同じ）。超えた表は、マスの中身を縦に並べる。
    static let maxColumns = SduiComponent.Table.maxColumns
    static let maxRows = SduiComponent.Table.maxRows
    /// 詰める前の列の番号の上限。1 行に始まるマスが `maxColumns` を超えない限り届かない。
    private static let maxRawColumns = maxColumns * maxColumns

    /// 書いたマスのまたぐ数。`rowSpan` の 0 は、区切りの終わりまで。
    struct Spans {
        let columnSpan: Int
        let rowSpan: Int
    }

    /// 置いたマス（`rows` のマスと同じ順）。
    struct Placed {
        var row: Int
        var column: Int
        var rowSpan: Int
        var columnSpan: Int
    }

    struct Grid {
        let columnCount: Int
        let rowCount: Int
        let cells: [Placed]
    }

    /// マスの置き場所。`rows` は `thead`・ほか・`tfoot` の順に並べたもの。`group` は書いた区切りの番号（`tbody` が 2 つあれば別の番号）で、
    /// またぐマスはこの番号の変わる所で止まる。前のマスが下へまたいでいる列を避けて左から置き、先に置いた
    /// マスと重なる所までは広げない。どのマスも始まらない行・列は詰める。1 列以下・列か行が上限を超える表は `nil`（表にしない）。
    static func place(_ rows: [(group: Int, cells: [Spans])]) -> Grid? {
        // 列ごとの、次に空く行。列の番号は maxRawColumns から最大のまたぐ数までしか進まない。
        var free = [Int](repeating: 0, count: maxRawColumns + maxColumns)
        var placed: [Placed] = []
        var sectionEnd = 0
        for (r, row) in rows.enumerated() {
            if r == sectionEnd { while sectionEnd < rows.count, rows[sectionEnd].group == row.group { sectionEnd += 1 } }
            var c = 0
            for cell in row.cells {
                while c < maxRawColumns, free[c] > r { c += 1 }
                if c >= maxRawColumns { return nil }
                let limit = min(max(cell.columnSpan, 1), maxColumns)
                var columnSpan = 1
                while columnSpan < limit, free[c + columnSpan] <= r { columnSpan += 1 }
                let rowSpan = cell.rowSpan == 0 ? sectionEnd - r : min(max(cell.rowSpan, 1), sectionEnd - r)
                for i in c..<(c + columnSpan) { free[i] = r + rowSpan }
                placed.append(Placed(row: r, column: c, rowSpan: rowSpan, columnSpan: columnSpan))
                c += columnSpan
            }
        }
        let rowsBefore = startsBefore(placed.map(\.row), count: rows.count)
        let columnsBefore = startsBefore(placed.map(\.column), count: free.count)
        let rowCount = rowsBefore[rows.count]
        let columnCount = columnsBefore[free.count]
        if columnCount < 2 || columnCount > maxColumns || rowCount > maxRows { return nil }
        let cells = placed.map { cell in
            let top = rowsBefore[cell.row]
            let left = columnsBefore[cell.column]
            return Placed(
                row: top, column: left, rowSpan: rowsBefore[cell.row + cell.rowSpan] - top,
                columnSpan: columnsBefore[cell.column + cell.columnSpan] - left
            )
        }
        return Grid(columnCount: columnCount, rowCount: rowCount, cells: cells)
    }

    /// 番号 0〜`count` ごとの、それより前でマスの始まる番号の数（詰めた後の番号）。
    private static func startsBefore(_ starts: [Int], count: Int) -> [Int] {
        var out = [Int](repeating: 0, count: count + 1)
        for start in starts { out[start + 1] = 1 }
        for i in 0..<count { out[i + 1] += out[i] }
        return out
    }
}
