package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.document.JsonUIAppDocument
import io.github.flockstead.jsonui.core.document.JsonUIDeepLinks
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/app/links.json`。Swift 側（`DeepLinksTests`）と同じ表・同じ判定。 */
class DeepLinksTest {
    @Test
    fun linksTable() {
        // links-model-random.json は Lean の模型（formal/links）が決めた表。
        val cases =
            listOf("app/links.json", "app/links-model-random.json").flatMap {
                Samples.load(File(Samples.root, it))["cases"]?.arrayValue ?: fail("$it: cases")
            }
        assertTrue(cases.size > 8)
        var rows = 0
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val links = JsonUIDeepLinks.parse(c["links"])
            val expectedIssues = c["issues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }
            assertEquals(expectedIssues, links.issues.map { it.key }, name)
            for (m in c["matches"]?.arrayValue.orEmpty()) {
                val url = m["url"]?.stringValue ?: fail("$name: url")
                val allowed = m["canOpen"]?.arrayValue?.mapNotNull { it.stringValue }
                val target = links.match(url) { route -> allowed?.contains(route) ?: true }
                val actual = target?.let {
                    JsonValue.Object(
                        mapOf("route" to JsonValue.Str(it.route), "params" to it.params, "presentation" to JsonValue.Str(it.presentation.rawValue)),
                    )
                } ?: JsonValue.Null
                assertEquals((m["expect"] ?: JsonValue.Null).canonicalJson, actual.canonicalJson, "$name: $url")
                rows += 1
            }
        }
        assertTrue(rows > 40)
    }

    /** JSON のテキストからも読める（JSON として不正なら投げる）。 */
    @Test
    fun parseText() {
        val links = JsonUIDeepLinks.parse("""[{"pattern": "/a/{x}", "route": "a", "params": {"x": "{x}"}}]""")
        assertEquals(JsonUIDeepLinks.Target("a", JsonValue.Object(mapOf("x" to JsonValue.Str("1")))), links.match("myapp://a/1"))
        assertFailsWith<JsonValueParseException> { JsonUIDeepLinks.parse("[{") }
    }

    /** 対のないサロゲートは U+FFFD とみなす（`?` に化けてクエリの区切りにならない。Swift の String と同じ）。表には書けないので、ここで固定する。 */
    @Test
    fun loneSurrogateIsReplacementCharacter() {
        val links = JsonUIDeepLinks.parse("""[{"pattern": "/items/{id}", "route": "item", "params": "{id}"}]""")
        assertEquals(JsonValue.Str("42\uFFFD"), links.match("https://example.com/items/42\uD800")?.params)
        assertEquals(JsonValue.Str("\uFFFD42"), links.match("/items/\uDC0042")?.params)
        assertEquals(JsonValue.Str("😀"), links.match("/items/\uD83D\uDE00")?.params)
    }

    /** アプリの骨格の links から当てられる。 */
    @Test
    fun appDocumentLinks() {
        val app = JsonUIAppDocument.parse(
            """{"tabs": [{"id": "home", "label": "ホーム", "route": "home"}], "links": [{"pattern": "/news", "route": "news"}]}""",
        )
        assertEquals("news", app.links.match("https://example.com/news")?.route)
        assertNull(app.links.match("https://example.com/other"))
    }
}
