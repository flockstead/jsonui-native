package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.expression.JsonUINumberFormat
import io.github.flockstead.jsonui.core.expression.JsonUITemplate
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.PropReader
import io.github.flockstead.jsonui.core.valueAt
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.sqrt

/** グラフの種類（`variant`。Swift の `JsonUIChartVariant` と同じ）。 */
public enum class JsonUIChartVariant(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 棒（既定）。系列が 2 つ以上なら項目の中で横に並べる（`stacked` なら積む）。 */
    BAR("bar"),

    /** 折れ線。 */
    LINE("line"),

    /** 折れ線の下を塗ったもの。 */
    AREA("area"),

    /** 円。 */
    PIE("pie"),

    /** 真ん中の空いた円。 */
    DONUT("donut"),
    ;

    /** 円（`pie`・`donut`）か。 */
    public val isCircular: Boolean get() = this == PIE || this == DONUT
}

/** 線・面の線のつなぎ方（`curve`。Swift の `JsonUIChartCurve` と同じ）。 */
public enum class JsonUIChartCurve(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 点と点を直線でつなぐ（既定）。 */
    LINEAR("linear"),

    /** なめらかな曲線でつなぐ。点の値を飛び越えない（隣り合う 2 点の間で、両端の値の外へ出ない）。 */
    SMOOTH("smooth"),
}

/**
 * グラフの系列。[values] は項目ごとの値（値の無い項目は `null`）。[color] が `null` なら [JsonUIComponent.Chart.PALETTE] から。
 * [variant] は描き方（`bar`・`line`・`area`。`null` ならグラフの `variant`。棒と線を 1 つのグラフに重ねるときに書く）。
 */
public data class JsonUIChartSeries(
    val name: String,
    val values: List<Double?>,
    val color: JsonUIColor? = null,
    val variant: JsonUIChartVariant? = null,
)

/** なめらかな線の、点 i から点 i + 1 への 3 次ベジェ曲線の 2 つの制御点の値。横の位置は点 i から項目の幅の 1/3 と 2/3。 */
public data class JsonUIChartCubic(val control1: Double, val control2: Double)

/** 縦の軸。[lower] < [upper]。[ticks] は目盛りの値（小さい順）、[fractionDigits] は目盛りの文字の小数の桁数。 */
public data class JsonUIChartAxis(val lower: Double, val upper: Double, val ticks: List<Double>, val fractionDigits: Int) {
    /** 値 [value] の高さの割合（下端 0・上端 1。範囲の外は 0〜1 の外になり、描く側が切る）。 */
    public fun fraction(value: Double): Double = (value - lower) / (upper - lower)
}

/** 棒（線・面の点）の下端 [base] と上端 [value]（積み上げなら前の系列の上に積んだ位置）。 */
public data class JsonUIChartSegment(val base: Double, val value: Double)

/** 円の 1 項目。真上から時計回りに、1 周を 1 とした割合の始まりと終わり。 */
public data class JsonUIChartSlice(val start: Double, val end: Double)

/** 凡例の 1 つ。 */
public data class JsonUIChartLegendItem(val name: String, val color: JsonUIColor)

/** 吹き出し（`tooltip`）の中身。[title] は見出し（項目の名前）、[rows] は系列ごとの行（円は 1 行）。 */
public data class JsonUIChartTooltip(val title: String, val rows: List<JsonUIChartTooltipRow>)

/** 吹き出しの 1 行（色の丸・名前・値）。名前が空なら値だけを出す。 */
public data class JsonUIChartTooltipRow(val name: String, val text: String, val color: JsonUIColor)

/** 棒の、描く幅を 1 とした書き始め側からの位置と幅。 */
public data class JsonUIChartBar(val start: Double, val width: Double)

internal val CHART_PALETTE: List<JsonUIColor> = listOf(
    JsonUIColor(0x4E, 0x79, 0xA7), JsonUIColor(0xF2, 0x8E, 0x2B), JsonUIColor(0xE1, 0x57, 0x59), JsonUIColor(0x76, 0xB7, 0xB2),
    JsonUIColor(0x59, 0xA1, 0x4F), JsonUIColor(0xED, 0xC9, 0x48), JsonUIColor(0xB0, 0x7A, 0xA1), JsonUIColor(0xFF, 0x9D, 0xA7),
)

