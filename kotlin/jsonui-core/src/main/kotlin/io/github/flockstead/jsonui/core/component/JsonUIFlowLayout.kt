package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.style.JsonUISize
import io.github.flockstead.jsonui.core.style.JsonUIStyle

/**
 * 折り返しの並び（`row` の `wrap`。仕様 13 節）の置き方を決める、純粋な関数。両方のレンダラが子を測ってからこれで置く。
 *
 * 子を書き始めの側から横に並べ、次の子が行の残りに入らなければ次の行に送る（行の最初の子は、行より広くても置く）。
 * 入るかは「今の行の幅 + `spacing` + 子の幅 ≤ 行の幅 + [TOLERANCE]」で決める（文字の幅の小数のゆらぎで行が割れないように）。
 * 行の高さは行の中でいちばん高い子、子は行の中で `alignment` で上下に揃える。行と行の間は `lineSpacing`。
 * 行の幅が決まらない（`null`・無限）ときは折り返さず 1 行にする。位置は書き始めの側（左から右の画面なら左）からの距離で、
 * 右から左の画面ではレンダラが左右を入れ替える。表は `schema/samples/layout/flow.json`。Swift の `JsonUIFlowLayout` と同じ。
 */
public object JsonUIFlowLayout {
    /** 入るかを決めるときに許す、はみ出し（pt / dp）。 */
    public const val TOLERANCE: Double = 0.5

    /** 子の大きさ・並び全体の大きさ。 */
    public data class Size(val width: Double, val height: Double)

    /** 子の左上の位置（並びの中身の左上から。書き始めの側を x = 0 とする）。 */
    public data class Point(val x: Double, val y: Double)

    /** 置いた結果。[positions] は子と同じ順、[lines] は行ごとの子の番号、[size] は並び全体の大きさ（幅は行の幅。決まらなければ 1 行の幅）。 */
    public data class Placement(val positions: List<Point>, val lines: List<List<Int>>, val size: Size)

    /** 子の大きさ [sizes] を、行の幅 [width] の中に並べる。負・数でない大きさ・間隔は 0 として扱う。 */
    public fun place(
        sizes: List<Size>,
        width: Double?,
        spacing: Double,
        lineSpacing: Double,
        alignment: JsonUIAlignment,
    ): Placement {
        val gap = length(spacing)
        val lineGap = length(lineSpacing)
        val limit = width?.takeIf { it.isFinite() }?.let(::length)
        val items = sizes.map { Size(length(it.width), length(it.height)) }

        val lines = mutableListOf<List<Int>>()
        var current = mutableListOf<Int>()
        var used = 0.0
        items.forEachIndexed { index, item ->
            if (limit != null && current.isNotEmpty() && used + gap + item.width > limit + TOLERANCE) {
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
            var x = 0.0
            for (index in line) {
                val item = items[index]
                val offset =
                    when (alignment) {
                        JsonUIAlignment.START -> 0.0
                        JsonUIAlignment.CENTER -> (height - item.height) / 2
                        JsonUIAlignment.END -> height - item.height
                    }
                positions[index] = Point(x, top + offset)
                x += item.width + gap
            }
            widest = maxOf(widest, x - gap)
            top += height
        }
        return Placement(positions, lines, Size(limit ?: widest, top))
    }

    private fun length(value: Double): Double = if (value.isFinite() && value > 0) value else 0.0
}

/**
 * 並べ方の決まりで変わるスタイル。`wrap` の `row` は、`width`（と `aspectRatio`）が無ければ `fill` と同じ幅を取る
 * （行の幅を親から決めるため。仕様 13 節「折り返しの並び」）。ほかはそのまま。両方のレンダラが、描く前のスタイルにこれを掛ける。
 * Swift の `JsonUIComponent.layoutStyle(_:)` と同じ。
 */
public fun JsonUIComponent.layoutStyle(style: JsonUIStyle): JsonUIStyle =
    if (this is JsonUIComponent.Row && wrap && style.width == null && style.aspectRatio == null) style.copy(width = JsonUISize.Fill) else style
