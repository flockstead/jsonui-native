package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiHtmlTableLayout
import io.github.flockstead.sdui.core.component.SduiMarkdownBlock
import io.github.flockstead.sdui.core.component.SduiTextSpan
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `html` の表。並べ方は共有の表 `schema/samples/table/html-layout.json`（読み方は `html.json`）。Swift の `HtmlTableTests` と同じ。 */
class HtmlTableTest {
    private val samples = JsonValue.parse(File(Samples.root, "table/html-layout.json").readBytes())

    private fun table(value: JsonValue?): SduiMarkdownBlock.Table {
        fun JsonValue?.int(key: String) = this?.get(key)?.numberValue?.toInt() ?: fail(key)
        val cells = value?.get("cells")?.arrayValue ?: fail("cells")
        return SduiMarkdownBlock.Table(
            value.int("columnCount"),
            value.int("rowCount"),
            cells.map {
                val text = it["text"]?.stringValue ?: fail("text")
                SduiMarkdownBlock.Table.Cell(it.int("row"), it.int("column"), it.int("rowSpan"), it.int("columnSpan"), spans = listOf(SduiTextSpan(text)))
            },
        )
    }

    private fun numbers(value: JsonValue?): List<Double> = value?.arrayValue?.map { it.numberValue ?: Double.NaN } ?: fail("numbers")

    private fun check(expect: List<Double>, actual: List<Double>, name: String) {
        assertEquals(expect.size, actual.size, name)
        expect.zip(actual).forEach { (e, a) -> assertEquals(e, a, 0.001, "$name: $actual") }
    }

    @Test
    fun columnWidthsMatchTheSharedTable() {
        val cases = samples["widths"]?.arrayValue ?: fail("widths")
        assertTrue(cases.size >= 15)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val table = table(c["table"])
            val cells = numbers(c["widths"])
            val available = c["available"]?.numberValue
            val widths = SduiHtmlTableLayout.columnWidths(table, cells, available)
            check(numbers(c["expect"]), widths, name)
            if (available == null) continue
            assertEquals(c["scrolls"], JsonValue.Bool(widths.sum() > available + 0.001), name)
            assertEquals(c["scrolls"], JsonValue.Bool(SduiHtmlTableLayout.readableWidth(table, cells) > available + 0.001), name)
        }
    }

    @Test
    fun rowHeightsMatchTheSharedTable() {
        val cases = samples["heights"]?.arrayValue ?: fail("heights")
        assertTrue(cases.size >= 4)
        for (c in cases) {
            check(numbers(c["expect"]), SduiHtmlTableLayout.rowHeights(table(c["table"]), numbers(c["heights"])), c["name"]?.stringValue ?: "?")
        }
    }

    /** 500 行までは表、501 行からはマスの中身を縦に並べる。 */
    @Test
    fun rowsOverTheCapSpreadTheTable() {
        fun blocks(rows: Int): List<SduiMarkdownBlock> {
            val props = mapOf("text" to JsonValue.Str("<table>" + "<tr><td>あ<td>い".repeat(rows) + "</table>"))
            return (SduiComponent.resolve("html", props, "props", null, null) as SduiComponent.Markdown).blocks
        }
        for (rows in listOf(499, 500)) assertEquals(rows, (blocks(rows).single() as SduiMarkdownBlock.Table).rowCount)
        assertEquals(501 * 2, blocks(501).size)
    }
}
