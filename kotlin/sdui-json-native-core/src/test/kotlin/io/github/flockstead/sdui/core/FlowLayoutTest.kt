package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.component.SduiAlignment
import io.github.flockstead.sdui.core.component.SduiFlowLayout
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
        assertEquals(SduiFlowLayout.TOLERANCE, table["tolerance"]?.numberValue)
        val cases = table["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 19)
        for (c in cases) {
            val name = "$file: ${c["name"]?.stringValue}"
            val sizes =
                (c["sizes"]?.arrayValue ?: fail("$name: sizes")).map { pair ->
                    val n = pair.arrayValue?.mapNotNull { it.numberValue } ?: emptyList()
                    SduiFlowLayout.Size(n.firstOrNull() ?: 0.0, n.lastOrNull() ?: 0.0)
                }
            val alignment = SduiAlignment.entries.firstOrNull { it.rawValue == c["alignment"]?.stringValue } ?: fail("$name: alignment")
            val placement =
                SduiFlowLayout.place(
                    sizes,
                    c["width"]?.numberValue,
                    c["spacing"]?.numberValue ?: 0.0,
                    c["lineSpacing"]?.numberValue ?: 0.0,
                    alignment,
                    SduiAlignment.entries.firstOrNull { it.rawValue == c["lineAlignment"]?.stringValue } ?: SduiAlignment.START,
                    columns(c["columns"]),
                )
            val expect = c["expect"] ?: fail("$name: expect")
            val lines = expect["lines"]?.arrayValue?.map { line -> line.arrayValue?.mapNotNull { it.numberValue?.toInt() } ?: emptyList() }
            assertEquals(lines, placement.lines, name)
            val positions = expect["positions"]?.arrayValue?.map { p -> p.arrayValue?.mapNotNull { it.numberValue } ?: emptyList() } ?: emptyList()
            assertEquals(positions, placement.positions.map { listOf(it.x, it.y) }, name)
            assertEquals(expect["size"]?.arrayValue?.mapNotNull { it.numberValue }, listOf(placement.size.width, placement.size.height), name)
        }
    }

    private fun columns(value: JsonValue?): SduiFlowLayout.Columns? {
        val count = value?.get("count")?.numberValue ?: return null
        return SduiFlowLayout.Columns(count.toInt(), value["width"]?.numberValue ?: return null)
    }

    /** 幅から列の数と幅を決める表（`minColumnWidth`。`row` の折り返しと `grid` で同じ）。 */
    @Test
    fun columnTable() {
        val table = Samples.load(File(Samples.root, "layout/flow.json"))
        assertEquals(SduiFlowLayout.COLUMN_TOLERANCE, table["columnTolerance"]?.numberValue)
        val cases = table["columnCases"]?.arrayValue ?: fail("columnCases are missing")
        assertTrue(cases.size >= 16)
        for (c in cases) {
            val actual =
                SduiFlowLayout.columns(
                    c["width"]?.numberValue,
                    c["spacing"]?.numberValue ?: 0.0,
                    c["minColumnWidth"]?.numberValue ?: 0.0,
                    c["limit"]?.numberValue?.toInt(),
                )
            assertEquals(columns(c["expect"]), actual, c["name"]?.stringValue)
        }
        assertEquals(null, SduiFlowLayout.columns(Double.POSITIVE_INFINITY, 0.0, 160.0))
        assertEquals(null, SduiFlowLayout.columns(320.0, 0.0, Double.NaN))
        assertEquals(10_000, SduiFlowLayout.columns(1e9, Double.NaN, 1.0)?.count)
        // 手で作った 0 個の列でも止まらない。
        val size = SduiFlowLayout.Size(10.0, 10.0)
        val zero = SduiFlowLayout.Columns(0, Double.NaN)
        assertEquals(
            listOf(listOf(0), listOf(1)),
            SduiFlowLayout.place(listOf(size, size), 100.0, 0.0, 0.0, SduiAlignment.START, SduiAlignment.START, zero).lines,
        )
    }

    /** 表に書けない値（無限・NaN）でも落ちず、0 として扱う。無限の幅は決まらない幅（1 行）。 */
    @Test
    fun valuesTheTableCannotHold() {
        val sizes = listOf(SduiFlowLayout.Size(Double.NaN, Double.POSITIVE_INFINITY), SduiFlowLayout.Size(100.0, 20.0))
        val placement = SduiFlowLayout.place(sizes, Double.POSITIVE_INFINITY, Double.NaN, Double.POSITIVE_INFINITY, SduiAlignment.CENTER)
        assertEquals(listOf(listOf(0, 1)), placement.lines)
        assertEquals(listOf(SduiFlowLayout.Point(0.0, 10.0), SduiFlowLayout.Point(0.0, 0.0)), placement.positions)
        assertEquals(SduiFlowLayout.Size(100.0, 20.0), placement.size)
        assertEquals(
            SduiFlowLayout.Size(10.0, 10.0),
            SduiFlowLayout.place(listOf(SduiFlowLayout.Size(10.0, 10.0)), Double.NaN, 0.0, 0.0, SduiAlignment.START).size,
        )
    }
}
