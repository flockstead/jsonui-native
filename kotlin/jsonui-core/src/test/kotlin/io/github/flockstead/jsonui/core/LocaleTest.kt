package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.expression.JsonUILocale
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/locale/tags.json`。Swift 側（`LocaleTests`）と同じ表・同じ判定。 */
class LocaleTest {
    @Test
    fun tagsTable() {
        val table = Samples.load(File(Samples.root, "locale/tags.json"))
        val rows = table["tags"]?.arrayValue ?: fail("tags")
        assertTrue(rows.size > 30)
        for (row in rows) {
            val input = row["input"]?.stringValue ?: fail("input")
            val locale = JsonUILocale.parse(input)
            assertEquals(row["tag"]?.stringValue, locale?.tag, input)
            assertEquals(row["language"]?.stringValue, locale?.language, input)
        }
        val queries = table["query"]?.arrayValue ?: fail("query")
        assertTrue(queries.size > 8)
        for (row in queries) {
            val url = row["url"]?.stringValue ?: fail("url")
            val locale = JsonUILocale.parse(row["tag"]?.stringValue ?: fail("tag")) ?: fail("tag")
            assertEquals(row["expect"]?.stringValue, locale.appendingQuery(url), url)
        }
    }

    /** 端末の言語は、いつも読める言語タグになる（読めなければ `en`）。 */
    @Test
    fun deviceIsAlwaysATag() {
        val device = JsonUILocale.device()
        assertEquals(device, JsonUILocale.parse(device.tag))
        assertEquals("en", JsonUILocale.FALLBACK.tag)
    }

    /** NFD の結合文字・異体字セレクタ付きの絵文字は ASCII でないので読めない。 */
    @Test
    fun nonAscii() {
        assertNull(JsonUILocale.parse("ja-\u304B\u3099"))
        assertNull(JsonUILocale.parse("ja-\u2764\uFE0F"))
    }
}
