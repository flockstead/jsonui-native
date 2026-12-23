package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIAxis
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.followsCrossAxis
import io.github.flockstead.jsonui.core.component.hugsCrossAxis
import io.github.flockstead.jsonui.core.component.stretches
import io.github.flockstead.jsonui.core.style.JsonUIStyle
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * `schema/samples/layout/sizing.json` の表（`column` / `row` の中の大きさの判定。Lean の模型 `formal/layout` が全部の組み合わせで
 * 期待値を決めた）。Swift 側（`MainAxisSizingTests`）と同じ表・同じ判定。
 */
class MainAxisSizingTest {
    @Test
    fun table() {
        val cases = Samples.load(File(Samples.root, "layout/sizing.json"))["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 2000)
        cases.forEachIndexed { i, c ->
            val type = c["type"]?.stringValue ?: fail("case $i: type")
            val props = (c["props"] as? JsonValue.Object)?.fields.orEmpty()
            val axis = JsonUIAxis.entries.firstOrNull { it.rawValue == c["axis"]?.stringValue } ?: fail("case $i: axis")
            val unbounded = c["mainUnbounded"] == JsonValue.Bool(true)
            val emptyFills = c["emptyFills"] == JsonValue.Bool(true)
            val name = "case $i: $type $props $axis unbounded=$unbounded emptyFills=$emptyFills"
            val component = JsonUIComponent.resolve(type, props, "props") { }
            val style = JsonUIStyle.resolve(props, "props", null, null)
            val expect = c["expect"] ?: fail("$name: expect")
            assertEquals(expect["stretches"] == JsonValue.Bool(true), component.stretches(style, axis, unbounded) { emptyFills }, "$name: stretches")
            assertEquals(expect["hugsCrossAxis"] == JsonValue.Bool(true), component.hugsCrossAxis(style, axis), "$name: hugsCrossAxis")
            assertEquals(expect["followsCrossAxis"] == JsonValue.Bool(true), component.followsCrossAxis(style, axis), "$name: followsCrossAxis")
        }
    }
}