/** 系列 [index] の色（書いていなければ [JsonUIComponent.Chart.PALETTE] から）。 */
public fun JsonUIComponent.Chart.seriesColor(index: Int): JsonUIColor =
    series.getOrNull(index)?.color ?: CHART_PALETTE[maxOf(index, 0) % CHART_PALETTE.size]

/** 円の項目 [index] の色（[JsonUIComponent.Chart.PALETTE] から）。 */
public fun JsonUIComponent.Chart.sliceColor(index: Int): JsonUIColor = CHART_PALETTE[maxOf(index, 0) % CHART_PALETTE.size]

/** 系列 [index] の描き方（棒・線・面）。系列の `variant` が無ければグラフの `variant`。円ではグラフの `variant`。 */
public fun JsonUIComponent.Chart.seriesVariant(index: Int): JsonUIChartVariant =
    if (variant.isCircular) variant else series.getOrNull(index)?.variant ?: variant

/** 項目 [item] の系列 [index] の棒（棒の系列でなければ `null`）。棒の系列だけを数えて並べる（線・面の系列は場所を取らない）。 */
public fun JsonUIComponent.Chart.bar(item: Int, index: Int): JsonUIChartBar? {
    if (seriesVariant(index) != JsonUIChartVariant.BAR) return null
    val bars = series.indices.filter { seriesVariant(it) == JsonUIChartVariant.BAR }
    val position = bars.indexOf(index).takeIf { it >= 0 } ?: return null
    return JsonUIChartLayout.bar(item, position, labels.size, bars.size, stacked)
}

private val STACK_KINDS = listOf(JsonUIChartVariant.BAR, JsonUIChartVariant.LINE, JsonUIChartVariant.AREA)

/** 系列ごと・項目ごとの棒（線・面の点）の下端と上端。値の無い項目は `null`。積み上げは同じ描き方の系列どうしで積む。 */
public val JsonUIComponent.Chart.segments: List<List<JsonUIChartSegment?>>
    get() = JsonUIChartLayout.segments(
        series.map { it.values },
        stacked,
        series.indices.map { STACK_KINDS.indexOf(seriesVariant(it)).coerceAtLeast(0) },
    )

/** 縦の軸（範囲と目盛り）。棒・面の系列が 1 つでもあれば 0 を入れる（線だけなら入れない）。 */
public val JsonUIComponent.Chart.axis: JsonUIChartAxis
    get() {
        val includeZero = if (series.isEmpty()) variant != JsonUIChartVariant.LINE else series.indices.any { seriesVariant(it) != JsonUIChartVariant.LINE }
        return JsonUIChartLayout.axis(segments.flatMap { row -> row.mapNotNull { it?.value } }, includeZero, min, max)
    }

/** 円の項目ごとの割合（1 つ目の系列の値から）。 */
public val JsonUIComponent.Chart.slices: List<JsonUIChartSlice>
    get() = JsonUIChartLayout.slices(series.firstOrNull()?.values ?: labels.map { null })

/** 凡例（円は項目の名前、ほかは系列の名前）。 */
public val JsonUIComponent.Chart.legend: List<JsonUIChartLegendItem>
    get() = if (variant.isCircular) {
        labels.indices.map { JsonUIChartLegendItem(labels[it], sliceColor(it)) }
    } else {
        series.indices.map { JsonUIChartLegendItem(series[it].name, seriesColor(it)) }
    }

/** 目盛りの文字（`formatNumber` と同じ書き方で、小数は目盛りの刻みの桁。負の数は `-` を前に付ける）。 */
public fun JsonUIComponent.Chart.tickLabel(value: Double, axis: JsonUIChartAxis): String =
    if (value.isFinite()) valueText(value, axis.fractionDigits) else "-"

/**
 * 読み上げの説明。[JsonUIComponent.Chart.alt] があればそれ。無ければ「名前: 値」を `; ` でつなぐ（系列が 2 つ以上なら
 * 「名前: 系列 値, 系列 値」、円は「名前: 値 (割合%)」。値が割合と同じ文字なら割合を重ねない。値の無いものは `-`）。Swift の `spokenSummary` と同じ。
 */
