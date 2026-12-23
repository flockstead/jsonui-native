package io.github.flockstead.jsonui.compose

import android.os.SystemClock
import android.provider.Settings
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.InfiniteAnimationPolicy
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.flockstead.jsonui.core.component.ANIMATION_DURATION
import io.github.flockstead.jsonui.core.component.DEFAULT_HEIGHT
import io.github.flockstead.jsonui.core.component.JsonUIChartCurve
import io.github.flockstead.jsonui.core.component.JsonUIChartLayout
import io.github.flockstead.jsonui.core.component.JsonUIChartSegment
import io.github.flockstead.jsonui.core.component.JsonUIChartSlice
import io.github.flockstead.jsonui.core.component.JsonUIChartVariant
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.axis
import io.github.flockstead.jsonui.core.component.bar
import io.github.flockstead.jsonui.core.component.legend
import io.github.flockstead.jsonui.core.component.segments
import io.github.flockstead.jsonui.core.component.seriesColor
import io.github.flockstead.jsonui.core.component.seriesVariant
import io.github.flockstead.jsonui.core.component.sliceColor
import io.github.flockstead.jsonui.core.component.slices
import io.github.flockstead.jsonui.core.component.spokenSummary
import io.github.flockstead.jsonui.core.component.tickLabel
import io.github.flockstead.jsonui.core.component.tooltipContent
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

/**
 * `chart`（数の並びのグラフ。仕様 13 節）。軸の範囲・目盛り・積み上げ・円の割合・棒の位置はコアの
 * [JsonUIComponent.Chart]・[JsonUIChartLayout] が決め、ここは 1 枚の [Canvas] に描くだけ（SwiftUI と同じ並べ方）。
 *
 * - 幅は親いっぱい、高さは書かなければ 200。凡例（`showLegend`）は下に、色の丸と名前を折り返して並べる。
 * - 棒・線・面: 書き始め側に目盛りの文字、下に項目の名前（入らなければ間引く）、目盛りの横の線（`showGrid`）と 0 の線。
 *   書き終わり側の向き（RTL）では左右を入れ替える。描く所の外へ出た値（`min`・`max` の外）は切る。
 * - 複合: 系列ごとの描き方（`series[].variant`）で、面の塗り → 棒 → 線の順に重ねる。`gradient` は棒・面を縦のグラデーションで、
 *   `curve: smooth` は線をコアの制御点（`JsonUIChartLayout.smooth`）の 3 次曲線で描く。
 * - 円・ドーナツ: 真上から時計回り。ドーナツの穴は半径の 6 割。
 * - 文字と線の色は Material 3 の onSurfaceVariant・outlineVariant・outline（明るい・暗い表示で替える）。
 * - 読み上げでは 1 つの要素として、`alt`（無ければ「名前: 値」を並べたもの）を読む。
 * - `tooltip`: 押す・横になぞると項目を選び、吹き出し（コアの `tooltipContent`）を出す。同じ項目をもう一度押すと消す。
 *   棒・線・面は選んだ項目に縦の線を引いてほかの棒を薄くし、円は選んだ切れを外へずらす（SwiftUI と同じ）。
 * - `animate`: 窓の見える範囲に初めて入ったとき（`appear` と同じ判定）、コアの `reveal` の進みで棒を伸ばし・線を書き始め側から見せ・円を回す。進みは描く段でだけ読む。
 *   アニメーションの長さが 0 の設定と、見本のスクショのテスト（[InfiniteAnimationPolicy] のある所）では動かさない。
 *
 * @param sizedHeight 高さを共通のスタイル（`height`・`aspectRatio`）で決めているか。
 */
