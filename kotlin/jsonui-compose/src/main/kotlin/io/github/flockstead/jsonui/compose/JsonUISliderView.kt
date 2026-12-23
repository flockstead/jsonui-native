package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitHorizontalTouchSlopOrCancellation
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerInputScope
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.JsonNumberFormat
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUISliderThumb
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * `slider`（仕様 13.1 節）。Android の標準（Material 3 の Slider・RangeSlider）の形にそろえ、Material のライブラリには依存せずに描く。
 * 高さ 16dp の溝を選んだ所（primary）と残り（secondaryContainer）に分け、間に縦長のつまみ（4×44dp）を置く。刻みが 2〜26 個なら溝に
 * 刻みの点を出し、刻まないなら残りの端に印の点を出す。色は Material 3 の既定の配色（baseline）を写し、端末のダークモードに合わせる。
 *
 * 書く値・`onChange` を実行するかはコアの `Slider` が決める。指で動かしている間は [write] で `bind` に書き続け、指を離したときに、
 * 動かし始めたときの値から変わっていれば [finish]（`onChange`）を呼ぶ。読み上げ（`setProgress`）とキーボードの矢印（1 つの値のとき）では、
 * 1 段動かしてすぐ [finish] を呼ぶ。iOS の標準と同じく、押して離しただけでは動かさない。
 *
 * @param shown 出す位置。1 つの値なら `min..値`、範囲なら `下限..上限`（`Slider.value`・`Slider.bounds` で決めたもの）。
 * @param latest 今の `bind` の値。描き直しを待たずに Store から読み直す（速く動かしたときに古い値で比べない）。
 */
@Composable
internal fun JsonUISliderView(
    slider: JsonUIComponent.Slider,
    shown: ClosedFloatingPointRange<Double>,
    latest: () -> JsonValue,
    modifier: Modifier,
    write: (JsonValue) -> Unit,
    finish: () -> Unit,
) {
    val enabled = !slider.disabled && slider.bind != null && slider.max > slider.min
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val colors = sliderColors(slider)
    val currentLatest by rememberUpdatedState(latest)
    val currentWrite by rememberUpdatedState(write)
    val currentFinish by rememberUpdatedState(finish)
    val geometry = SliderGeometry(slider, rtl, with(LocalDensity.current) { THUMB_WIDTH.dp.toPx() / 2 })

    /** 1 段動かしてすぐ `onChange`（読み上げ・キーボード）。 */
    fun nudge(thumb: JsonUISliderThumb?, up: Boolean): Boolean {
        val next = slider.nudge(thumb, up, currentLatest()) ?: return false
        currentWrite(next)
        currentFinish()
        return true
    }

    // 押せないときは背景・枠線を含めて全体を薄くする（button・ほかの入力と同じ。仕様 13.1 節）。
    BoxWithConstraints(
        Modifier
            .alpha(if (enabled) 1f else DISABLED_ALPHA)
            .then(modifier)
            .fillMaxWidth()
            .height(THUMB_HEIGHT.dp)
            .pointerInput(slider, rtl, enabled, geometry.inset) {
                if (enabled) drags(slider, geometry, { currentLatest() }, { currentWrite(it) }, { currentFinish() })
            }
            .then(if (slider.isRange) Modifier else Modifier.thumbSemantics(slider, shown.endInclusive, enabled, null, ::nudge))
            .focusable(enabled && !slider.isRange)
            .onKeyEvent { event ->
                if (!enabled || slider.isRange || event.type != KeyEventType.KeyDown) return@onKeyEvent false
                when (event.key) {
                    Key.DirectionRight -> nudge(null, !rtl)
                    Key.DirectionLeft -> nudge(null, rtl)
                    Key.DirectionUp -> nudge(null, true)
                    Key.DirectionDown -> nudge(null, false)
                    else -> false
                }
            },
    ) {
        val stops = remember(slider) { stopPositions(slider) }
        Canvas(Modifier.fillMaxSize()) { drawSlider(slider, shown, geometry, colors, stops) }
        if (slider.isRange) {
            // 範囲は 2 つのつまみを別の要素として読む（下限・上限の順）。
            val width = constraints.maxWidth.toFloat()
            for ((thumb, value) in listOf(JsonUISliderThumb.LOWER to shown.start, JsonUISliderThumb.UPPER to shown.endInclusive)) {
                val center = geometry.x(value, width)
                Box(
                    Modifier
                        .offset { IntOffset((center - THUMB_HEIGHT.dp.toPx() / 2).roundToInt(), 0) }
                        .size(THUMB_HEIGHT.dp)
                        .thumbSemantics(slider, value, enabled, thumb, ::nudge),
                )
            }
        }
    }
}

