package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIBarcode
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** 共有の表 `schema/samples/barcode/code128.json`。Swift 側（`BarcodeTests`）と同じ表・同じ判定。 */
class BarcodeTest {
    private val table = JsonValue.parse(File(Samples.root, "barcode/code128.json").readBytes())

    @Test
    fun linesMatchTheSharedTable() {
        val cases = table["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val value = c["value"]?.stringValue ?: fail("$name: value is missing")
            val code = JsonUIBarcode.encode(value, JsonUIBarcode.Format.CODE128) ?: fail("$name: not encoded")
            assertEquals(c["symbols"]?.arrayValue?.map { it.numberValue?.toInt() }, code.symbols, "$name: symbols")
            assertEquals(c["modules"]?.stringValue, (0 until code.size).joinToString("") { if (code.isDark(it)) "1" else "0" }, "$name: modules")
            assertTrue(!code.isDark(-1) && !code.isDark(code.size), "$name: outside is white")
        }
    }

    @Test
    fun rejectedValuesAreNotEncoded() {
        val rows = table["rejected"]?.arrayValue ?: fail("rejected is missing")
        assertTrue(rows.size >= 5)
        for (c in rows) {
            val value = c["value"]?.stringValue ?: fail("value is missing")
            assertNull(JsonUIBarcode.encode(value, JsonUIBarcode.Format.CODE128), c["name"]?.stringValue)
        }
    }

    @Test
    fun layoutMatchesTheSharedTable() {
        val rows = table["layout"]?.arrayValue ?: fail("layout is missing")
        assertTrue(rows.size >= 6)
        for (c in rows) {
            val name = c["name"]?.stringValue ?: "?"
            fun num(key: String) = c[key]?.numberValue ?: fail("$name: $key is missing")
            assertEquals(JsonUIBarcode.Layout(num("module"), num("x")), JsonUIBarcode.layout(num("width"), num("modules").toInt()), name)
        }
    }
}
