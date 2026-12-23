package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIScrollPosition
import io.github.flockstead.jsonui.core.component.JsonUIScrollStateBinding
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/layout/scroll-state.json` の表（`scroll` の `scrollState` で書くスクロールの様子）。Swift 側（`ScrollPositionTests`）と同じ表・同じ判定。 */
class ScrollPositionTest {
    private val table = Samples.load(File(Samples.root, "layout/scroll-state.json"))

    @Test
    fun stepsTable() {
        val cases = table["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 15)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val threshold = c["threshold"]?.numberValue ?: fail("$name: threshold is missing")
            val offsets = c["offsets"]?.arrayValue ?: fail("$name: offsets are missing")
            val expected = c["expect"]?.arrayValue ?: fail("$name: expect is missing")
            assertEquals(offsets.size, expected.size, name)
            var position = JsonUIScrollPosition.INITIAL
            assertTrue(position.value.strictlyEquals(JsonValue.Object(mapOf("scrolled" to JsonValue.Bool(false), "direction" to JsonValue.Str("none")))), name)
            offsets.forEachIndexed { i, offset ->
                position = position.next(offset.numberValue ?: fail("$name: offset is not a number"), threshold)
                assertTrue(position.value.strictlyEquals(expected[i]), "$name [$i]: ${position.value}, expected ${expected[i]}")
            }
        }
    }

    @Test
    fun parseTable() {
        val cases = table["parse"]?.arrayValue ?: fail("parse is missing")
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val props = c["props"]?.objectValue ?: fail("$name: props are missing")
            val issues = mutableListOf<JsonUIIssue>()
            val scroll = JsonUIComponent.resolve("scroll", props, "body.props") { issues += it } as? JsonUIComponent.Scroll ?: fail(name)
            val actual = scroll.scrollState?.let {
                JsonValue.Object(mapOf("path" to JsonValue.Str(it.path.toString()), "threshold" to JsonValue.Number(it.threshold)))
            } ?: JsonValue.Null
            assertTrue(actual.strictlyEquals(c["expect"] ?: JsonValue.Null), "$name: $actual")
            assertEquals(c["issues"]?.arrayValue?.mapNotNull { it.stringValue }, issues.map { it.key }, name)
        }
    }

    /** `list`・`grid` も同じキーを読む。 */
    @Test
    fun listAndGridReadTheSameKeys() {
        val props = mapOf("items" to JsonValue.Array(emptyList()), "scrollState" to JsonValue.Str("s"), "scrollThreshold" to JsonValue.Number(10.0))
        val expected = JsonUIScrollStateBinding(JsonPath(listOf("state", "s")), 10.0)
        assertEquals(expected, (JsonUIComponent.resolve("list", props, "p", report = null) as JsonUIComponent.List).scrollState)
        assertEquals(expected, (JsonUIComponent.resolve("grid", props, "p", report = null) as JsonUIComponent.Grid).scrollState)
    }

    /** 数でない位置は前の様子のまま。 */
    @Test
    fun nonFiniteOffsetIsIgnored() {
        val down = JsonUIScrollPosition.INITIAL.next(0.0).next(20.0)
        assertEquals(JsonUIScrollPosition.Direction.DOWN, down.direction)
        assertEquals(down, down.next(Double.POSITIVE_INFINITY))
        assertEquals(down, down.next(Double.NaN))
    }
}