public val JsonUIComponent.Chart.spokenSummary: String
    get() {
        alt?.let { return it }
        if (variant.isCircular) {
            val slices = slices
            return labels.indices.joinToString("; ") { i -> "${labels[i]}: ${sliceText(i, slices)}" }
        }
        return labels.indices.joinToString("; ") { i ->
            val parts = series.map { s ->
                val text = s.values.getOrNull(i)?.let { valueText(it, null) } ?: "-"
                if (series.size > 1) "${s.name} $text" else text
            }
            "${labels[i]}: ${parts.joinToString(", ")}"
        }
    }

/**
 * 項目 [item] の吹き出しの中身（項目が無ければ `null`）。見出しは項目の名前。棒・線・面は系列ごとに 1 行（名前・値・色。値の無いものは `-`）、
 * 円は 1 行（「値 (割合%)」と切れの色。値が割合と同じ文字なら値だけ）。値の書き方は読み上げと同じ。Swift の `tooltipContent(item:)` と同じ。
 */
public fun JsonUIComponent.Chart.tooltipContent(item: Int): JsonUIChartTooltip? {
    if (item !in labels.indices) return null
    if (variant.isCircular) {
        val text = sliceText(item, slices)
        return JsonUIChartTooltip(labels[item], listOf(JsonUIChartTooltipRow("", text, sliceColor(item))))
    }
    val rows = series.indices.map { j ->
        val text = series[j].values.getOrNull(item)?.let { valueText(it, null) } ?: "-"
        JsonUIChartTooltipRow(series[j].name, text, seriesColor(j))
    }
    return JsonUIChartTooltip(labels[item], rows)
}

private fun JsonUIComponent.Chart.valueText(value: Double, fraction: Int?): String {
    if (!value.isFinite()) return "-"
    val (negative, body) = JsonUINumberFormat.format(value, fraction)
    return (if (negative) "-" else "") + valuePrefix + body + valueSuffix
}

/** グラフの並べ方（仕様 13 節の「グラフ」。共有の表 `schema/samples/chart/layout.json`。Swift の `JsonUIChartLayout` と同じ）。 */
public object JsonUIChartLayout {
    /** 項目の幅のうち、棒（系列が 2 つ以上なら並べた棒の組）が使う割合。 */
    public const val BAR_GROUP_FRACTION: Double = 0.6
    private const val TARGET_INTERVALS = 4.0
    private const val EPSILON = 1e-9

    /**
     * 縦の軸。[values] は描く値（積み上げなら積んだ上端）、[includeZero] なら 0 も入れる（棒・面）。
     * 決め方は Swift の `JsonUIChartLayout.axis(values:includeZero:min:max:)` と同じ（仕様 13 節）。
     */
    public fun axis(values: List<Double>, includeZero: Boolean, min: Double?, max: Double?): JsonUIChartAxis {
        val points = values.filter { it.isFinite() } + if (includeZero) listOf(0.0) else emptyList()
        var lo = min ?: points.minOrNull() ?: 0.0
        var hi = max ?: points.maxOrNull() ?: 1.0
        if (hi <= lo) {
            when {
                min != null && max == null -> hi = lo + (if (lo != 0.0) abs(lo) else 1.0)
                max != null && min == null -> lo = hi - (if (hi != 0.0) abs(hi) else 1.0)
                hi == 0.0 -> hi = 1.0
                lo > 0 -> lo = 0.0
                else -> hi = 0.0
            }
        }
        val fallback = JsonUIChartAxis(0.0, 1.0, listOf(0.0, 0.25, 0.5, 0.75, 1.0), 2)
        val raw = (hi - lo) / TARGET_INTERVALS
        if (!raw.isFinite() || raw <= 0) return fallback
        val (s, e) = niceStep(raw)
        val step = multiple(1.0, s, e)
        val first = if (min != null) ceil(lo / step - EPSILON) else floor(lo / step + EPSILON)
        val last = if (max != null) floor(hi / step + EPSILON) else ceil(hi / step - EPSILON)
        val ticks = ArrayList<Double>()
        var k = first
        while (k <= last && ticks.size < 64) {
            ticks += multiple(k, s, e)
            k += 1
        }
        val lower = min ?: ticks.firstOrNull() ?: lo
        val upper = max ?: ticks.lastOrNull() ?: hi
        // 数が大きすぎる・細かすぎて目盛りを作れない（無限大・同じ値の目盛り・端が逆）なら、0〜1 の軸にする（Swift と同じ）。
        val distinct = ticks.zipWithNext().all { (a, b) -> a < b }
        if (!lower.isFinite() || !upper.isFinite() || lower >= upper || ticks.size < 2 || !distinct || !ticks.all { it.isFinite() }) return fallback
        return JsonUIChartAxis(lower, upper, ticks, minOf(maxOf(0, -e), JsonUINumberFormat.MAX_FRACTION))
    }

