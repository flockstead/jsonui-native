package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.style.SduiAppear
import io.github.flockstead.sdui.core.style.SduiEdge
import io.github.flockstead.sdui.core.style.SduiTransition
import io.github.flockstead.sdui.core.style.SduiTransitionKind
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 共有の表 `schema/samples/appear/visibility.json`（`appear` の見えたかの判定と動き始めの見た目）。Swift の `AppearTests` と同じ。 */
class AppearTest {
    private val table: JsonValue by lazy { Samples.load(Samples.files("appear").first { it.name == "visibility.json" }) }

    @Test
    fun reachedTable() {
        val cases = table["reached"]?.arrayValue ?: fail("reached")
        assertTrue(cases.isNotEmpty(), "reached")
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val expect = c["expect"]?.boolValue ?: fail("$name: expect")
            assertEquals(expect, SduiAppear.reached(rect(c["frame"], name), rect(c["window"], name)), name)
        }
    }

    @Test
    fun startTable() {
        val cases = table["starts"]?.arrayValue ?: fail("starts")
        assertTrue(cases.isNotEmpty(), "starts")
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val kind = SduiTransitionKind.entries.firstOrNull { it.rawValue == c["type"]?.stringValue } ?: fail("$name: type")
            val edge = SduiEdge.entries.firstOrNull { it.rawValue == c["edge"]?.stringValue } ?: fail("$name: edge")
            val pose = SduiAppear.start(SduiTransition(kind, edge))
            val expect = c["expect"] ?: fail("$name: expect")
            assertEquals(number(expect["opacity"]), pose.opacity, 1e-9, "$name opacity")
            assertEquals(number(expect["offsetX"]), pose.offsetX, 1e-9, "$name offsetX")
            assertEquals(number(expect["offsetY"]), pose.offsetY, 1e-9, "$name offsetY")
            assertEquals(number(expect["scale"]), pose.scale, 1e-9, "$name scale")
        }
    }

    @Test
    fun viewportTable() {
        val cases = table["viewports"]?.arrayValue ?: fail("viewports")
        assertTrue(cases.isNotEmpty(), "viewports")
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val visible = c["visible"]?.takeUnless { it == JsonValue.Null }?.let { rect(it, name) }
            val got = SduiAppear.viewport(rect(c["frame"], name), visible, rect(c["window"], name))
            val expect = rect(c["expect"], name)
            assertEquals(expect.x, got.x, 1e-9, "$name x")
            assertEquals(expect.y, got.y, 1e-9, "$name y")
            assertEquals(expect.width, got.width, 1e-9, "$name width")
            assertEquals(expect.height, got.height, 1e-9, "$name height")
        }
    }

    private fun rect(
        value: JsonValue?,
        label: String,
    ): SduiAppear.Rect {
        val n = value?.arrayValue ?: fail("$label: rect")
        assertEquals(4, n.size, label)
        return SduiAppear.Rect(number(n[0]), number(n[1]), number(n[2]), number(n[3]))
    }

    // 数か、"Infinity" / "-Infinity" / "NaN" と書いた数。書き忘れは失敗にする。
    private fun number(value: JsonValue?): Double = when (value) {
        is JsonValue.Number -> value.value
        JsonValue.Str("Infinity") -> Double.POSITIVE_INFINITY
        JsonValue.Str("-Infinity") -> Double.NEGATIVE_INFINITY
        JsonValue.Str("NaN") -> Double.NaN
        else -> fail("not a number: $value")
    }
}