@Composable
internal fun JsonUIChartView(chart: JsonUIComponent.Chart, sizedHeight: Boolean, modifier: Modifier) {
    val measurer = rememberTextMeasurer()
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val colors = if (isSystemInDarkTheme()) CHART_DARK else CHART_LIGHT
    val summary = remember(chart) { chart.spokenSummary }
    var selected by remember { mutableStateOf<Int?>(null) }
    val hitArea = remember { ChartHitArea() }
    val selection = selected?.takeIf { chart.tooltip && it in chart.labels.indices }
    val density = LocalDensity.current
    val context = LocalContext.current
    val reduceMotion = remember(context) {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }
    val animates = chart.animate && !reduceMotion
    // 描き上げ終わったか（一覧の外へ出て戻る・作り直しでもう一度動かさない。SwiftUI の @State と同じ）。
    var revealed by rememberSaveable { mutableStateOf(false) }
    // 出たときの動きの進み（0〜1）。動かさないなら初めから 1。
    val progress = remember { mutableFloatStateOf(if (animates && !revealed) 0f else 1f) }
    // 窓の見える範囲に初めて入ったか（スクロールの下の方のグラフは、見えるまで動き始めない。`appear` と同じ判定）。
    var reached by remember { mutableStateOf(false) }
    if (animates && !revealed) {
        LaunchedEffect(reached) {
            if (coroutineContext[InfiniteAnimationPolicy] != null || progress.floatValue >= 1f) {
                progress.floatValue = 1f
                revealed = true
                return@LaunchedEffect
            }
            if (!reached) return@LaunchedEffect
            val startedAt = SystemClock.uptimeMillis()
            try {
                while (progress.floatValue < 1f) {
                    val ms = withFrameNanos { (SystemClock.uptimeMillis() - startedAt).toDouble() }
                    progress.floatValue = JsonUIChartLayout.reveal(ms, JsonUIComponent.Chart.ANIMATION_DURATION).toFloat()
                }
            } finally {
                // 動きの途中で一覧の外へ出た（取り消された）ときも描き上げた扱いにし、戻ったらもう一度動かさない（SwiftUI と同じ）。
                revealed = true
            }
        }
    }

    // 位置 [at] の項目を選ぶ。[toggle] なら、選んでいる項目をもう一度押したとき・項目の外を押したときに消す。
    fun select(at: Offset, toggle: Boolean) {
        val item = if (chart.variant.isCircular) {
            JsonUIChartLayout.slice(
                (at.x - hitArea.center.x).toDouble(),
                (at.y - hitArea.center.y).toDouble(),
                hitArea.radius.toDouble(),
                hitArea.hole.toDouble(),
                chart.slices,
            )
        } else {
            val plot = hitArea.plot
            val offset = if (rtl) plot.right - at.x else at.x - plot.left
            val inside = at.y >= plot.top && at.y <= plot.bottom && plot.width > 0
            if (inside) JsonUIChartLayout.item((offset / plot.width).toDouble(), chart.labels.size) else null
        }
        if (toggle) {
            selected = if (item == selected) null else item
        } else if (item != null) {
            selected = item
        }
    }
    // 押す・横になぞると選ぶ（`tooltip` でなければ付けない＝押す操作は今までどおり外へ通す）。なぞりは動きを受け取らない（consume しない）ので、
    // 親のスクロール・めくりは止めない。動き始めからの横の動きが縦より大きく、10 dp を超えたら追う（SwiftUI の simultaneousGesture と同じ）。
    val touch = if (!chart.tooltip) {
        Modifier
    } else {
        Modifier
            .pointerInput(chart, rtl) { detectTapGestures { select(it, toggle = true) } }
            .pointerInput(chart, rtl) {
                val slop = 10.dp.toPx()
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    while (true) {
                        val change = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                        val moved = change.position - down.position
                        if (moved.getDistance() > slop && abs(moved.x) > abs(moved.y)) select(change.position, toggle = false)
                        if (!change.pressed) break
                    }
                }
            }
    }
    val sized = modifier
        .fillMaxWidth()
        // 共通のスタイルの高さの枠は中身の最小の制約をゆるめる（wrapContentSize）ので、Canvas は枠いっぱいに広げる（しないと高さ 0）。
        .then(if (sizedHeight) Modifier.fillMaxHeight() else Modifier.height(JsonUIComponent.Chart.DEFAULT_HEIGHT.dp))
        // 読むものが無い（項目も alt も無い）なら、名前の無い要素を残さない。
        .clearAndSetSemantics { if (summary.isNotEmpty()) contentDescription = summary }
        .then(touch)
        .then(jsonUIReachedProbe(animates && !revealed && !reached) { reached = true })
    Canvas(sized) {
        with(ChartDrawer(chart, measurer, colors, rtl, selection, hitArea, with(density) { 1.dp.toPx() }, if (animates && !revealed) progress.floatValue else 1f)) {
            val legendHeight = legend()
            val area = Rect(0f, 0f, size.width, maxOf(size.height - legendHeight, 0f))
            if (chart.variant.isCircular) pie(area) else cartesian(area)
        }
    }
}

