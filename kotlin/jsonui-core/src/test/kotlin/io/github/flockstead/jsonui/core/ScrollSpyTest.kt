package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIScrollPosition
import io.github.flockstead.jsonui.core.component.JsonUIScrollSpy
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * `schema/samples/layout/scroll-spy.json` の表（`scrollState` の `section`）と、Lean の模型が期待値を決めた
 * `scroll-spy-model-random.json`。Swift 側（`ScrollSpyTests`）と同じ表・同じ判定。
 */
class ScrollSpyTest {
    private val files = listOf("layout/scroll-spy.json", "layout/scroll-spy-model-random.json")

    @Test
    fun table() = files.forEach { table(it) }

    private fun table(file: String) {
        val cases = Samples.load(File(Samples.root, file))["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 25)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val ids = (c["ids"]?.arrayValue ?: fail("$name: ids")).map { it.stringValue }
            val sticky = (c["sticky"]?.arrayValue ?: fail("$name: sticky")).mapNotNull { it.numberValue?.toInt() }.toSet()
            val frames = (c["frames"]?.objectValue ?: fail("$name: frames")).map { (key, frame) ->
                key.toInt() to JsonUIScrollSpy.Frame(
                    frame["top"]?.numberValue ?: fail("$name: top"),
                    frame["bottom"]?.numberValue ?: fail("$name: bottom"),
                )
            }.toMap()
            val lazy = c["lazy"]?.boolValue ?: fail("$name: lazy")
            val atEnd = c["atEnd"]?.boolValue ?: fail("$name: atEnd")
            val expected = c["expect"] ?: fail("$name: expect")
            // inset（stickyInset）が無い行は、5 つの引数の形で決める（0 と同じになること）。
            val inset = c["inset"]?.numberValue
            val actual = if (inset != null) {
                JsonUIScrollSpy.section(ids, sticky, frames, lazy, atEnd, inset)
            } else {
                JsonUIScrollSpy.section(ids, sticky, frames, lazy, atEnd)
            }
            assertEquals(expected.stringValue, actual, name)
            if (inset == null) assertEquals(actual, JsonUIScrollSpy.section(ids, sticky, frames, lazy, atEnd, 0.0), name)
            if (expected.stringValue == null) assertTrue(expected.isNull, name)
        }
    }

    /** 表の `holds`（`scrollTo` で節へ動かしている間の行き先。[JsonUIScrollSpy.hold]・[JsonUIScrollSpy.resolve]）。 */
    @Test
    fun holds() = files.forEach { holds(it) }

    private fun holds(file: String) {
        val cases = Samples.load(File(Samples.root, file))["holds"]?.arrayValue ?: fail("holds are missing")
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val key = c["key"]?.stringValue ?: fail("$name: key")
            val ids = (c["ids"]?.arrayValue ?: fail("$name: ids")).map { it.stringValue }
            val sticky = (c["sticky"]?.arrayValue ?: fail("$name: sticky")).mapNotNull { it.numberValue?.toInt() }.toSet()
            val from = (c["from"] ?: fail("$name: from")).numberValue
            val now = c["now"]?.numberValue ?: fail("$name: now")
            var held = JsonUIScrollSpy.hold(key, ids, sticky, from, now)
            assertEquals(c["held"]?.boolValue ?: fail("$name: held"), held != null, name)
            (c["steps"]?.arrayValue ?: fail("$name: steps")).forEachIndexed { i, step ->
                val found = (step["found"] ?: fail("$name: found")).stringValue
                held = held?.let {
                    JsonUIScrollSpy.resolve(
                        it,
                        found,
                        step["offset"]?.numberValue ?: fail("$name: offset"),
                        step["atEnd"]?.boolValue ?: fail("$name: atEnd"),
                        step["now"]?.numberValue ?: fail("$name: now"),
                    )
                }
                assertEquals(step["expect"]?.stringValue ?: fail("$name: expect"), held?.key ?: found, "$name #$i")
            }
        }
    }

    /** `value(section)` は `section` を足す（無ければ `null`）。 */
    @Test
    fun valueWithSection() {
        val value = JsonUIScrollPosition.INITIAL.value("a")
        assertTrue(value.strictlyEquals(JsonValue.Object(mapOf("scrolled" to JsonValue.Bool(false), "direction" to JsonValue.Str("none"), "section" to JsonValue.Str("a")))))
        assertTrue(JsonUIScrollPosition.INITIAL.value(null).objectValue?.get("section")?.isNull == true)
    }
}