    /**
     * 系列ごと・項目ごとの下端と上端。積み上げなら、項目ごとに正の値は 0 から上へ、負の値は 0 から下へ、系列の順に積む。
     * [groups] は系列ごとの組の番号（同じ組の系列どうしで積む。空・足りない系列は組 0）。
     */
    @JvmOverloads
    public fun segments(values: List<List<Double?>>, stacked: Boolean, groups: List<Int> = emptyList()): List<List<JsonUIChartSegment?>> {
        val count = values.maxOfOrNull { it.size } ?: 0
        val positive = HashMap<Int, DoubleArray>()
        val negative = HashMap<Int, DoubleArray>()
        return values.mapIndexed { j, row ->
            val group = groups.getOrNull(j) ?: 0
            val up = positive.getOrPut(group) { DoubleArray(count) }
            val down = negative.getOrPut(group) { DoubleArray(count) }
            row.mapIndexed { i, value ->
                when {
                    value == null || !value.isFinite() -> null
                    !stacked -> JsonUIChartSegment(0.0, value)
                    value >= 0 -> JsonUIChartSegment(up[i], up[i] + value).also { up[i] += value }
                    else -> JsonUIChartSegment(down[i], down[i] + value).also { down[i] += value }
                }
            }
        }
    }

    /**
     * なめらかな線（`curve: smooth`）の、続く点の値 [values] の間ごとの制御点（数は点の数 − 1）。決め方は Swift の
     * `JsonUIChartLayout.smooth(_:)` と同じ（単調な 3 次エルミート曲線、Steffen の方法。曲線は隣り合う 2 点の値の間から出ない）。
     */
    public fun smooth(values: List<Double>): List<JsonUIChartCubic> {
        if (values.size < 2) return emptyList()
        val d = values.zipWithNext { a, b -> b - a }
        val slopes = DoubleArray(values.size)
        slopes[0] = d[0]
        slopes[values.size - 1] = d[d.size - 1]
        for (i in 1 until values.size - 1) {
            val a = d[i - 1]
            val b = d[i]
            if (!(a * b > 0)) continue
            val sign = if (a > 0) 1.0 else -1.0
            slopes[i] = sign * 2 * minOf(abs(a), abs(b), abs(a + b) / 4)
        }
        // 差が数の範囲を超えた（無限大）所は傾きを 0 にする（制御点を有限に保つ。Swift と同じ）。
        for (i in slopes.indices) if (!slopes[i].isFinite()) slopes[i] = 0.0
        return d.indices.map { i -> JsonUIChartCubic(values[i] + slopes[i] / 3, values[i + 1] - slopes[i + 1] / 3) }
    }

    /** 円の割合。値の無い項目・0 以下の項目は大きさ 0。正の値が無ければどれも大きさ 0。 */
    public fun slices(values: List<Double?>): List<JsonUIChartSlice> {
        val sizes = values.map { v -> if (v != null && v.isFinite() && v > 0) v else 0.0 }
        var total = 0.0
        for (size in sizes) total += size
        if (!(total > 0) || !total.isFinite()) return sizes.map { JsonUIChartSlice(0.0, 0.0) }
        var sum = 0.0
        return sizes.map { size -> JsonUIChartSlice(sum / total, (sum + size) / total).also { sum += size } }
    }

