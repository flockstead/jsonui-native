package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUISwipeGesture
import io.github.flockstead.jsonui.core.component.JsonUISwipeSettle
import io.github.flockstead.jsonui.core.component.JsonUISwipeSide
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 共有の表 `schema/samples/lists/swipe.json`（行を横に払う操作の判定）。Swift の `SwipeGestureTests` と同じ。 */
class SwipeGestureTest {
    // 数か、"Infinity" / "-Infinity" / "NaN" と書いた数。
    private fun number(value: JsonValue?): Double = when (value) {
        is JsonValue.Number -> value.value
        JsonValue.Str("Infinity") -> Double.POSITIVE_INFINITY
        JsonValue.Str("-Infinity") -> Double.NEGATIVE_INFINITY
        JsonValue.Str("NaN") -> Double.NaN
        else -> fail("not a number: $value")
    }

    @Test
    fun swipeTable() {
        val file = Samples.files("lists").first { it.name == "swipe.json" }
        val rows = Samples.load(file)["rows"]?.arrayValue ?: fail("rows")
        assertTrue(rows.isNotEmpty(), "rows")
        for (row in rows) {
            val name = row["name"]?.stringValue.orEmpty()
            if (row["kind"]?.stringValue == "widths") {
                val actual = JsonUISwipeGesture.buttonWidths(number(row["count"]).toInt(), number(row["revealed"]), row["fullSwipe"]?.boolValue ?: fail(name))
                val expected = (row["expect"]?.get("widths")?.arrayValue ?: fail(name)).map { number(it) }
                assertEquals(expected.size, actual.size, name)
                expected.zip(actual).forEach { (e, a) -> assertEquals(e, a, 1e-9, name) }
                continue
            }
            val leading = number(row["leading"]).toInt()
            val trailing = number(row["trailing"]).toInt()
            val fullSwipe = row["fullSwipe"]?.boolValue ?: fail(name)
            val width = number(row["width"])
            val offset = number(row["offset"])
            val expect = row["expect"] ?: fail(name)
            when (row["kind"]?.stringValue) {
                "drag" -> {
                    val actual = JsonUISwipeGesture.dragged(offset, leading, trailing, fullSwipe, width)
                    assertEquals(number(expect["offset"]), actual, 1e-9, name)
                }
                "settle" -> {
                    val settle = JsonUISwipeGesture.settle(offset, number(row["velocity"]), leading, trailing, fullSwipe, width)
                    val side = JsonUISwipeSide.entries.firstOrNull { it.rawValue == expect["side"]?.stringValue }
                    val expected = when (expect["settle"]?.stringValue) {
                        "open" -> JsonUISwipeSettle.Open(side ?: fail(name))
                        "full" -> JsonUISwipeSettle.Full(side ?: fail(name))
                        else -> JsonUISwipeSettle.Closed
                    }
                    assertEquals(expected, settle, name)
                    val target = JsonUISwipeGesture.offset(settle, leading, trailing, width)
                    assertEquals(number(expect["target"]), target, 1e-9, name)
                }
                else -> fail("unknown kind: $name")
            }
        }
    }
}
