package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.style.SduiSize
import io.github.flockstead.sdui.core.style.SduiStyle
import kotlin.math.floor

/**
 * 折り返しの並び（`row` の `wrap`。仕様 13 節）の置き方を決める、純粋な関数。両方のレンダラが子を測ってからこれで置く。
 *
 * 子を書き始めの側から横に並べ、次の子が行の残りに入らなければ次の行に送る（行の最初の子は、行より広くても置く）。
 * 入るかは「今の行の幅 + `spacing` + 子の幅 ≤ 行の幅 + [TOLERANCE]」で決める（文字の幅の小数のゆらぎで行が割れないように）。
 * 行の高さは行の中でいちばん高い子、子は行の中で `alignment` で上下に揃える。行と行の間は `lineSpacing`。
 * 行の幅が決まらない（`null`・無限）ときは折り返さず 1 行にする。位置は書き始めの側（左から右の画面なら左）からの距離で、
 * 右から左の画面ではレンダラが左右を入れ替える。表は `schema/samples/layout/flow.json`。Swift の `SduiFlowLayout` と同じ。
 * 1 列の最小の幅（`minColumnWidth`）があれば、子を同じ幅の列に並べる（[columns]。`grid` の列の数も同じ関数で決める）。
 */
public object SduiFlowLayout {
    /** 入るかを決めるときに許す、はみ出し（pt / dp）。 */
    public const val TOLERANCE: Double = 0.5

    /** 列が入るかを決めるときに、1 列ごとに許す不足（pt / dp。画素への丸めで列が 1 つ減らないように）。 */
    public const val COLUMN_TOLERANCE: Double = 0.25

    /** `minColumnWidth` の下限（pt / dp）。これより小さい値は読めない値にする。 */
    public const val MINIMUM_COLUMN_WIDTH: Double = 1.0

    /** 列の数の上限（`grid` の項目の上限と同じ）。 */
    internal const val MAX_COLUMNS: Int = 10_000

    /** 子の大きさ・並び全体の大きさ。 */
    public data class Size(val width: Double, val height: Double)

    /** 子の左上の位置（並びの中身の左上から。書き始めの側を x = 0 とする）。 */
    public data class Point(val x: Double, val y: Double)

    /** 同じ幅の列（[columns]）。[count] は列の数（1 以上）、[width] は 1 列の幅（pt / dp）。 */
    public data class Columns(val count: Int, val width: Double)

    /** 置いた結果。[positions] は子と同じ順、[lines] は行ごとの子の番号、[size] は並び全体の大きさ（幅は行の幅。決まらなければ 1 行の幅）。 */
    public data class Placement(val positions: List<Point>, val lines: List<List<Int>>, val size: Size)

    /**
     * 幅 [width] に、[minColumnWidth] 以上の同じ幅の列を、間に [spacing] を空けていくつ並べるか。
     *
     * 列の数は「列の数 × ([minColumnWidth] − [COLUMN_TOLERANCE]) + 間隔の和 ≤ 幅」を満たす最大で、1 つも入らなければ 1。
     * [limit] があればそれまで（`row` は並べる子の数。少ない子が行を分け合う）。1 列の幅は、間隔を引いた残りの等分。
     * 幅が決まらない（`null`・無限）か、[minColumnWidth] が [MINIMUM_COLUMN_WIDTH] より小さい・数でないときは `null`。
     */
    public fun columns(
        width: Double?,
        spacing: Double,
        minColumnWidth: Double,
        limit: Int? = null,
    ): Columns? {
        if (width == null || !width.isFinite() || !minColumnWidth.isFinite() || minColumnWidth < MINIMUM_COLUMN_WIDTH) return null
        val available = length(width)
        val gap = length(spacing)
        val fitting = floor((available + gap) / (minColumnWidth - COLUMN_TOLERANCE + gap))
        val fitted = fitting.coerceIn(1.0, MAX_COLUMNS.toDouble()).toInt()
        val count = if (limit == null) fitted else minOf(fitted, maxOf(limit, 1))
        return Columns(count, length((available - gap * (count - 1)) / count))
    }