    /**
     * 項目 [item] の系列 [series] の棒。項目は等しい幅に分け、棒（の組）は項目の幅の [BAR_GROUP_FRACTION] を真ん中に置く。
     * 積み上げでない 2 つ以上の系列は、組を系列の数で等分して並べる。
     */
    public fun bar(item: Int, series: Int, itemCount: Int, seriesCount: Int, stacked: Boolean): JsonUIChartBar {
        if (itemCount <= 0) return JsonUIChartBar(0.0, 0.0)
        val band = 1.0 / itemCount
        val group = band * BAR_GROUP_FRACTION
        val groupStart = item * band + (band - group) / 2
        if (stacked || seriesCount <= 1) return JsonUIChartBar(groupStart, group)
        val width = group / seriesCount
        return JsonUIChartBar(groupStart + series * width, width)
    }

    /** 項目 [item] の真ん中の、描く幅を 1 とした書き始め側からの位置（線・面の点と、横の軸の名前の位置）。 */
    public fun center(item: Int, itemCount: Int): Double = if (itemCount <= 0) 0.0 else (item + 0.5) / itemCount

    /** 横の軸の名前を何項目おきに出すか（Swift の `labelStride(itemCount:band:labelWidth:)` と同じ）。 */
    public fun labelStride(itemCount: Int, band: Double, labelWidth: Double): Int {
        if (itemCount <= 1 || !band.isFinite() || band <= 0 || !labelWidth.isFinite()) return 1
        var k = 1
        while (k < itemCount && k * band < labelWidth + 4) k++
        return k
    }

    /** 縦の軸の目盛り [index] の文字を出すか（Swift の `tickLabelShown(index:ticks:stride:)` と同じ）。 */
    public fun tickLabelShown(index: Int, ticks: List<Double>, stride: Int): Boolean {
        if (stride <= 1) return true
        val anchor = ticks.indexOfFirst { it == 0.0 }.coerceAtLeast(0)
        return (index - anchor) % stride == 0
    }

    /** 押した所の項目（Swift の `item(at:itemCount:)` と同じ）。[position] は描く所の幅を 1 とした書き始め側からの位置（0〜1。両端を含む）。 */
    public fun item(position: Double, itemCount: Int): Int? {
        if (itemCount <= 0 || !position.isFinite() || position < 0 || position > 1) return null
        return minOf(floor(position * itemCount).toInt(), itemCount - 1)
    }

    /**
     * 円を押した所の項目（Swift の `slice(dx:dy:radius:hole:slices:)` と同じ）。[dx]・[dy] は真ん中からのずれ（右と下が正）、
     * [radius] は外の半径、[hole] は穴の半径（円は 0）。
     */
    public fun slice(dx: Double, dy: Double, radius: Double, hole: Double, slices: List<JsonUIChartSlice>): Int? {
        if (!dx.isFinite() || !dy.isFinite() || !(radius > 0)) return null
        val distance = sqrt(dx * dx + dy * dy)
        if (distance > radius || distance < hole) return null
        // 0 - dy にする（-dy は dy が 0 のとき -0 になり、atan2(0, -0) が真下の π になる。Swift と同じ）。
        var turn = atan2(dx, 0 - dy) / (2 * PI)
        if (turn < 0) turn += 1
        if (turn >= 1) turn = 0.0
        return slices.indexOfFirst { it.end > it.start && it.start <= turn && turn < it.end }.takeIf { it >= 0 }
    }

    /**
     * 出たときの動きの進み（0〜1。Swift の `reveal(elapsed:duration:)` と同じ）。出てからの [elapsed] ミリ秒を長さ [duration] で割って
     * 0〜1 に収め、1 − (1 − t)³ で終わりにかけてゆるめる。数でない・長さが 0 以下なら 1（動かさない）。
     */
    public fun reveal(elapsed: Double, duration: Double): Double {
        if (!elapsed.isFinite() || !duration.isFinite() || duration <= 0) return 1.0
        val t = (elapsed / duration).coerceIn(0.0, 1.0)
        val rest = 1 - t
        return 1 - rest * rest * rest
    }

