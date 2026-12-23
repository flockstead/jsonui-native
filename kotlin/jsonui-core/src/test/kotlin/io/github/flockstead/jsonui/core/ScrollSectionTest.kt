package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIScrollSection
import io.github.flockstead.jsonui.core.component.JsonUIScrollSpy
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/layout/sticky.json` の表（縦の `scroll` の子を `sticky` で区切る）。Swift 側（`ScrollSectionTests`）と同じ表・同じ判定。 */
class ScrollSectionTest {
    @Test
    fun stickyTable() {
        val cases = Samples.load(File(Samples.root, "layout/sticky.json"))["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val document = JsonUIDocument.parse(c["document"] ?: fail("$name: document is missing"))
            assertEquals(emptyList(), document.issues.map { it.key }, name)
            val issues = mutableListOf<JsonUIIssue>()
            val scope = JsonUIScope(mapOf("state" to document.state))
            val sections = JsonUIScrollSection.sections(document.body.children, scope) { issues += it }
            val actual = JsonValue.Array(
                sections.map { section ->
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
            assertEquals(emptyList(), issues.map { it.key }, name)
        }
    }

    /** 表の `shifts`（[JsonUIScrollSection.stickyShift]。`stickyInset` の所に貼り付ける）。 */
    @Test
    fun stickyShifts() {
        val cases = Samples.load(File(Samples.root, "layout/sticky.json"))["shifts"]?.arrayValue ?: fail("shifts are missing")
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val actual = JsonUIScrollSection.stickyShift(
                placed = c["placed"]?.numberValue ?: fail("$name: placed"),
                natural = c["natural"]?.numberValue,
                size = c["size"]?.numberValue ?: fail("$name: size"),
                next = c["next"]?.numberValue,
                inset = c["inset"]?.numberValue ?: fail("$name: inset"),
            )
            assertEquals(c["expect"]?.numberValue ?: fail("$name: expect"), actual, name)
        }
    }

    /** 表の `layouts`（[JsonUIScrollSection.stickyShifts]。測った枠から見出しごとにずらす長さを決める）。 */
    @Test
    fun stickyLayouts() {
        val cases = Samples.load(File(Samples.root, "layout/sticky.json"))["layouts"]?.arrayValue ?: fail("layouts are missing")
        assertTrue(cases.size >= 8)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val headers = (c["headers"]?.arrayValue ?: fail("$name: headers")).mapNotNull { it.numberValue?.toInt() }
            val frames = (c["frames"]?.objectValue ?: fail("$name: frames")).map { (key, frame) ->
                key.toInt() to JsonUIScrollSpy.Frame(
                    frame["top"]?.numberValue ?: fail("$name: top"),
                    frame["bottom"]?.numberValue ?: fail("$name: bottom"),
                )
            }.toMap()
            val expected = (c["expect"]?.objectValue ?: fail("$name: expect")).map { (key, value) ->
                key.toInt() to (value.numberValue ?: fail("$name: expect $key"))
            }.toMap()
            val inset = c["inset"]?.numberValue ?: fail("$name: inset")
            assertEquals(expected, JsonUIScrollSection.stickyShifts(headers, frames, inset), name)
        }
    }
}