/** 文字・線の色と、吹き出しの地と文字（Material 3 の baseline。吹き出しは inverseSurface・inverseOnSurface）。 */
private class ChartColors(val text: Color, val grid: Color, val baseline: Color, val tooltip: Color, val onTooltip: Color)

private val CHART_LIGHT = ChartColors(Color(0xFF49454F), Color(0xFFCAC4D0), Color(0xFF79747E), Color(0xFF313033), Color(0xFFF4EFF4))
private val CHART_DARK = ChartColors(Color(0xFFCAC4D0), Color(0xFF49454F), Color(0xFF938F99), Color(0xFFE6E1E5), Color(0xFF313033))

/** 最後に描いたグラフの、押した所を決めるための形（描く側が書き、押す操作が読む。描き直しは起こさない）。px。 */
private class ChartHitArea {
    /** 棒・線・面の描く所。 */
    var plot: Rect = Rect.Zero

    /** 円の真ん中・外の半径・穴の半径。 */
    var center: Offset = Offset.Zero
    var radius: Float = 0f
    var hole: Float = 0f
}

/** 選んだ円の切れを外へずらす長さ（dp。SwiftUI と同じ）。 */
private const val SLICE_LIFT = 6f

/** ドーナツの穴の半径（外の半径に対する割合）と、点に丸を付ける項目の数の上限（SwiftUI と同じ）。 */
private const val DONUT_HOLE = 0.6f
private const val MAX_DOTS = 24

