package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.style.JsonUIAccessibility
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/accessibility/` の表。Swift 側（`AccessibilityTests`）と同じ表・同じ判定。 */
class AccessibilityTest {
    @Test
    fun accessibilityTables() {
        val files = Samples.files("accessibility").filter { it.name != "applied.json" }
        assertTrue(files.isNotEmpty(), "accessibility tables are missing")
        var total = 0
        for (file in files) {
            val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("${file.name}: cases are missing")
            for (c in cases) {
                total += 1
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val props = c["props"]?.objectValue ?: fail("$name: props is missing")
                val issues = mutableListOf<JsonUIIssue>()
                val actual = describe(JsonUIAccessibility.resolve(props, "props") { issues += it })
                val expected = c["expect"] ?: JsonValue.Object(emptyMap())
                assertTrue(actual.strictlyEquals(expected), "$name: $actual, expected $expected")
                assertEquals((c["issues"]?.arrayValue ?: emptyList()).mapNotNull { it.stringValue }.sorted(), issues.map { it.key }.sorted(), name)
            }
        }
        assertTrue(total > 5)
    }

    /** `schema/samples/accessibility/applied.json`: type のノードに実際に掛けるもの。 */
    @Test
    fun appliedTable() {
        val file = Samples.files("accessibility").firstOrNull { it.name == "applied.json" } ?: fail("applied.json is missing")
        val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size > 5)
        for (c in cases) {
            val name = "applied.json: ${c["name"]?.stringValue}"
            val props = c["props"]?.objectValue ?: fail("$name: props is missing")
            val type = c["type"]?.stringValue ?: fail("$name: type is missing")
            val issues = mutableListOf<JsonUIIssue>()
            val actual = describe(JsonUIAccessibility.resolve(props, "props") { issues += it }.applied(type))
            assertEquals(emptyList(), issues.map { it.key }, name)
            assertTrue(actual.strictlyEquals(c["expect"] ?: JsonValue.Object(emptyMap())), "$name: $actual")
        }
    }

    /** 報告先が無くても読める（読めない値は指定なし）。 */
    @Test
    fun resolvesWithoutAReporter() {
        val a = JsonUIAccessibility.resolve(mapOf("accessibilityLabel" to JsonValue.Str(""), "accessibilityHeading" to JsonValue.Bool(true)), "props", null)
        assertEquals(JsonUIAccessibility(heading = true), a)
        assertFalse(a.isEmpty)
        assertTrue(JsonUIAccessibility().isEmpty)
        assertFalse(JsonUIAccessibility(selected = true).isEmpty)
        assertFalse(JsonUIAccessibility(selected = false).isEmpty)
    }

    private fun describe(a: JsonUIAccessibility): JsonValue {
        val out = linkedMapOf<String, JsonValue>()
        a.label?.let { out["label"] = JsonValue.Str(it) }
        a.hint?.let { out["hint"] = JsonValue.Str(it) }
        a.hidden?.let { out["hidden"] = JsonValue.Bool(it) }
        a.heading?.let { out["heading"] = JsonValue.Bool(it) }
        a.selected?.let { out["selected"] = JsonValue.Bool(it) }
        return JsonValue.Object(out)
    }
}
