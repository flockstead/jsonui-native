package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiListEntryCache
import io.github.flockstead.sdui.core.component.SduiListSection
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/lists/sections.json` の表（縦の `list` の項目を `section` で区切る）。Swift 側（`ListSectionTests`）と同じ表・同じ判定。 */
class ListSectionTest {
    @Test
    fun sectionsTable() {
        val cases = Samples.load(File(Samples.root, "lists/sections.json"))["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val props = c["props"]?.objectValue ?: fail("$name: props is missing")
            val issues = mutableListOf<SduiIssue>()
            val list = SduiComponent.resolve("list", props, "props") { issues += it } as? SduiComponent.List
                ?: fail("$name: not a list")
            val actual = JsonValue.Array(
                list.sections.map { section ->
                    JsonValue.Object(
                        mapOf(
                            "header" to (section.header?.let { JsonValue.Number(it.toDouble()) } ?: JsonValue.Null),
                            "rows" to JsonValue.Array(section.rows.map { JsonValue.Number(it.toDouble()) }),
                        ),
                    )
                },
            )
            val expected = c["expect"] ?: fail("$name: expect is missing")
            assertTrue(actual.strictlyEquals(expected), "$name: $actual, expected $expected")
            assertEquals(c["issues"]?.arrayValue?.mapNotNull { it.stringValue }, issues.map { it.key }, name)
        }
    }

    /** 項目を使い回す表は、`section` が変わったら作り直す（`items`・`key` が同じでも、前の区切りの値を使わない）。 */
    @Test
    fun cacheRebuildsWhenSectionChanges() {
        val cache = SduiListEntryCache()
        val slot = cache.slot("list")
        val items = JsonValue.Array(
            listOf(
                JsonValue.Object(mapOf("a" to JsonValue.Str("あ"), "b" to JsonValue.Str("い"))),
                JsonValue.Object(mapOf("a" to JsonValue.Str("あ"), "b" to JsonValue.Str("う"))),
            ),
        )

        fun sections(path: String): List<SduiListSection> {
            val props = mapOf("items" to items, "section" to JsonValue.Str(path))
            return (SduiComponent.resolve("list", props, "props", null, slot, null) as SduiComponent.List).sections
        }
        assertEquals(listOf(listOf(0, 1)), sections("a").map { it.rows })
        assertEquals(listOf(listOf(0), listOf(1)), sections("b").map { it.rows })
        assertEquals(listOf(listOf(0, 1)), sections("a").map { it.rows })
    }
}