private class ChartDrawer(
    val chart: JsonUIComponent.Chart,
    val measurer: TextMeasurer,
    val colors: ChartColors,
    val rtl: Boolean,
    /** 吹き出しを出している項目。 */
    val selected: Int?,
    val hitArea: ChartHitArea,
    /** 1 dp の px。 */
    val dpPx: Float,
    /** 出たときの動きの進み（0〜1）。 */
    val progress: Float,
) {
    /** 1 行の文字（入らなければ末尾を … で切る。SwiftUI と同じ）。[maxWidth] は px。 */
    private fun text(value: String, size: Int, maxWidth: Float = Float.POSITIVE_INFINITY): TextLayoutResult = measurer.measure(
        value,
        TextStyle(color = colors.text, fontSize = size.sp),
        overflow = TextOverflow.Ellipsis,
        maxLines = 1,
        constraints = if (maxWidth.isFinite()) Constraints(maxWidth = maxOf(maxWidth.toInt(), 0)) else Constraints(),
    )

    /** 書き始め側からの位置 [x]（幅 [width]）を、向きに合わせた左からの位置にする。 */
    private fun mirrored(x: Float, width: Float, rect: Rect): Float = if (rtl) rect.right - (x - rect.left) - width else x

    /** 凡例を下に描き、使った高さを返す（凡例を出さないなら 0）。 */
    fun DrawScope.legend(): Float {
        val items = chart.legend
        if (!chart.showLegend || items.isEmpty()) return 0f
        val swatch = 8.dp.toPx()
        val gap = 4.dp.toPx()
        val spacing = 12.dp.toPx()
        val lineGap = 4.dp.toPx()
        val top = 8.dp.toPx()
        // 1 行ずつ、入るだけ並べて折り返す。
        val lines = mutableListOf(mutableListOf<Pair<TextLayoutResult, Color>>())
        var lineWidth = 0f
        for (item in items) {
            val layout = text(item.name, 12, size.width - swatch - gap)
            val width = swatch + gap + layout.size.width
            if (lines.last().isNotEmpty() && lineWidth + spacing + width > size.width) {
                lines += mutableListOf<Pair<TextLayoutResult, Color>>()
                lineWidth = 0f
            }
            lineWidth += (if (lines.last().isEmpty()) 0f else spacing) + width
            lines.last() += layout to item.color.compose
        }
        val heights = lines.map { line -> maxOf(line.maxOfOrNull { it.first.size.height.toFloat() } ?: 0f, swatch) }
        val total = top + heights.sum() + lineGap * maxOf(lines.size - 1, 0)
        var y = size.height - total + top
        val bounds = Rect(Offset.Zero, size)
        lines.zip(heights).forEach { (line, height) ->
            var x = 0f
            for ((layout, color) in line) {
                val width = swatch + gap + layout.size.width
                val left = mirrored(x, width, bounds)
                val swatchX = if (rtl) left + width - swatch else left
                drawCircle(color, swatch / 2, Offset(swatchX + swatch / 2, y + height / 2))
                val textX = if (rtl) left else left + swatch + gap
                drawText(layout, topLeft = Offset(textX, y + (height - layout.size.height) / 2))
                x += width + spacing
            }
            y += height + lineGap
        }
        return total
    }

    fun DrawScope.cartesian(area: Rect) {
        val axis = chart.axis
        val tickTexts = axis.ticks.map { text(chart.tickLabel(it, axis), 11) }
        val labelHeight = tickTexts.maxOfOrNull { it.size.height.toFloat() } ?: 13.sp.toPx()
        val yLabelWidth = tickTexts.maxOfOrNull { it.size.width.toFloat() } ?: 0f
        val names = chart.labels.map { text(it, 11) }
        val nameHeight = if (chart.labels.any { it.isNotEmpty() }) maxOf(names.maxOfOrNull { it.size.height.toFloat() } ?: 0f, labelHeight) else 0f
        val labelGap = 6.dp.toPx()
        val nameGap = 4.dp.toPx()
        val gutter = yLabelWidth + labelGap
        val bottom = if (nameHeight > 0) nameHeight + nameGap else labelHeight / 2
        val plot = Rect(
            area.left + (if (rtl) 0f else gutter),
            area.top + labelHeight / 2,
            area.left + (if (rtl) 0f else gutter) + maxOf(area.width - gutter, 0f),
            area.top + labelHeight / 2 + maxOf(area.height - labelHeight / 2 - bottom, 0f),
        )
        hitArea.plot = plot
        if (plot.width <= 0 || plot.height <= 0) return

        fun y(value: Double): Float = plot.bottom - axis.fraction(value).toFloat() * plot.height
        val line = 1.dp.toPx()
        // 目盛りの線と文字。目盛りの間が文字の高さより狭い（大きな文字など）ときは、文字だけ間引く（0 は残す）。
        val tickGap = if (axis.ticks.size > 1) abs(y(axis.ticks[1]) - y(axis.ticks[0])) else plot.height
        val tickStride = JsonUIChartLayout.labelStride(axis.ticks.size, tickGap.toDp().value.toDouble(), labelHeight.toDp().value.toDouble())
        axis.ticks.forEachIndexed { i, tick ->
            val ty = y(tick)
            if (chart.showGrid) drawRect(colors.grid, Offset(plot.left, ty - line / 2), Size(plot.width, line))
            if (!JsonUIChartLayout.tickLabelShown(i, axis.ticks, tickStride)) return@forEachIndexed
            val layout = tickTexts[i]
            val x = if (rtl) plot.right + labelGap else plot.left - labelGap - layout.size.width
            drawText(layout, topLeft = Offset(x, ty - layout.size.height / 2f))
        }
        // 0 の線（範囲の外なら下端）。
        val zero = y(minOf(maxOf(0.0, axis.lower), axis.upper))
        drawRect(colors.baseline, Offset(plot.left, zero - line / 2), Size(plot.width, line))
        // 項目の名前（入らなければ間引く）。
        val count = chart.labels.size
        if (nameHeight > 0 && count > 0) {
            val band = plot.width / count
            // コアの決め方は dp（SwiftUI の pt と同じ）で比べる。
            val stride = JsonUIChartLayout.labelStride(count, band.toDp().value.toDouble(), (names.maxOfOrNull { it.size.width } ?: 0).toDp().value.toDouble())
            for (i in 0 until count step stride) {
                val layout = names[i]
                val center = mirrored(plot.left + JsonUIChartLayout.center(i, count).toFloat() * plot.width, 0f, plot)
                drawText(layout, topLeft = Offset(center - layout.size.width / 2f, plot.bottom + nameGap))
            }
        }
        val segments = chart.segments

        fun x(i: Int): Float = mirrored(plot.left + JsonUIChartLayout.center(i, count).toFloat() * plot.width, 0f, plot)
        val kinds = segments.indices.map { chart.seriesVariant(it) }

        fun line(path: Path, run: List<Int>, value: (Int) -> Double, move: Boolean) = addChartLine(path, run.map { Offset(x(it), y(value(it))) }, run.map(value), ::y, move)
        // 線・面は、出たときの動きの間、書き始め側から幅 × 進みだけを見せる（SwiftUI と同じ）。
        val shownWidth = plot.width * progress.coerceAtLeast(0f)
        val shownLeft = mirrored(plot.left, shownWidth, plot)
        val shown = Rect(shownLeft, plot.top, shownLeft + shownWidth, plot.bottom)

        // 棒は軸の 0（範囲の外なら近い端）から伸ばす。積み上げの段も下端ごと縮めるので、段の間が開かない。
        val origin = minOf(maxOf(0.0, axis.lower), axis.upper)

        fun grown(v: Double): Double = origin + (v - origin) * progress
        clipRect(plot.left, plot.top, plot.right, plot.bottom) {
            // 面を先に全部塗り、棒、線（面の線を含む）の順に重ねる（複合のグラフでも線が棒に隠れない。SwiftUI と同じ）。
            segments.forEachIndexed { j, row ->
                if (kinds[j] != JsonUIChartVariant.AREA) return@forEachIndexed
                val color = chart.seriesColor(j).compose
                for (run in chartRuns(row)) {
                    // 上の線を書き始め側から引き、下端の線を戻ってつなぐ（積み上げなら下端も同じ曲線にする）。
                    val path = Path()
                    line(path, run, { row[it]?.value ?: 0.0 }, move = true)
                    line(path, run.reversed(), { row[it]?.base ?: 0.0 }, move = false)
                    path.close()
                    clipRect(shown.left, shown.top, shown.right, shown.bottom) {
                        if (chart.gradient) {
                            // 描く所の上端で色の 45%、下端で 0%。
                            drawPath(path, Brush.verticalGradient(listOf(color.copy(alpha = color.alpha * 0.45f), color.copy(alpha = 0f)), plot.top, plot.bottom))
                        } else {
                            drawPath(path, color.copy(alpha = color.alpha * 0.3f))
                        }
                    }
                }
            }
            segments.forEachIndexed { j, row ->
                if (kinds[j] != JsonUIChartVariant.BAR) return@forEachIndexed
                row.forEachIndexed { i, segment ->
                    // 選んだ項目があれば、ほかの項目の棒を薄くする。
                    val base = chart.seriesColor(j).compose
                    val color = if (selected == null || selected == i) base else base.copy(alpha = base.alpha * 0.35f)
                    if (segment == null || !segment.base.isFinite() || !segment.value.isFinite()) return@forEachIndexed
                    val bar = chart.bar(i, j) ?: return@forEachIndexed
                    val width = bar.width.toFloat() * plot.width
                    val left = mirrored(plot.left + bar.start.toFloat() * plot.width, width, plot)
                    val start = grown(segment.base)
                    val end = grown(segment.value)
                    val top = y(maxOf(start, end))
                    val size = Size(width, y(minOf(start, end)) - top)
                    if (chart.gradient) {
                        // 値の端で色そのまま、下端（積んだ下の端）で 40%。
                        val brush = Brush.verticalGradient(listOf(color, color.copy(alpha = color.alpha * 0.4f)), y(end), y(start))
                        drawRect(brush, Offset(left, top), size)
                    } else {
                        drawRect(color, Offset(left, top), size)
                    }
                }
            }
            segments.forEachIndexed { j, row ->
                if (kinds[j] == JsonUIChartVariant.BAR) return@forEachIndexed
                val color = chart.seriesColor(j).compose
                for (run in chartRuns(row)) {
                    val path = Path()
                    line(path, run, { row[it]?.value ?: 0.0 }, move = true)
                    clipRect(shown.left, shown.top, shown.right, shown.bottom) {
                        drawPath(path, color, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
                        if (count <= MAX_DOTS || run.size == 1) {
                            run.forEach { i -> drawCircle(color, 3.dp.toPx(), Offset(x(i), y(row[i]?.value ?: 0.0))) }
                        }
                    }
                }
            }
        }
        val chosen = selected ?: return
        // 選んだ項目の縦の線と、線・面の点の大きな丸。
        val guideX = x(chosen)
        drawRect(colors.baseline, Offset(guideX - line / 2, plot.top), Size(line, plot.height))
        clipRect(plot.left, plot.top, plot.right, plot.bottom) {
            segments.forEachIndexed { j, row ->
                if (kinds[j] == JsonUIChartVariant.BAR) return@forEachIndexed
                val segment = row.getOrNull(chosen) ?: return@forEachIndexed
                if (!segment.value.isFinite()) return@forEachIndexed
                drawCircle(chart.seriesColor(j).compose, 5.dp.toPx(), Offset(guideX, y(segment.value)))
            }
        }
        tooltip(chosen, guideX, plot.top + 4.dp.toPx(), area)
    }

    /**
     * 吹き出しを描く。横は [anchor] に真ん中を合わせて [bounds] に収め（コアの `tooltipStart`。dp で決める）、上端は [top]。
     * 色は Material 3 の inverseSurface・inverseOnSurface（SwiftUI と同じ）。
     */
    private fun DrawScope.tooltip(item: Int, anchor: Float, top: Float, bounds: Rect) {
        val content = chart.tooltipContent(item) ?: return
        val padding = 8.dp.toPx()
        val dot = 6.dp.toPx()
        val dotGap = 6.dp.toPx()
        val lineGap = 2.dp.toPx()
        val maxWidth = maxOf(bounds.width - padding * 2 - dot - dotGap, 0f).toInt()
        val lines = mutableListOf<Pair<TextLayoutResult, Color?>>()
        val strong = SpanStyle(color = colors.onTooltip, fontWeight = FontWeight.SemiBold)
        if (content.title.isNotEmpty()) {
            lines += measurer.measure(
                AnnotatedString(content.title, strong),
                TextStyle(fontSize = 12.sp),
                overflow = TextOverflow.Ellipsis,
                maxLines = 1,
                constraints = Constraints(maxWidth = maxWidth),
            ) to null
        }
        for (row in content.rows) {
            val text = buildAnnotatedString {
                if (row.name.isNotEmpty()) withStyle(SpanStyle(color = colors.onTooltip.copy(alpha = 0.8f))) { append(row.name + " ") }
                withStyle(strong) { append(row.text) }
            }
            lines += measurer.measure(
                text,
                TextStyle(fontSize = 12.sp),
                overflow = TextOverflow.Ellipsis,
                maxLines = 1,
                constraints = Constraints(maxWidth = maxWidth),
            ) to row.color.compose
        }
        if (lines.isEmpty()) return
        val contentWidth = lines.maxOf { (layout, color) -> layout.size.width + if (color == null) 0f else dot + dotGap }
        val width = minOf(contentWidth + padding * 2, bounds.width)
        val height = lines.sumOf { it.first.size.height } + lineGap * (lines.size - 1) + padding * 2
        val center = if (rtl) bounds.right - anchor else anchor - bounds.left
        val start = JsonUIChartLayout.tooltipStart((center / dpPx).toDouble(), (width / dpPx).toDouble(), (bounds.width / dpPx).toDouble()).toFloat() * dpPx
        val left = mirrored(bounds.left + start, width, bounds)
        drawRoundRect(colors.tooltip, Offset(left, top), Size(width, height), CornerRadius(8.dp.toPx()))
        var y = top + padding
        for ((layout, color) in lines) {
            var x = if (rtl) left + width - padding else left + padding
            if (color != null) {
                val dotX = if (rtl) x - dot else x
                drawCircle(color, dot / 2, Offset(dotX + dot / 2, y + layout.size.height / 2f))
                x = if (rtl) x - dot - dotGap else x + dot + dotGap
            }
            drawText(layout, topLeft = Offset(if (rtl) x - layout.size.width else x, y))
            y += layout.size.height + lineGap
        }
    }

    /**
     * 点 [points]（値 [values]）を通る線を [path] に足す。`curve: smooth` なら、コアの [JsonUIChartLayout.smooth] の制御点で
     * 3 次曲線にする（横は点の間の 1/3 と 2/3）。[move] なら始めの点へ移ってから、そうでなければ今の点から直線でつないでから引く（SwiftUI と同じ）。
     */
    private fun addChartLine(path: Path, points: List<Offset>, values: List<Double>, y: (Double) -> Float, move: Boolean) {
        val first = points.firstOrNull() ?: return
        if (move) path.moveTo(first.x, first.y) else path.lineTo(first.x, first.y)
        if (chart.curve != JsonUIChartCurve.SMOOTH || points.size <= 2) {
            points.drop(1).forEach { path.lineTo(it.x, it.y) }
            return
        }
        JsonUIChartLayout.smooth(values).forEachIndexed { i, cubic ->
            val a = points[i]
            val b = points[i + 1]
            path.cubicTo(a.x + (b.x - a.x) / 3, y(cubic.control1), a.x + (b.x - a.x) * 2 / 3, y(cubic.control2), b.x, b.y)
        }
    }

    fun DrawScope.pie(area: Rect) {
        // 選んだ切れを外へずらす分だけ、円を小さくしておく。
        val radius = minOf(area.width, area.height) / 2 - if (chart.tooltip) SLICE_LIFT.dp.toPx() else 0f
        val pieCenter = area.center
        val hole = if (chart.variant == JsonUIChartVariant.DONUT) maxOf(radius, 0f) * DONUT_HOLE else 0f
        hitArea.center = pieCenter
        hitArea.radius = maxOf(radius, 0f)
        hitArea.hole = hole
        if (radius <= 0) return
        chart.slices.forEachIndexed { i, whole ->
            // 出たときの動きの間は、割合に進みを掛けて真上から回す（SwiftUI と同じ）。
            val slice = JsonUIChartSlice(whole.start * progress, whole.end * progress)
            if (slice.end <= slice.start) return@forEachIndexed
            // 選んだ切れは真ん中の角度の向きへずらす（真上から時計回り。y は下向き）。
            val mid = (slice.start + slice.end) * PI - PI / 2
            val lift = if (selected == i) SLICE_LIFT.dp.toPx() else 0f
            val center = Offset(pieCenter.x + lift * cos(mid).toFloat(), pieCenter.y + lift * sin(mid).toFloat())
            val outer = Rect(center, radius)
            val inner = Rect(center, hole)
            // 真上（-90 度）から時計回り（Compose の角度は y が下向きなので、増えると時計回り）。
            val start = (slice.start * 360 - 90).toFloat()
            val sweep = ((slice.end - slice.start) * 360).toFloat()
            val path = Path()
            if (slice.end - slice.start >= 1) {
                // 1 周の円（値が 1 つだけ）。arcTo は 360 度を 0 度として扱うので、円として足す（SwiftUI と同じ）。
                path.addOval(outer)
                if (hole > 0) path.addOval(inner)
                path.fillType = PathFillType.EvenOdd
            } else if (hole > 0) {
                path.arcTo(outer, start, sweep, forceMoveTo = true)
                path.arcTo(inner, start + sweep, -sweep, forceMoveTo = false)
            } else {
                path.moveTo(center.x, center.y)
                path.arcTo(outer, start, sweep, forceMoveTo = false)
            }
            path.close()
            drawPath(path, chart.sliceColor(i).compose)
        }
        // 円は書き始め側の上の角に出す（円は真ん中にあるので、角は空いていることが多い。SwiftUI と同じ）。
        selected?.let { tooltip(it, if (rtl) area.right else area.left, area.top, area) }
    }
}

/** 値の続く項目の並び（値の無い項目で線を切る）。 */
private fun chartRuns(row: List<JsonUIChartSegment?>): List<List<Int>> {
    val runs = mutableListOf<List<Int>>()
    var current = mutableListOf<Int>()
    row.forEachIndexed { i, segment ->
        if (segment != null && segment.base.isFinite() && segment.value.isFinite()) {
            current += i
        } else if (current.isNotEmpty()) {
            runs += current
            current = mutableListOf()
        }
    }
    if (current.isNotEmpty()) runs += current
    return runs
}
