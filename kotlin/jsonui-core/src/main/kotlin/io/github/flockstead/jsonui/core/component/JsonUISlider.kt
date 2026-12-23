package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.style.PropReader
import kotlin.math.abs
import kotlin.math.floor

/** 範囲の `slider` のつまみ（13.1 節）。 */
public enum class JsonUISliderThumb(
    /** 表での書き方。 */
    public val rawValue: String,
) {
    /** 下限のつまみ。 */
    LOWER("lower"),

    /** 上限のつまみ。 */
    UPPER("upper"),
}

/** `slider` の props。`min`・`max` は `±1e15` の中の数（既定は 0・1。外は報告して収める）で、`max` が `min` より小さければ `max` に報告して `min` にする。`step` は正の数（読めなければ報告して刻まない）。 */
internal fun PropReader.slider(): JsonUIComponent.Slider {
    val limit = JsonUIComponent.Slider.MAX_MAGNITUDE

    fun bound(key: String, fallback: Double): Double {
        val n = number(key, "a number") { it.isFinite() } ?: return fallback
        if (abs(n) > limit) {
            reportAt(key, "expected a number from -1e15 to 1e15")
            return if (n < 0) -limit else limit
        }
        return n
    }
    val lower = bound("min", 0.0)
    var upper = bound("max", 1.0)
    if (upper < lower) {
        reportAt("max", "expected a number not less than min")
        upper = lower
    }
    return JsonUIComponent.Slider(
        bind = bind(),
        min = lower,
        max = upper,
        step = number("step", "a positive number") { it.isFinite() && it > 0 },
        isRange = bool("range") ?: false,
        disabled = bool("disabled") ?: false,
        tint = color("tint"),
    )
}

/**
 * 刻みの位置を数える（Swift の `JsonUISliderStops` と同じ）。`min`・`max`・`step` を 10 進で 9 桁までの小数として表せるなら、
 * 10 の累乗を掛けた整数で数える（両 OS とも IEEE 754 の倍精度で同じ結果になる）。表せなければ倍精度のまま数える。
 * 位置は `lower + k × unit`（`k` は 0 から `last` まで）と、そこに無ければ `upper`。
 */
internal class JsonUISliderStops(min: Double, max: Double, step: Double) {
    private val lower: Double
    private val upper: Double
    private val unit: Double

    /** 掛けた 10 の累乗（倍精度のまま数えるなら 1）。 */
    private val scale: Double

    /** 最後の刻みの番号。 */
    private val last: Double

    init {
        val s = scale(listOf(min, max, step))
        if (s != null && nearestInteger(step * s) > 0) {
            lower = nearestInteger(min * s)
            upper = nearestInteger(max * s)
            unit = nearestInteger(step * s)
            scale = s
        } else {
            lower = min
            upper = max
            unit = step
            scale = 1.0
        }
        last = floor((upper - lower) / unit)
    }

    /** [value]（`min`〜`max` の中）に最も近い位置（真ん中ならば大きい方）。 */
    fun nearest(value: Double): Double {
        val v = value * scale
        val k = minOf(floor((v - lower) / unit + 0.5), last)
        val stop = stop(k)
        // 最後の刻みより先は、`upper` の方が近ければ `upper`。最後の刻みのときだけ見る（刻みの数が多く倍精度で数えると、
        // 途中の刻みの位置が `v` からずれ、ここに当たって順が逆になる。最後の刻みだけなら、`v` が大きいほど大きい位置になる）。
        if (k == last && stop < upper && upper - v <= v - stop) return upper / scale
        return minOf(stop, upper) / scale
    }

    /** 位置 [value]（[nearest] の結果）の 1 段上・下の位置。端なら [value] のまま。 */
    fun neighbor(value: Double, up: Boolean): Double {
        // [value] は位置（`lower + k × unit` か `upper` を 10 の累乗で割った数）なので、掛け戻したら整数に丸める。丸めないと、
        // 掛けた誤差で `upper` の少し下になり（4.39 × 100 = 438.99999999999994）、1 段下げたときに最後の刻みを飛ばす。
        val v = if (scale == 1.0) value else nearestInteger(value * scale)
        val k = if (v >= upper) (if (stop(last) < upper) last + 1 else last) else nearestInteger((v - lower) / unit)
        val next = if (up) k + 1 else k - 1
        if (next < 0) return lower / scale
        if (next > last) return upper / scale
        return minOf(stop(next), upper) / scale
    }

    private fun stop(k: Double): Double = lower + k * unit

    private companion object {
        /** 10 の累乗（倍精度でちょうど表せる）。 */
        val POWERS_OF_TEN = doubleArrayOf(1.0, 10.0, 100.0, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9)

        /** 2^53。 */
        const val EXACT_INTEGER_LIMIT = 9_007_199_254_740_992.0

        /**
         * すべての値が小数 `d` 桁（`d` は 0〜9）の 10 進の数として表せる最小の `10^d`。`x × 10^d` を整数に丸めて `10^d` で割ると
         * `x` にちょうど戻るかで決める（小数 `d` 桁の 10 進の数に最も近い倍精度の数なら戻る）。整数にした値が 2^53 以上になるなら `null`。
         */
        fun scale(values: List<Double>): Double? = POWERS_OF_TEN.firstOrNull { scale ->
            values.all { x ->
                val n = nearestInteger(x * scale)
                abs(n) < EXACT_INTEGER_LIMIT && n / scale == x
            }
        }

        /** 最も近い整数（真ん中は 0 から遠い方。Swift の `rounded()` と同じ）。`x + 0.5` を足すと 2^52 以上で丸めが起きるので、端数で比べる。 */
        fun nearestInteger(x: Double): Double {
            val a = abs(x)
            val f = floor(a)
            val r = if (a - f >= 0.5) f + 1 else f
            return if (x < 0) -r else r
        }
    }
}

