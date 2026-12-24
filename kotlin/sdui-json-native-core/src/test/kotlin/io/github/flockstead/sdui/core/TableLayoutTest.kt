package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiTableCell
import io.github.flockstead.sdui.core.component.SduiTableCellAppearance
import io.github.flockstead.sdui.core.component.SduiTableColumn
import io.github.flockstead.sdui.core.component.SduiTableLayout
import io.github.flockstead.sdui.core.component.SduiTableRowSource
import io.github.flockstead.sdui.core.component.SduiTableSort
import io.github.flockstead.sdui.core.component.lines
import io.github.flockstead.sdui.core.component.sorted
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 共有の表 `schema/samples/table/columns.json`・`frozen.json`・`words.json`・`cells.json`。Swift 側（`TableLayoutTests`）と同じ表・同じ判定。 */
class TableLayoutTest {
    @Test
    fun columnWidthsMatchTheSharedTable() {
        val table = JsonValue.parse(File(Samples.root, "table/columns.json").readBytes())
        val cases = table["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val natural = c["natural"]?.arrayValue?.map { it.numberValue ?: Double.NaN } ?: fail("$name: natural")
            val fixed = c["fixed"]?.arrayValue?.map { it.numberValue } ?: fail("$name: fixed")
            val expect = c["expect"]?.arrayValue?.mapNotNull { it.numberValue } ?: fail("$name: expect")
            val available = c["available"]?.numberValue
            // words（途中で折り返せない語の幅）のある行は、語の幅を守る方で確かめる。
            val words = c["words"]?.arrayValue?.map { it.numberValue ?: Double.NaN }
            val widths = if (words != null) {
                SduiTableLayout.columnWidths(natural, words, fixed, available)
            } else {
                SduiTableLayout.columnWidths(natural, fixed, available)
            }
            assertEquals(expect.size, widths.size, name)
            expect.zip(widths).forEach { (e, a) -> assertEquals(e, a, 0.001, name) }
            // 語が無ければ、語の幅を守る方も同じ幅になる。
            if (words == null) assertEquals(widths, SduiTableLayout.columnWidths(natural, emptyList(), fixed, available), name)
        }
    }

    @Test
    fun keepsOneLineMatchesTheSharedTable() {
        val table = JsonValue.parse(File(Samples.root, "table/words.json").readBytes())
        val cases = table["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val text = c["text"]?.stringValue ?: fail("text is missing")
            assertEquals(c["expect"], JsonValue.Bool(SduiTableCellAppearance(text).keepsOneLine), text)
        }
    }

    @Test
    fun frozenColumnsMatchTheSharedTable() {
        val table = JsonValue.parse(File(Samples.root, "table/frozen.json").readBytes())
        val cases = table["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val widths = c["widths"]?.arrayValue?.mapNotNull { it.numberValue } ?: fail("$name: widths")
            val frozen = c["frozen"]?.numberValue ?: fail("$name: frozen")
            val expect = c["expect"]?.numberValue?.toInt()
            assertEquals(expect, SduiTableLayout.frozenColumns(widths, c["available"]?.numberValue, frozen.toInt()), name)
        }
        assertEquals(null, SduiTableLayout.frozenColumns(listOf(200.0, 200.0), Double.NaN, 1))
        assertEquals(null, SduiTableLayout.frozenColumns(listOf(200.0, 200.0), Double.POSITIVE_INFINITY, 1))
        assertEquals(null, SduiTableLayout.frozenColumns(emptyList(), 100.0, 1))
    }

    @Test
    fun rowLocalsAreTheWrittenRowAndItsIndex() {
        val row = JsonValue.Object(mapOf("size" to JsonValue.Str("M"), "length" to JsonValue.Number(69.0)))
        val table = SduiComponent.Table(
            columns = listOf(SduiTableColumn("サイズ")),
            rows = listOf(listOf(SduiTableCell("M"))),
            rowSources = listOf(SduiTableRowSource(row, 2)),
        )
        assertEquals(mapOf("item" to row, "index" to JsonValue.Number(2.0)), table.locals(0))
        assertEquals(null, table.locals(1))
        assertEquals(null, table.locals(-1))
    }