    /**
     * 子の大きさ [sizes] を、行の幅 [width] の中に並べる。負・数でない大きさ・間隔は 0 として扱う。
     *
     * [columns] があれば、子の幅によらず `columns.count` 個ごとに行を変え、`columns.width` おきに置く（子は列の書き始めの側）。
     * [lineAlignment] は、行の幅の中での行の寄せ方（余りの無い行・[columns] があるとき・行の幅が決まらないときは変わらない）。既定は書き始めの側。
     */
    @JvmOverloads
    public fun place(
        sizes: List<Size>,
        width: Double?,
        spacing: Double,
        lineSpacing: Double,
        alignment: SduiAlignment,
        lineAlignment: SduiAlignment = SduiAlignment.START,
        columns: Columns? = null,
    ): Placement {
        val gap = length(spacing)
        val lineGap = length(lineSpacing)
        val limit = width?.takeIf { it.isFinite() }?.let(::length)
        val items = sizes.map { Size(length(it.width), length(it.height)) }
        val perLine = columns?.let { maxOf(it.count, 1) }
        val slotWidth = { index: Int -> if (columns != null) length(columns.width) else items[index].width }

        val lines = mutableListOf<List<Int>>()
        var current = mutableListOf<Int>()
        var used = 0.0
        items.forEachIndexed { index, item ->
            val full = if (perLine != null) current.size >= perLine else limit != null && used + gap + item.width > limit + TOLERANCE
            if (current.isNotEmpty() && full) {
                lines.add(current)
                current = mutableListOf()
                used = 0.0
            }
            used += (if (current.isEmpty()) 0.0 else gap) + item.width
            current.add(index)
        }
        if (current.isNotEmpty()) lines.add(current)

        val positions = MutableList(items.size) { Point(0.0, 0.0) }
        var top = 0.0
        var widest = 0.0
        lines.forEachIndexed { number, line ->
            if (number > 0) top += lineGap
            val height = line.maxOfOrNull { items[it].height } ?: 0.0
            val lineWidth = line.sumOf(slotWidth) + gap * (line.size - 1)
            val rest = if (limit == null || columns != null) 0.0 else maxOf(0.0, limit - lineWidth)
            var x =
                when (lineAlignment) {
                    SduiAlignment.START -> 0.0
                    SduiAlignment.CENTER -> rest / 2
                    SduiAlignment.END -> rest
                }
            line.forEachIndexed { slot, index ->
                // 同じ幅の列は足し込まずに番号から決める（測る側の列の端と、小数の丸めまで同じにする）。
                if (columns != null) x = slot * (length(columns.width) + gap)
                val item = items[index]
                val offset =
                    when (alignment) {
                        SduiAlignment.START -> 0.0
                        SduiAlignment.CENTER -> (height - item.height) / 2
                        SduiAlignment.END -> height - item.height
                    }
                positions[index] = Point(x, top + offset)
                x += slotWidth(index) + gap
            }
            widest = maxOf(widest, lineWidth)
            top += height
        }
        return Placement(positions, lines, Size(limit ?: widest, top))
    }

    private fun length(value: Double): Double = if (value.isFinite() && value > 0) value else 0.0
}

/**
 * 並べ方の決まりで変わるスタイル。`wrap` の `row` は、`width`（と `aspectRatio`）が無ければ `fill` と同じ幅を取る
 * （行の幅を親から決めるため。仕様 13 節「折り返しの並び」）。ほかはそのまま。両方のレンダラが、描く前のスタイルにこれを掛ける。
 * Swift の `SduiComponent.layoutStyle(_:)` と同じ。
 */
public fun SduiComponent.layoutStyle(style: SduiStyle): SduiStyle =
    if (this is SduiComponent.Row && wrap && style.width == null && style.aspectRatio == null) style.copy(width = SduiSize.Fill) else style