    /** 吹き出しの書き始め側の端（Swift の `tooltipStart(center:width:available:)` と同じ）。 */
    public fun tooltipStart(center: Double, width: Double, available: Double): Double {
        if (!center.isFinite() || !width.isFinite() || !available.isFinite()) return 0.0
        return maxOf(0.0, minOf(center - width / 2, available - width))
    }

    /** raw 以上の、1・2・5 × 10^e のいちばん小さい値の (1・2・5, e)。 */
    private fun niceStep(raw: Double): Pair<Int, Int> {
        var e = 0
        if (raw >= 1) {
            while (e < 400 && power10(e + 1) <= raw) e++
        } else {
            while (e > -400 && power10(e) > raw) e--
        }
        val m = raw / power10(e)
        val s = when {
            m <= 1 -> 1
            m <= 2 -> 2
            m <= 5 -> 5
            else -> 10
        }
        return if (s == 10) 1 to e + 1 else s to e
    }

    /** k × s × 10^e（10^e の割り算・掛け算は 1 回にする）。 */
    private fun multiple(k: Double, s: Int, e: Int): Double = if (e >= 0) k * s * power10(e) else k * s / power10(-e)

    /** 10^n（掛け算を n 回くり返す。`pow` を使わない）。 */
    private fun power10(n: Int): Double {
        if (n < 0) return 1 / power10(-n)
        var r = 1.0
        repeat(n) { r *= 10 }
        return r
    }
}

/** `chart` の `props`。`items`（オブジェクトの配列）の各項目から、`label` のパスで名前を、`series` の各 `value` のパスで値を読む。 */
internal fun PropReader.chart(): JsonUIComponent.Chart {
    val variant = choice("variant", JsonUIChartVariant.entries) { it.rawValue } ?: JsonUIChartVariant.BAR
    val label = read("label", "a dot-separated path such as \"month\"") { v -> v.stringValue?.let { JsonPath.parse(it) } }
    var items = read("items", "an array of objects") { it.arrayValue } ?: emptyList()
    if (items.size > JsonUIComponent.Chart.MAX_ITEMS) {
        reportAt("items", "only the first ${JsonUIComponent.Chart.MAX_ITEMS} items are shown")
        items = items.take(JsonUIComponent.Chart.MAX_ITEMS)
    }
    // オブジェクトでない項目は報告して飛ばす。
    val objects = ArrayList<Pair<Int, JsonValue>>()
    items.forEachIndexed { i, item ->
        if (item is JsonValue.Object) objects += i to item else reportIssue("$propsLocation.items.$i", "expected an object")
    }
    val labels = objects.map { (i, item) ->
        if (label == null) return@map ""
        when (val value = item.valueAt(label)) {
            null, JsonValue.Null -> ""
            is JsonValue.Array, is JsonValue.Object -> {
                reportIssue("$propsLocation.items.$i.$label", "expected a string, number or bool")
                ""
            }
            else -> JsonUITemplate.embed(value)
        }
    }
    val series = ArrayList<JsonUIChartSeries>()
    val seriesAt = "$propsLocation.series"
    when (val raw = props["series"]) {
        null, JsonValue.Null -> reportAt("series", "chart needs series")
        is JsonValue.Array -> {
            if (raw.items.isEmpty() || raw.items.size > JsonUIComponent.Chart.MAX_SERIES) {
                reportAt("series", "expected 1 to ${JsonUIComponent.Chart.MAX_SERIES} series")
            }
            if (variant.isCircular && raw.items.size > 1) reportAt("series", "a pie or donut chart uses only the first series")
            raw.items.take(JsonUIComponent.Chart.MAX_SERIES).forEachIndexed { j, entry ->
                series += chartSeries(entry, "$seriesAt.$j", objects, variant.isCircular && j == 0)
            }
        }
        else -> reportAt("series", "expected an array of series")
    }
    var min = number("min", "a number") { true }
    var max = number("max", "a number") { true }
    if (min != null && max != null && min >= max) {
        reportAt("max", "max must be greater than min")
        min = null
        max = null
    }
    val alt = text("alt")
    val stacked = bool("stacked") ?: false
    val showLegend = bool("showLegend")
    val showGrid = bool("showGrid") ?: true
    val valuePrefix = text("valuePrefix")
    val valueSuffix = text("valueSuffix")
    return JsonUIComponent.Chart(
        variant = variant, labels = labels, series = series, stacked = stacked, min = min, max = max,
        showLegend = showLegend ?: (variant.isCircular || series.size > 1), showGrid = showGrid,
        valuePrefix = valuePrefix, valueSuffix = valueSuffix, alt = alt.ifEmpty { null },
        gradient = bool("gradient") ?: false,
        curve = choice("curve", JsonUIChartCurve.entries) { it.rawValue } ?: JsonUIChartCurve.LINEAR,
        tooltip = bool("tooltip") ?: false,
        animate = bool("animate") ?: false,
    )
}

