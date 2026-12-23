package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIBottomAnchor
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/lists/bottom-anchor.json`。Swift 側（`BottomAnchorTests`）と同じ表・同じ判定。 */
class BottomAnchorTest {
    /** 数か、"NaN" / "Infinity" / "-Infinity" と書いた数。 */
    private fun number(value: JsonValue?, label: String): Double = when (value) {
        is JsonValue.Number -> value.value
        JsonValue.Str("NaN") -> Double.NaN
        JsonValue.Str("Infinity") -> Double.POSITIVE_INFINITY
        JsonValue.Str("-Infinity") -> Double.NEGATIVE_INFINITY
        else -> fail("$label: not a number")
    }

    @Test
    fun bottomAnchorTable() {
        val table = Samples.load(File(Samples.root, "lists/bottom-anchor.json"))
        val rows = table["atBottom"]?.arrayValue.orEmpty()
        assertTrue(rows.isNotEmpty())
        for (row in rows) {
            val name = row["name"]?.stringValue ?: "?"
            val actual = JsonUIBottomAnchor.isAtBottom(number(row["offset"], name), number(row["content"], name), number(row["viewport"], name))
            val expected = row["expected"] ?: fail("$name: expected is missing")
            assertEquals(expected.boolValue, actual, name)
        }
        val cases = table["cases"]?.arrayValue.orEmpty()
        assertTrue(cases.isNotEmpty())
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val anchor = JsonUIBottomAnchor()
            val steps = c["steps"]?.arrayValue.orEmpty()
            assertTrue(steps.isNotEmpty(), "$name: no steps")
            steps.forEachIndexed { i, step ->
                val label = "$name step $i"
                val layout = step["layout"]
                val scrolled = step["scrolled"]
                when {
                    layout != null -> {
                        val action = anchor.layout(
                            layout["last"]?.stringValue,
                            layout["count"]?.numberValue?.toInt() ?: fail("$label: count"),
                            number(layout["offset"], label),
                            number(layout["content"], label),
                            number(layout["viewport"], label),
                        )
                        assertEquals(step["action"]?.stringValue, action.rawValue, label)
                    }
                    scrolled != null -> anchor.scrolled(
                        number(scrolled["offset"], label),
                        number(scrolled["content"], label),
                        number(scrolled["viewport"], label),
                    )
                    step["dragging"]?.boolValue != null -> anchor.dragging(step["dragging"]?.boolValue == true)
                    else -> fail("$label: unknown step")
                }
                assertEquals(step["atBottom"]?.boolValue, anchor.atBottom, label)
            }
        }
    }
}