/** [JsonUIComponent.Slider.value] の中身（`bind` の値 → つまみの位置）。 */
internal fun sliderValue(s: JsonUIComponent.Slider, value: JsonValue, location: String, report: JsonUIIssueReporter?): Double {
    val n = (value as? JsonValue.Number)?.value
    return when {
        value == JsonValue.Null -> s.min
        n != null && n.isFinite() -> {
            if (n < s.min || n > s.max) {
                report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, location, "a slider value is from min to max"))
            }
            s.snap(n)
        }
        else -> {
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, location, "a slider shows a number"))
            s.min
        }
    }
}

/** [JsonUIComponent.Slider.bounds] の中身（`bind` の値 → 2 つのつまみの位置）。 */
internal fun sliderBounds(s: JsonUIComponent.Slider, value: JsonValue, location: String, report: JsonUIIssueReporter?): ClosedFloatingPointRange<Double> {
    val lower = s.min
    val upper = s.max
    if (value == JsonValue.Null) return lower..upper
    val items = (value as? JsonValue.Array)?.items
    val a = (items?.getOrNull(0) as? JsonValue.Number)?.value
    val b = (items?.getOrNull(1) as? JsonValue.Number)?.value
    if (items == null || items.size != 2 || a == null || b == null || !a.isFinite() || !b.isFinite()) {
        report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, location, "a range slider shows [lower, upper]"))
        return lower..upper
    }
    if (a < lower || a > upper || b < lower || b > upper) {
        report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, location, "a range slider value is from min to max"))
    }
    if (a > b) {
        report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, location, "a range slider value is [lower, upper]"))
    }
    val (low, high) = s.snap(minOf(a, b)) to s.snap(maxOf(a, b))
    // `snap` は順を保つが、Swift と同じく念のため並べてから作る。
    return minOf(low, high)..maxOf(low, high)
}

/** [JsonUIComponent.Slider.snap] の中身（`-0.0` は `0.0` にする）。 */
internal fun sliderSnap(s: JsonUIComponent.Slider, raw: Double): Double {
    if (!raw.isFinite()) return s.min
    val clamped = raw.coerceIn(s.min, s.max)
    val unit = s.step ?: return sliderUnsigned(clamped)
    // 10 進に直した刻みが `min`・`max` からわずかにずれても、外には出さない。
    return sliderUnsigned(JsonUISliderStops(s.min, s.max, unit).nearest(clamped).coerceIn(s.min, s.max))
}

/** [JsonUIComponent.Slider.slide]（範囲のつまみ）の中身。 */
internal fun sliderSlideRange(s: JsonUIComponent.Slider, thumb: JsonUISliderThumb, raw: Double, current: JsonValue): JsonValue? {
    val now = s.bounds(current, "", null)
    val moved = s.snap(raw)
    val (lo, hi) = when (thumb) {
        JsonUISliderThumb.LOWER -> minOf(moved, now.endInclusive) to now.endInclusive
        JsonUISliderThumb.UPPER -> now.start to maxOf(moved, now.start)
    }
    if (lo == now.start && hi == now.endInclusive) return null
    return JsonValue.Array(listOf(JsonValue.Number(lo), JsonValue.Number(hi)))
}

/** [JsonUIComponent.Slider.nudge] の中身。 */
internal fun sliderNudge(s: JsonUIComponent.Slider, thumb: JsonUISliderThumb?, up: Boolean, current: JsonValue): JsonValue? {
    if (!s.isRange) return s.slide(sliderNeighbor(s, s.value(current, "", null), up), current)
    val now = s.bounds(current, "", null)
    val which = thumb ?: JsonUISliderThumb.LOWER
    return s.slide(which, sliderNeighbor(s, if (which == JsonUISliderThumb.LOWER) now.start else now.endInclusive, up), current)
}

/** 刻みに合った位置 [value] の 1 段上・下の位置（刻みが無ければ `max - min` の 10 分の 1 動かす）。 */
private fun sliderNeighbor(s: JsonUIComponent.Slider, value: Double, up: Boolean): Double {
    val unit = s.step ?: return s.snap(value + (s.max - s.min) / 10 * (if (up) 1 else -1))
    return sliderUnsigned(JsonUISliderStops(s.min, s.max, unit).neighbor(value, up).coerceIn(s.min, s.max))
}

/** [JsonUIComponent.Slider.Companion.nearestThumb] の中身。 */
internal fun sliderNearestThumb(x: Double, lower: Double, upper: Double): JsonUISliderThumb? {
    val toLower = kotlin.math.abs(x - lower)
    val toUpper = kotlin.math.abs(x - upper)
    if (kotlin.math.abs(toLower - toUpper) < 1) return null
    return if (toLower < toUpper) JsonUISliderThumb.LOWER else JsonUISliderThumb.UPPER
}

private fun sliderUnsigned(n: Double): Double = if (n == 0.0) 0.0 else n