    @Test
    fun sortMatchesTheSharedTable() {
        val table = JsonValue.parse(File(Samples.root, "table/sort.json").readBytes())
        val orders = table["order"]?.arrayValue ?: fail("order is missing")
        assertTrue(orders.size >= 10)
        for (c in orders) {
            val name = c["name"]?.stringValue ?: "?"
            val values = c["values"]?.arrayValue ?: fail("$name: values")
            val expect = c["expect"]?.arrayValue?.mapNotNull { it.numberValue?.toInt() } ?: fail("$name: expect")
            assertEquals(expect, SduiTableSort.order(values, (c["descending"] as? JsonValue.Bool)?.value ?: false), name)
        }
        fun sortOf(value: JsonValue?): SduiTableSort? = (value as? JsonValue.Object)?.let { e ->
            SduiTableSort(e["column"]?.numberValue?.toInt() ?: -1, (e["descending"] as? JsonValue.Bool)?.value ?: false)
        }
        for (c in table["read"]?.arrayValue ?: fail("read is missing")) {
            val name = c["name"]?.stringValue ?: "?"
            val columns = c["sortable"]?.arrayValue?.map { SduiTableColumn("", sortable = (it as? JsonValue.Bool)?.value ?: false) }
                ?: fail("$name: sortable")
            val read = SduiTableSort.read(c["value"] ?: JsonValue.Null, columns)
            assertEquals(sortOf(c["expect"]), read.sort, name)
            assertEquals((c["reported"] as? JsonValue.Bool)?.value, read.problem != null, name)
        }
        for (c in table["next"]?.arrayValue ?: fail("next is missing")) {
            val name = c["name"]?.stringValue ?: "?"
            val column = c["column"]?.numberValue?.toInt() ?: fail("$name: column")
            assertEquals(c["expect"], SduiTableSort.next(sortOf(c["current"]), column), name)
        }
    }

    @Test
    fun sortedTableMovesRowsWithTheirSources() {
        val m = JsonValue.Array(listOf(JsonValue.Str("M")))
        val s = JsonValue.Array(listOf(JsonValue.Str("S")))
        val table = SduiComponent.Table(
            columns = listOf(SduiTableColumn("サイズ", sortable = true)),
            rows = listOf(listOf(SduiTableCell("M")), listOf(SduiTableCell("S"))),
            rowSources = listOf(SduiTableRowSource(m, 0, listOf(JsonValue.Str("M"))), SduiTableRowSource(s, 1, listOf(JsonValue.Str("S")))),
        )
        val sorted = table.sorted(SduiTableSort(0, descending = true))
        assertEquals(listOf(listOf(SduiTableCell("S")), listOf(SduiTableCell("M"))), sorted.rows)
        assertEquals(JsonValue.Number(1.0), sorted.locals(0)?.get("index"))
        assertEquals(table, table.sorted(null))
        assertEquals(table, table.sorted(SduiTableSort(3)))
    }

    @Test
    fun frozenWidthSumsTheLeadingColumns() {
        assertEquals(0.0, SduiTableLayout.frozenWidth(listOf(80.0, 40.0, 60.0), 0))
        assertEquals(80.0, SduiTableLayout.frozenWidth(listOf(80.0, 40.0, 60.0), 1))
        assertEquals(120.0, SduiTableLayout.frozenWidth(listOf(80.0, 40.0, 60.0), 2))
        assertEquals(180.0, SduiTableLayout.frozenWidth(listOf(80.0, 40.0, 60.0), 5))
        assertEquals(0.0, SduiTableLayout.frozenWidth(emptyList(), -1))
    }

    @Test
    fun nanAvailableIsUnbounded() {
        assertEquals(listOf(60.0, 40.0), SduiTableLayout.columnWidths(listOf(60.0, 40.0), listOf(null, null), Double.NaN))
        assertEquals(listOf(60.0, 0.0), SduiTableLayout.columnWidths(listOf(60.0, Double.NaN), listOf(null, null), Double.POSITIVE_INFINITY))
        assertEquals(emptyList(), SduiTableLayout.columnWidths(emptyList(), emptyList(), 100.0))
    }

    @Test
    fun cellAppearanceMatchesTheSharedTable() {
        val table = JsonValue.parse(File(Samples.root, "table/cells.json").readBytes())
        val cases = table["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 8)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val props = (c["props"] as? JsonValue.Object)?.fields ?: fail("$name: props")
            val issues = mutableListOf<SduiIssue>()
            val component = SduiComponent.resolve("table", props, "props", null) { issues += it }
            val t = component as? SduiComponent.Table ?: fail("$name: not a table")
            val actual = JsonValue.Array(t.lines().map { line -> JsonValue.Array(line.map(::describe)) })
            assertEquals(c["expect"], actual, name)
            assertEquals(c["issues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }.sorted(), issues.map { it.location }.sorted(), name)
        }
    }

    private fun describe(a: SduiTableCellAppearance): JsonValue {
        fun opt(s: String?): JsonValue = s?.let { JsonValue.Str(it) } ?: JsonValue.Null
        return JsonValue.Object(
            mapOf(
                "text" to JsonValue.Str(a.text),
                "icon" to opt(a.icon),
                "fills" to JsonValue.Array(a.fills.map { JsonValue.Str(it.toString()) }),
                "color" to opt(a.color?.toString()),
                "fontWeight" to (a.fontWeight?.let { JsonValue.Number(it.toDouble()) } ?: JsonValue.Null),
                "textDecoration" to opt(a.textDecoration?.rawValue),
                "alt" to opt(a.alt),
                "header" to JsonValue.Bool(a.header),
            ),
        )
    }
}
