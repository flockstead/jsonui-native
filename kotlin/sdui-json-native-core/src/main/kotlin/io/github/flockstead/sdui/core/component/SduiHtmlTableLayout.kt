package io.github.flockstead.sdui.core.component

/**
 * `html` の表の列の幅と行の高さ（仕様 13.7.1 節）。各 OS は、マス（余白を含む）を測って渡し、返った幅・高さで置くだけにする
 * （共有の表 `schema/samples/table/html-layout.json`。Swift の `SduiHtmlTableLayout` と同じ）。長さは pt / dp。
 */
public object SduiHtmlTableLayout {
    /** マスの内側の余白。 */
    public const val HORIZONTAL_PADDING: Double = 12.0
    public const val VERTICAL_PADDING: Double = 8.0

    /** 列がこれより細くなるなら、表を横にスクロールさせる（中身がこれより狭い列は中身の幅まで）。 */
    public const val MIN_READABLE_WIDTH: Double = 96.0

    /** 横にスクロールする表の列の幅の上限と、2 列以上にまたがるマスが列を広げる幅の上限。 */
    public const val MAX_CONTENT_WIDTH: Double = 240.0

    /**
     * 列の幅。[cells] はマスごとの、1 行で描いた幅（書いた改行では分ける。[SduiMarkdownBlock.Table.cells] と同じ並び）、[available] は
     * 使える幅（`null`・無限大・NaN なら上限なし）。どの列も読める幅を取れるなら [available] いっぱいに分ける（和は [available]）。取れなければ
     * 中身の幅（[MAX_CONTENT_WIDTH] まで）で、和が [available] を超える（表を横にスクロールさせる）。
     */
    public fun columnWidths(table: SduiMarkdownBlock.Table, cells: List<Double>, available: Double?): List<Double> {
        val needs = needs(table, cells)
        if (available == null || !available.isFinite() || needs.readable.sum() > available + 1e-6) return needs.content
        return SduiTableLayout.columnWidths(needs.natural, needs.words, List(table.columnCount) { null }, available)
    }

    /** どの列も読める幅の和。使える幅がこれより狭ければ、表を横にスクロールさせる。 */
    public fun readableWidth(table: SduiMarkdownBlock.Table, cells: List<Double>): Double = needs(table, cells).readable.sum()

    /** 行の高さ。[cells] はマスごとの、またいだ列の幅の和で折り返した高さ。2 行以上にまたがるマスの足りない分は、またいだ行に等しく足す。 */
    public fun rowHeights(table: SduiMarkdownBlock.Table, cells: List<Double>): List<Double> {
        val heights = MutableList(table.rowCount) { 0.0 }
        spread(heights, table.cells.mapIndexed { i, cell -> Need(cell.row, cell.rowSpan, clean(cells.getOrNull(i))) })
        return heights
    }

    private class Needs(val natural: List<Double>, val words: List<Double>) {
        /** 読める幅: 中身の幅・[MIN_READABLE_WIDTH]・折り返さない語のうち、必要なだけの幅。 */
        val readable = natural.indices.map { maxOf(minOf(natural[it], MIN_READABLE_WIDTH), words[it]) }

        /** 上限なしの幅。 */
        val content = natural.indices.map { maxOf(minOf(natural[it], MAX_CONTENT_WIDTH), words[it]) }
    }

    private fun needs(table: SduiMarkdownBlock.Table, cells: List<Double>): Needs {
        val natural = MutableList(table.columnCount) { 0.0 }
        val words = MutableList(table.columnCount) { 0.0 }
        table.cells.forEachIndexed { i, cell ->
            if (cell.columnSpan == 1 && cell.keepsOneLine) words[cell.column] = maxOf(words[cell.column], clean(cells.getOrNull(i)))
        }
        spread(
            natural,
            table.cells.mapIndexed { i, cell ->
                val width = clean(cells.getOrNull(i))
                Need(cell.column, cell.columnSpan, if (cell.columnSpan > 1) minOf(width, MAX_CONTENT_WIDTH) else width)
            },
        )
        return Needs(natural, words)
    }

    private class Need(val start: Int, val span: Int, val size: Double)

    /** またぐ数の少ないマスから順に（同じなら書いた順）、またいだ列・行の和が足りない分を等しく足す。 */
    private fun spread(sizes: MutableList<Double>, needs: List<Need>) {
        for (need in needs.sortedBy { it.span }) {
            val range = need.start until need.start + need.span
            val short = need.size - range.sumOf { sizes[it] }
            if (short > 0) for (i in range) sizes[i] += short / need.span
        }
    }

    private fun clean(v: Double?): Double = if (v != null && v.isFinite() && v > 0) v else 0.0
}