/** 系列 1 つ（`{name, value, color, variant}`）。読めない系列も位置（既定の色）を保つために、値の無い系列として残す。 */
private fun PropReader.chartSeries(entry: JsonValue, at: String, items: List<Pair<Int, JsonValue>>, circular: Boolean): JsonUIChartSeries {
    if (entry !is JsonValue.Object) {
        reportIssue(at, "expected {name, value, color, variant}")
        return JsonUIChartSeries("", items.map { null })
    }
    reportUnknownKeysAt(entry.fields, at, setOf("name", "value", "color", "variant"), "unknown series key")
    val reader = nested(entry.fields, at)
    val path = reader.read("value", "a dot-separated path such as \"sales\"") { v -> v.stringValue?.let { JsonPath.parse(it) } }
    if (path == null && (entry.fields["value"] == null || entry.fields["value"] == JsonValue.Null)) {
        reportIssue("$at.value", "a series needs value")
    }
    val values = items.map { (i, item) ->
        if (path == null) return@map null
        val valueAt = "$propsLocation.items.$i.$path"
        when (val value = item.valueAt(path)) {
            null, JsonValue.Null -> null
            is JsonValue.Number -> if (circular && value.value < 0) {
                reportIssue(valueAt, "a pie or donut chart needs values of 0 or more")
                null
            } else {
                value.value
            }
            else -> {
                reportIssue(valueAt, "expected a number")
                null
            }
        }
    }
    val kinds = listOf(JsonUIChartVariant.BAR, JsonUIChartVariant.LINE, JsonUIChartVariant.AREA)
    val variant = reader.choice("variant", kinds) { it.rawValue }
    return JsonUIChartSeries(reader.text("name"), values, reader.color("color"), variant)
}

/** 項目（`items`）の数の上限。 */
public val JsonUIComponent.Chart.Companion.MAX_ITEMS: Int get() = 200

/** 系列（`series`）の数の上限。 */
public val JsonUIComponent.Chart.Companion.MAX_SERIES: Int get() = 8

/** 出たときの動きの長さ（ミリ秒）。 */
public val JsonUIComponent.Chart.Companion.ANIMATION_DURATION: Double get() = 700.0

/** 高さを書かないときの高さ（pt / dp）。 */
public val JsonUIComponent.Chart.Companion.DEFAULT_HEIGHT: Double get() = 200.0

/** 系列（円では項目）の既定の色。9 番目からは頭に戻る。 */
public val JsonUIComponent.Chart.Companion.PALETTE: List<JsonUIColor> get() = CHART_PALETTE

/** 円の切れ [item] の「値 (割合%)」。値の書き方が割合と同じ文字（割合を値に書いたグラフの「46%」など）なら、割合を重ねずに値だけ。Swift と同じ。 */
private fun JsonUIComponent.Chart.sliceText(item: Int, slices: List<JsonUIChartSlice>): String {
    val value = series.firstOrNull()?.values?.getOrNull(item)
    val share = slices.getOrNull(item)?.let { (it.end - it.start) * 100 } ?: 0.0
    val percent = JsonUINumberFormat.format(share, 0).second + "%"
    val text = value?.let { valueText(it, null) } ?: "-"
    return if (text == percent) text else "$text ($percent)"
}
