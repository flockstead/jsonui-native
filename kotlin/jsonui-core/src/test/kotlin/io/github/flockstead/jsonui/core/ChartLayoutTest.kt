package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIChartLayout
import io.github.flockstead.jsonui.core.component.JsonUIChartSeries
import io.github.flockstead.jsonui.core.component.JsonUIChartSlice
import io.github.flockstead.jsonui.core.component.JsonUIChartVariant
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.PALETTE
import io.github.flockstead.jsonui.core.component.axis
import io.github.flockstead.jsonui.core.component.bar
import io.github.flockstead.jsonui.core.component.legend
import io.github.flockstead.jsonui.core.component.segments
import io.github.flockstead.jsonui.core.component.seriesColor
import io.github.flockstead.jsonui.core.component.spokenSummary
import io.github.flockstead.jsonui.core.component.tickLabel
import io.github.flockstead.jsonui.core.component.tooltipContent
import java.io.File
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** 共有の表 `schema/samples/chart/layout.json`。Swift 側（`ChartLayoutTests`）と同じ表・同じ判定。 */
class ChartLayoutTest {
    @Test
    fun layoutMatchesTheSharedTable() {
        val table = JsonValue.parse(File(Samples.root, "chart/layout.json").readBytes())
        val cases = table["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 20)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val expect = c["expect"] ?: fail("$name: expect")
            when (c["kind"]?.stringValue) {
                "chart" -> {
                    val values = c["values"]?.arrayValue?.map { row -> row.arrayValue.orEmpty().map { it.numberValue } } ?: fail("$name: values")
                    val chart = JsonUIComponent.Chart(
                        variant = JsonUIChartVariant.entries.firstOrNull { it.rawValue == c["variant"]?.stringValue } ?: JsonUIChartVariant.BAR,
                        labels = values.firstOrNull().orEmpty().map { "" },
                        series = values.mapIndexed { j, v ->
                            val kind = c["seriesVariants"]?.arrayValue?.getOrNull(j)?.stringValue
                            JsonUIChartSeries("", v, variant = JsonUIChartVariant.entries.firstOrNull { it.rawValue == kind })
                        },
                        stacked = c["stacked"]?.boolValue ?: false,
                        min = c["min"]?.numberValue,
                        max = c["max"]?.numberValue,
                        valuePrefix = c["valuePrefix"]?.stringValue.orEmpty(),
                        valueSuffix = c["valueSuffix"]?.stringValue.orEmpty(),
                    )
                    val axis = chart.axis
                    close(axis.lower, expect["lower"]?.numberValue, name)
                    close(axis.upper, expect["upper"]?.numberValue, name)
                    val ticks = expect["ticks"]?.arrayValue?.mapNotNull { it.numberValue } ?: fail("$name: ticks")
                    assertEquals(ticks.size, axis.ticks.size, name)
                    ticks.zip(axis.ticks).forEach { (e, a) -> close(a, e, name) }
                    assertEquals(expect["tickLabels"]?.arrayValue?.mapNotNull { it.stringValue }, axis.ticks.map { chart.tickLabel(it, axis) }, name)
                    val segments = expect["segments"]?.arrayValue ?: fail("$name: segments")
                    assertEquals(segments.size, chart.segments.size, name)
                    chart.segments.zip(segments).forEach { (row, expected) ->
                        val cells = expected.arrayValue.orEmpty()
                        assertEquals(cells.size, row.size, name)
                        row.zip(cells).forEach { (segment, cell) ->
                            val pair = cell.arrayValue
                            if (pair == null) {
                                assertNull(segment, name)
                            } else {
                                close(segment?.base, pair.firstOrNull()?.numberValue, name)
                                close(segment?.value, pair.lastOrNull()?.numberValue, name)
                            }
                        }
                    }
                    // 複合のグラフの棒（棒の系列でなければ null）。
                    expect["bars"]?.arrayValue?.forEachIndexed { j, row ->
                        val cells = row.arrayValue
                        for (i in chart.labels.indices) {
                            val bar = chart.bar(i, j)
                            val pair = cells?.getOrNull(i)?.arrayValue
                            if (pair == null) {
                                assertNull(bar, name)
                            } else {
                                close(bar?.start, pair.first().numberValue, name)
                                close(bar?.width, pair.last().numberValue, name)
                            }
                        }
                    }
                }
                "smooth" -> {
                    val cubics = JsonUIChartLayout.smooth(c["values"]?.arrayValue?.mapNotNull { it.numberValue } ?: fail("$name: values"))
                    val expected = expect.arrayValue ?: fail("$name: expect")
                    assertEquals(expected.size, cubics.size, name)
                    cubics.zip(expected).forEach { (cubic, pair) ->
                        close(cubic.control1, pair.arrayValue?.first()?.numberValue, name)
                        close(cubic.control2, pair.arrayValue?.last()?.numberValue, name)
                    }
                }
                "hit" -> {
                    val item = JsonUIChartLayout.item(c["position"]?.numberValue ?: Double.NaN, c["itemCount"]?.numberValue?.toInt() ?: 0)
                    assertEquals(expect.numberValue, item?.toDouble(), name)
                }
                "slice" -> {
                    val slices = c["slices"]?.arrayValue.orEmpty().map {
                        JsonUIChartSlice(it.arrayValue?.first()?.numberValue ?: 0.0, it.arrayValue?.last()?.numberValue ?: 0.0)
                    }
                    val index = JsonUIChartLayout.slice(
                        c["dx"]?.numberValue ?: 0.0,
                        c["dy"]?.numberValue ?: 0.0,
                        c["radius"]?.numberValue ?: 0.0,
                        c["hole"]?.numberValue ?: 0.0,
                        slices,
                    )
                    assertEquals(expect.numberValue, index?.toDouble(), name)
                }
                "reveal" -> close(
                    JsonUIChartLayout.reveal(c["elapsed"]?.numberValue ?: Double.NaN, c["duration"]?.numberValue ?: Double.NaN),
                    expect.numberValue,
                    name,
                )
                "tooltipStart" -> {
                    val start = JsonUIChartLayout.tooltipStart(
                        c["center"]?.numberValue ?: 0.0,
                        c["width"]?.numberValue ?: 0.0,
                        c["available"]?.numberValue ?: 0.0,
                    )
                    close(start, expect.numberValue, name)
                }
                "tooltip" -> {
                    val series = c["series"]?.arrayValue.orEmpty().map { s ->
                        JsonUIChartSeries(s["name"]?.stringValue.orEmpty(), s["values"]?.arrayValue.orEmpty().map { it.numberValue })
                    }
                    val chart = JsonUIComponent.Chart(
                        variant = JsonUIChartVariant.entries.firstOrNull { it.rawValue == c["variant"]?.stringValue } ?: JsonUIChartVariant.BAR,
                        labels = c["labels"]?.arrayValue.orEmpty().mapNotNull { it.stringValue },
                        series = series,
                        valuePrefix = c["valuePrefix"]?.stringValue.orEmpty(),
                        valueSuffix = c["valueSuffix"]?.stringValue.orEmpty(),
                    )
                    val tooltip = chart.tooltipContent(c["item"]?.numberValue?.toInt() ?: 0)
                    val actual = tooltip?.let { t ->
                        JsonValue.Object(
                            mapOf(
                                "title" to JsonValue.Str(t.title),
                                "rows" to JsonValue.Array(
                                    t.rows.map {
                                        JsonValue.Object(
                                            mapOf(
                                                "name" to JsonValue.Str(it.name),
                                                "text" to JsonValue.Str(it.text),
                                                "color" to JsonValue.Str(it.color.toString()),
                                            ),
                                        )
                                    },
                                ),
                            ),
                        )
                    } ?: JsonValue.Null
                    assertEquals(expect, actual, name)
                }
                "slices" -> {
                    val slices = JsonUIChartLayout.slices(c["values"]?.arrayValue?.map { it.numberValue } ?: fail("$name: values"))
                    val expected = expect.arrayValue ?: fail("$name: expect")
                    assertEquals(expected.size, slices.size, name)
                    slices.zip(expected).forEach { (slice, pair) ->
                        close(slice.start, pair.arrayValue?.first()?.numberValue, name)
                        close(slice.end, pair.arrayValue?.last()?.numberValue, name)
                    }
                }
                "bar" -> {
                    val bar = JsonUIChartLayout.bar(
                        c["item"]?.numberValue?.toInt() ?: 0,
                        c["series"]?.numberValue?.toInt() ?: 0,
                        c["itemCount"]?.numberValue?.toInt() ?: 0,
                        c["seriesCount"]?.numberValue?.toInt() ?: 0,
                        c["stacked"]?.boolValue ?: false,
                    )
                    close(bar.start, expect["start"]?.numberValue, name)
                    close(bar.width, expect["width"]?.numberValue, name)
                }
                "stride" -> {
                    val stride = JsonUIChartLayout.labelStride(
                        c["itemCount"]?.numberValue?.toInt() ?: 0,
                        c["band"]?.numberValue ?: 0.0,
                        c["labelWidth"]?.numberValue ?: 0.0,
                    )
                    assertEquals(expect.numberValue, stride.toDouble(), name)
                }
                "tickShown" -> {
                    val ticks = c["ticks"]?.arrayValue.orEmpty().mapNotNull { it.numberValue }
                    val stride = c["stride"]?.numberValue?.toInt() ?: 1
                    val shown = ticks.indices.map { JsonUIChartLayout.tickLabelShown(it, ticks, stride) }
                    assertEquals(expect.arrayValue.orEmpty().mapNotNull { it.boolValue }, shown, name)
                }
                "summary" -> {
                    val series = c["series"]?.arrayValue.orEmpty().map { s ->
                        JsonUIChartSeries(s["name"]?.stringValue.orEmpty(), s["values"]?.arrayValue.orEmpty().map { it.numberValue })
                    }
                    val chart = JsonUIComponent.Chart(
                        variant = JsonUIChartVariant.entries.firstOrNull { it.rawValue == c["variant"]?.stringValue } ?: JsonUIChartVariant.BAR,
                        labels = c["labels"]?.arrayValue.orEmpty().mapNotNull { it.stringValue },
                        series = series,
                        valuePrefix = c["valuePrefix"]?.stringValue.orEmpty(),
                        valueSuffix = c["valueSuffix"]?.stringValue.orEmpty(),
                        alt = c["alt"]?.stringValue,
                    )
                    assertEquals(expect.stringValue, chart.spokenSummary, name)
                }
                else -> fail("$name: unknown kind")
            }
        }
    }