/** つまみの読み上げ。値の数を進み具合として出し、読み上げの「増やす」「減らす」で 1 段動かす。 */
private fun Modifier.thumbSemantics(
    slider: JsonUIComponent.Slider,
    value: Double,
    enabled: Boolean,
    thumb: JsonUISliderThumb?,
    nudge: (JsonUISliderThumb?, Boolean) -> Boolean,
): Modifier = semantics {
    progressBarRangeInfo = ProgressBarRangeInfo(value.toFloat(), slider.min.toFloat()..maxOf(slider.max, slider.min).toFloat())
    // 割合ではなく値の数を読む（iOS と同じ）。
    stateDescription = JsonNumberFormat.canonical(value)
    if (enabled) {
        // 読み上げが渡す行き先は使わず、向きだけを見て隣の刻みへ動かす（仕様 13.1 節）。向きは渡した Float どうしで比べる。
        val reported = value.toFloat()
        setProgress { target -> if (target == reported) false else nudge(thumb, target > reported) }
    } else {
        disabled()
    }
}

/** 位置と横の座標の行き来。つまみの中心は、両端からつまみの幅の半分だけ内側を動く。 */
private class SliderGeometry(slider: JsonUIComponent.Slider, val rtl: Boolean, val inset: Float) {
    private val min = slider.min
    private val span = slider.max - slider.min

    /** 位置 [value] のつまみの中心の横の座標。 */
    fun x(value: Double, width: Float): Float {
        val fraction = if (span > 0) ((value - min) / span).coerceIn(0.0, 1.0).toFloat() else 0f
        val along = inset + fraction * (width - 2 * inset)
        return if (rtl) width - along else along
    }

    /** 横の座標 [x] の位置（`min`〜`max`）。 */
    fun value(x: Float, width: Float): Double {
        val usable = (width - 2 * inset).coerceAtLeast(1f)
        val along = if (rtl) width - x else x
        val fraction = ((along - inset) / usable).coerceIn(0f, 1f)
        return min + fraction * span
    }

    // 幅は有限（コアが min・max を ±1e15 に収める）なので、fraction は NaN にならない。
}

/**
 * 指の動き。押した所に近いつまみ（範囲で 2 つが重なっていれば、最初に動かした向き）を動かす。縦に動かしたときは親のスクロールに譲り、
 * 押して離しただけでは動かさない（iOS の標準と同じ）。動かしている間に取り消されても（props が変わった・画面から外れた）、書いた分の
 * `onChange` は実行する。
 */
private suspend fun PointerInputScope.drags(
    slider: JsonUIComponent.Slider,
    geometry: SliderGeometry,
    latest: () -> JsonValue,
    write: (JsonValue) -> Unit,
    finish: () -> Unit,
) = awaitEachGesture {
    val down = awaitFirstDown(requireUnconsumed = false)
    val width = size.width.toFloat()
    val start = latest()
    var thumb: JsonUISliderThumb? = null
    if (slider.isRange) {
        val now = slider.bounds(start, "", null)
        thumb = JsonUIComponent.Slider.nearestThumb(
            down.position.x.toDouble(),
            geometry.x(now.start, width).toDouble(),
            geometry.x(now.endInclusive, width).toDouble(),
        )
    }

    fun moveTo(x: Float) {
        val raw = geometry.value(x, width)
        val next = if (slider.isRange) {
            thumb?.let { slider.slide(it, raw, latest()) }
        } else {
            slider.slide(raw, latest())
        }
        next?.let(write)
    }
    try {
        val dragging = awaitHorizontalTouchSlopOrCancellation(down.id) { change, over ->
            if (thumb == null) thumb = JsonUIComponent.Slider.thumbMovingBy(over.toDouble(), geometry.rtl)
            change.consume()
            moveTo(change.position.x)
        } ?: return@awaitEachGesture
        horizontalDrag(dragging.id) { change ->
            change.consume()
            moveTo(change.position.x)
        }
    } finally {
        if (JsonUIComponent.Slider.shouldRunOnChange(start, latest())) finish()
    }
}

private data class SliderColors(val active: Color, val inactive: Color)

@Composable
private fun sliderColors(slider: JsonUIComponent.Slider): SliderColors {
    val dark = isSystemInDarkTheme()
    return SliderColors(
        active = slider.tint?.compose ?: jsonUIAccent() ?: if (dark) PRIMARY_DARK else PRIMARY_LIGHT,
        inactive = if (dark) TRACK_DARK else TRACK_LIGHT,
    )
}

