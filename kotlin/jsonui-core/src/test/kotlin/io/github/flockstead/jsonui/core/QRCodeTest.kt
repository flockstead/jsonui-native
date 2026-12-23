package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIQRCode
import io.github.flockstead.jsonui.core.component.QRCodeCache
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** 共有の表 `schema/samples/qr/codes.json`。Swift 側（`QRCodeTests`）と同じ表・同じ判定。 */
class QRCodeTest {
    private fun level(raw: String?): JsonUIQRCode.ErrorCorrection =
        JsonUIQRCode.ErrorCorrection.entries.firstOrNull { it.rawValue == raw } ?: fail("unknown errorCorrection $raw")

    private fun rows(code: JsonUIQRCode): List<String> =
        (0 until code.size).map { y -> (0 until code.size).joinToString("") { x -> if (code.isDark(x, y)) "1" else "0" } }

    private fun check(cases: List<JsonValue>, label: String) {
        for (c in cases) {
            val name = "$label: ${c["name"]?.stringValue ?: c["value"]?.stringValue}"
            val value = c["value"]?.stringValue ?: fail("$name: value is missing")
            val code = JsonUIQRCode.encode(value, level(c["errorCorrection"]?.stringValue)) ?: fail("$name: not encoded")
            assertEquals(c["version"]?.numberValue?.toInt(), code.version, "$name: version")
            assertEquals(c["mask"]?.numberValue?.toInt(), code.mask, "$name: mask")
            assertEquals(c["modules"]?.arrayValue?.map { it.stringValue }, rows(code), "$name: modules")
        }
    }

    @Test
    fun matricesMatchTheSharedTable() {
        val table = JsonValue.parse(File(Samples.root, "qr/codes.json").readBytes())
        val cases = table["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 8)
        check(cases, "qr/codes.json")
    }

    @Test
    fun capacityMatchesTheSharedTable() {
        val table = JsonValue.parse(File(Samples.root, "qr/codes.json").readBytes())
        val rows = table["capacity"]?.arrayValue ?: fail("capacity is missing")
        assertTrue(rows.size >= 8)
        for (c in rows) {
            val name = c["name"]?.stringValue ?: "?"
            val bytes = c["bytes"]?.numberValue?.toInt() ?: fail("$name: bytes is missing")
            val ecl = level(c["errorCorrection"]?.stringValue)
            val expected = c["version"]?.numberValue?.toInt()
            assertEquals(expected, JsonUIQRCode.version(bytes, ecl), "$name: version")
            // 実際に符号化しても同じ（入らなければ null）。
            val code = JsonUIQRCode.encode("a".repeat(bytes), ecl)
            if (expected == null) assertNull(code, name) else assertEquals(expected, code?.version, name)
        }
    }

    /** 型番ごとの容量（その数は入り、1 つ多いと次の型番。型番 40 の次は入らない）。表の写し間違いをここで見つける。 */
    @Test
    fun capacityByVersionMatchesTheSharedTable() {
        val table = JsonValue.parse(File(Samples.root, "qr/codes.json").readBytes())
        val byLevel = table["capacityByVersion"]?.objectValue ?: fail("capacityByVersion is missing")
        assertEquals(4, byLevel.size)
        for ((raw, list) in byLevel) {
            val ecl = level(raw)
            val caps = list.arrayValue?.map { it.numberValue?.toInt() ?: fail("$raw: not a number") } ?: fail("$raw: not an array")
            assertEquals(40, caps.size, raw)
            caps.forEachIndexed { i, cap ->
                val version = i + 1
                assertEquals(version, JsonUIQRCode.version(cap, ecl), "$raw v$version: $cap bytes")
                assertEquals(if (version == 40) null else version + 1, JsonUIQRCode.version(cap + 1, ecl), "$raw v$version: ${cap + 1} bytes")
            }
            assertEquals(caps.last(), JsonUIQRCode.maxBytes(ecl), "$raw: maxBytes")
        }
    }

    @Test
    fun layoutMatchesTheSharedTable() {
        val table = JsonValue.parse(File(Samples.root, "qr/codes.json").readBytes())
        val rows = table["layout"]?.arrayValue ?: fail("layout is missing")
        assertTrue(rows.size >= 8)
        for (c in rows) {
            val name = c["name"]?.stringValue ?: "?"
            fun num(key: String) = c[key]?.numberValue ?: fail("$name: $key is missing")
            val actual = JsonUIQRCode.layout(num("width"), num("height"), num("modules").toInt())
            assertEquals(JsonUIQRCode.Layout(num("module"), num("x"), num("y")), actual, name)
        }
    }

    /** 覚える数の境界（cap-1・cap・cap+1）と、使ったものは残ること。 */
    @Test
    fun cacheKeepsTheRecentlyUsedUpToTheLimit() {
        val m = JsonUIQRCode.ErrorCorrection.MEDIUM
        val cache = QRCodeCache(limit = 3)
        assertNull(cache.get("", m))
        assertEquals(0, cache.count)
        cache.get("a", m)
        cache.get("b", m)
        assertEquals(2, cache.count)
        cache.get("c", m)
        assertEquals(3, cache.count)
        // a を使うと、いちばん前に使ったのは b になる。
        assertEquals(cache.get("a", m), JsonUIQRCode.encode("a", m))
        cache.get("d", m)
        assertEquals(3, cache.count)
        assertTrue(cache.contains("a", m) && cache.contains("c", m) && cache.contains("d", m))
        assertTrue(!cache.contains("b", m))
        // 段階が違えば別のもの。
        cache.get("a", JsonUIQRCode.ErrorCorrection.HIGH)
        assertTrue(!cache.contains("c", m))
    }
}