    @Test
    fun summaryAndLegend() {
        val chart = JsonUIComponent.Chart(
            labels = listOf("1月", "2月"),
            series = listOf(JsonUIChartSeries("売上", listOf(1200.0, null)), JsonUIChartSeries("利益", listOf(-3.5, 4.0))),
            valuePrefix = "¥",
        )
        assertEquals("1月: 売上 ¥1,200, 利益 -¥3.5; 2月: 売上 -, 利益 ¥4", chart.spokenSummary)
        assertTrue(chart.showLegend)
        assertEquals(listOf(JsonUIComponent.Chart.PALETTE[0], JsonUIComponent.Chart.PALETTE[1]), chart.legend.map { it.color })
        val pie = JsonUIComponent.Chart(JsonUIChartVariant.DONUT, listOf("A", "B", "C"), listOf(JsonUIChartSeries("", listOf(1.0, 2.0, null))))
        assertEquals("A: 1 (33%); B: 2 (67%); C: - (0%)", pie.spokenSummary)
        assertEquals(listOf("A", "B", "C"), pie.legend.map { it.name })
        assertEquals("説明", JsonUIComponent.Chart(labels = emptyList(), series = emptyList(), alt = "説明").spokenSummary)
        assertEquals(JsonUIComponent.Chart.PALETTE[1], pie.seriesColor(9))
    }

    private fun close(actual: Double?, expected: Double?, name: String) {
        if (actual == null || expected == null) return assertEquals(expected, actual, name)
        assertTrue(abs(actual - expected) <= 1e-9 * maxOf(1.0, abs(expected)), "$name: $actual != $expected")
    }
}
