package io.github.flockstead.sdui.core.component

/** 表の区切り。行はこの順に置く。 */
internal enum class SduiHtmlTableSection { HEAD, BODY, FOOT }

/**
 * `html` の表（仕様 13.7.1 節）の、マスの置き場所（結合を解いた行・列）を決める。Swift の `SduiHtmlTable` と同じ
 * （共有の表 `schema/samples/components/html.json`）。
 */
internal object SduiHtmlTable {
    /** 列・行の上限（部品 `table` と同じ）。超えた表は、マスの中身を縦に並べる。 */
    const val MAX_COLUMNS: Int = SduiComponent.Table.MAX_COLUMNS
    const val MAX_ROWS: Int = SduiComponent.Table.MAX_ROWS

    /** 詰める前の列の番号の上限。1 行に始まるマスが [MAX_COLUMNS] を超えない限り届かない。 */
    private const val MAX_RAW_COLUMNS = MAX_COLUMNS * MAX_COLUMNS

    /** 書いたマス。[rowSpan] の 0 は、区切りの終わりまで。 */
    interface Spans {
        val columnSpan: Int
        val rowSpan: Int
    }

    /** 書いた行。[group] は書いた区切りの番号（`tbody` が 2 つあれば別の番号）で、またぐマスはこの番号の変わる所で止まる。 */
    class Row<C : Spans>(val section: SduiHtmlTableSection, val group: Int) {
        val cells: MutableList<C> = ArrayList()
    }

    /** 置いたマス。 */
    class Placed<C>(val cell: C, val row: Int, val column: Int, val rowSpan: Int, val columnSpan: Int)

    class Grid<C>(val columnCount: Int, val rowCount: Int, val cells: List<Placed<C>>)

    /**
     * マスの置き場所。[rows] は `thead`・ほか・`tfoot` の順に並べたもの。前のマスが下へまたいでいる列を避けて左から置き、先に置いた
     * マスと重なる所までは広げない。どのマスも始まらない行・列は詰める。1 列以下・列か行が上限を超える表は `null`（表にしない）。
     */
    fun <C : Spans> place(rows: List<Row<C>>): Grid<C>? {
        // 列ごとの、次に空く行。列の番号は MAX_RAW_COLUMNS から最大のまたぐ数までしか進まない。
        val free = IntArray(MAX_RAW_COLUMNS + MAX_COLUMNS)
        val placed = ArrayList<Placed<C>>()
        var sectionEnd = 0
        for ((r, row) in rows.withIndex()) {
            if (r == sectionEnd) while (sectionEnd < rows.size && rows[sectionEnd].group == row.group) sectionEnd++
            var c = 0
            for (cell in row.cells) {
                while (c < MAX_RAW_COLUMNS && free[c] > r) c++
                if (c >= MAX_RAW_COLUMNS) return null
                val limit = cell.columnSpan.coerceIn(1, MAX_COLUMNS)
                var columnSpan = 1
                while (columnSpan < limit && free[c + columnSpan] <= r) columnSpan++
                val end = if (cell.rowSpan == 0) sectionEnd else minOf(r.toLong() + maxOf(cell.rowSpan, 1), sectionEnd.toLong()).toInt()
                for (i in c until c + columnSpan) free[i] = end
                placed += Placed(cell, r, c, end - r, columnSpan)
                c += columnSpan
            }
        }
        val rowsBefore = startsBefore(placed.map { it.row }, rows.size)
        val columnsBefore = startsBefore(placed.map { it.column }, free.size)
        val rowCount = rowsBefore.last()
        val columnCount = columnsBefore.last()
        if (columnCount < 2 || columnCount > MAX_COLUMNS || rowCount > MAX_ROWS) return null
        val cells = placed.map {
            val top = rowsBefore[it.row]
            val left = columnsBefore[it.column]
            Placed(it.cell, top, left, rowsBefore[it.row + it.rowSpan] - top, columnsBefore[it.column + it.columnSpan] - left)
        }
        return Grid(columnCount, rowCount, cells)
    }

    /** 番号 0〜[count] ごとの、それより前でマスの始まる番号の数（詰めた後の番号）。 */
    private fun startsBefore(starts: List<Int>, count: Int): IntArray {
        val out = IntArray(count + 1)
        for (start in starts) out[start + 1] = 1
        for (i in 1..count) out[i] += out[i - 1]
        return out
    }
}
