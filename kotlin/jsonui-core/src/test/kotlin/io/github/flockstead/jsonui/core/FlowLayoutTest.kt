package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIAlignment
import io.github.flockstead.jsonui.core.component.JsonUIFlowLayout
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * `schema/samples/layout/flow.json` の表（`row` の `wrap` の置き方）と、Lean の模型（`formal/layout`）が決めた
 * `flow-model-random.json`。Swift 側（`FlowLayoutTests`）と同じ表・同じ判定。
 */
class FlowLayoutTest {
    @Test
    fun table() {
        for (file in listOf("flow.json", "flow-model-random.json")) check(Samples.load(File(Samples.root, "layout/$file")), file)
    }

    private fun check(
        table: JsonValue,
        file: String,
    ) {
        assertEquals(JsonUIFlowLayout.TOLERANCE, table["tolerance"]?.numberValue)
        val cases = table["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 19)
        for (c in cases) {
            val name = "$file: ${c["name"]?.stringValue}"
            val sizes =
                (c["sizes"]?.arrayValue ?: fail("$name: sizes")).map { pair ->
                    val n = pair.arrayValue?.mapNotNull { it.numberValue } ?: emptyList()
                    JsonUIFlowLayout.Size(n.firstOrNull() ?: 0.0, n.lastOrNull() ?: 0.0)
                }
            val alignment = JsonUIAlignment.entries.firstOrNull { it.rawValue == c["alignment"]?.stringValue } ?: fail("$name: alignment")
            val placement =
                JsonUIFlowLayout.place(
                    sizes,
                    c["width"]?.numberValue,
                    c["spacing"]?.numberValue ?: 0.0,
                    c["lineSpacing"]?.numberValue ?: 0.0,
                    alignment,
                )
            val expect = c["expect"] ?: fail("$name: expect")
            val lines = expect["lines"]?.arrayValue?.map { line -> line.arrayValue?.mapNotNull { it.numberValue?.toInt() } ?: emptyList() }
            assertEquals(lines, placement.lines, name)
            val positions = expect["positions"]?.arrayValue?.map { p -> p.arrayValue?.mapNotNull { it.numberValue } ?: emptyList() } ?: emptyList()
            assertEquals(positions, placement.positions.map { listOf(it.x, it.y) }, name)
            assertEquals(expect["size"]?.arrayValue?.mapNotNull { it.numberValue }, listOf(placement.size.width, placement.size.height), name)
        }
    }

    /** 表に書けない値（無限・NaN）でも落ちず、0 として扱う。無限の幅は決まらない幅（1 行）。 */
    @Test
    fun valuesTheTableCannotHold() {
        val sizes = listOf(JsonUIFlowLayout.Size(Double.NaN, Double.POSITIVE_INFINITY), JsonUIFlowLayout.Size(100.0, 20.0))
        val placement = JsonUIFlowLayout.place(sizes, Double.POSITIVE_INFINITY, Double.NaN, Double.POSITIVE_INFINITY, JsonUIAlignment.CENTER)
        assertEquals(listOf(listOf(0, 1)), placement.lines)
        assertEquals(listOf(JsonUIFlowLayout.Point(0.0, 10.0), JsonUIFlowLayout.Point(0.0, 0.0)), placement.positions)
        assertEquals(JsonUIFlowLayout.Size(100.0, 20.0), placement.size)
        assertEquals(
            JsonUIFlowLayout.Size(10.0, 10.0),
            JsonUIFlowLayout.place(listOf(JsonUIFlowLayout.Size(10.0, 10.0)), Double.NaN, 0.0, 0.0, JsonUIAlignment.START).size,
        )
    }
}