/** 溝・刻みの点・つまみを描く。 */
private fun DrawScope.drawSlider(
    slider: JsonUIComponent.Slider,
    shown: ClosedFloatingPointRange<Double>,
    geometry: SliderGeometry,
    colors: SliderColors,
    stops: List<Double>?,
) {
    val w = size.width
    val track = TRACK_HEIGHT.dp.toPx()
    val top = (size.height - track) / 2
    val outer = track / 2
    val inner = INNER_RADIUS.dp.toPx()
    val gap = THUMB_GAP.dp.toPx() + geometry.inset
    val upperX = geometry.x(shown.endInclusive, w)
    val lowerX = if (slider.isRange) geometry.x(shown.start, w) else null
    // 書き始め側から並べた区切り（左から右の座標で）。
    val startEdge = if (geometry.rtl) w else 0f
    val endEdge = if (geometry.rtl) 0f else w

    fun segment(from: Float, to: Float, color: Color, fromOuter: Boolean, toOuter: Boolean) {
        val left = minOf(from, to)
        val right = maxOf(from, to)
        if (right - left <= 0f) return
        val leftOuter = if (from <= to) fromOuter else toOuter
        val rightOuter = if (from <= to) toOuter else fromOuter
        val l = CornerRadius(if (leftOuter) outer else inner)
        val r = CornerRadius(if (rightOuter) outer else inner)
        drawPath(Path().apply { addRoundRect(RoundRect(left, top, right, top + track, l, r, r, l)) }, color)
    }
    val dir = if (geometry.rtl) -1f else 1f
    if (lowerX == null) {
        segment(startEdge, upperX - dir * gap, colors.active, true, false)
        segment(upperX + dir * gap, endEdge, colors.inactive, false, true)
    } else {
        segment(startEdge, lowerX - dir * gap, colors.inactive, true, false)
        segment(lowerX + dir * gap, upperX - dir * gap, colors.active, false, false)
        segment(upperX + dir * gap, endEdge, colors.inactive, false, true)
    }
    val dot = DOT_SIZE.dp.toPx() / 2
    val cy = size.height / 2
    if (stops == null) {
        // 刻まないときは、残りの端に印の点（Material 3 の stop indicator）。
        drawCircle(colors.active, dot, Offset(endEdge - dir * outer, cy))
    } else {
        val thumbs = listOfNotNull(lowerX, upperX)
        for (stop in stops) {
            val x = geometry.x(stop, w)
            if (thumbs.any { abs(it - x) < gap }) continue
            val on = if (lowerX == null) stop <= shown.endInclusive else stop >= shown.start && stop <= shown.endInclusive
            drawCircle(if (on) colors.inactive else colors.active, dot, Offset(x, cy))
        }
    }
    val thumbW = THUMB_WIDTH.dp.toPx()
    for (x in listOfNotNull(lowerX, upperX)) {
        drawRoundRect(colors.active, Offset(x - thumbW / 2, 0f), Size(thumbW, size.height), CornerRadius(thumbW / 2))
    }
}

/** 刻みの点の位置（2〜26 個のときだけ。それより多い・刻まないなら `null`）。見た目のためだけに使う。 */
private fun stopPositions(slider: JsonUIComponent.Slider): List<Double>? {
    val step = slider.step ?: return null
    val span = slider.max - slider.min
    if (span <= 0) return null
    val ratio = span / step
    // 大きすぎる・小さすぎる刻みで Int があふれないよう、数える前に割合で決める。
    if (!ratio.isFinite() || ratio > MAX_TICKS - 1) return null
    val count = floor(ratio + 1e-9).toInt() + 1
    val stops = (0 until count).map { slider.min + it * step }
    return if (slider.max - stops.last() > step * 1e-6) stops + slider.max else stops
}

private const val TRACK_HEIGHT = 16
private const val THUMB_WIDTH = 4
private const val THUMB_HEIGHT = 44
private const val THUMB_GAP = 6
private const val INNER_RADIUS = 2
private const val DOT_SIZE = 4
private const val MAX_TICKS = 26
private const val DISABLED_ALPHA = 0.4f

// Material 3 の baseline の primary・secondaryContainer（progress と同じ）。
private val PRIMARY_LIGHT = Color(0xFF6750A4)
private val PRIMARY_DARK = Color(0xFFD0BCFF)
private val TRACK_LIGHT = Color(0xFFE8DEF8)
private val TRACK_DARK = Color(0xFF4A4458)
