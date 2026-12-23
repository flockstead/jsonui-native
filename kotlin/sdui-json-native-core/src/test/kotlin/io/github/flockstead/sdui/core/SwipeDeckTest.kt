package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.component.SduiSwipeDeck
import io.github.flockstead.sdui.core.component.SduiSwipeDirection
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * 共有の表 `schema/samples/swipe/deck.json`（`swipeCards` の指の動きから決めること）と、Lean の模型が期待値を決めた
 * `deck-model-random.json`（`top`・`current`・`decide` だけ）。Swift の `SwipeDeckTests` と同じ表・同じ判定。
 */
class SwipeDeckTest {
    private val table: JsonValue = Samples.load(Samples.files("swipe").first { it.name == "deck.json" })
    private val model: JsonValue = Samples.load(Samples.files("swipe").first { it.name == "deck-model-random.json" })

    private fun rows(section: String): List<JsonValue> =
        (table[section]?.arrayValue ?: fail("$section is missing")) + model[section]?.arrayValue.orEmpty()

    /** 表の数。`"Infinity"`・`"NaN"` は文字列で書いてある。 */
    private fun number(value: JsonValue?, name: String): Double = when {
        value is JsonValue.Number -> value.value
        value?.stringValue == "Infinity" -> Double.POSITIVE_INFINITY
        value?.stringValue == "-Infinity" -> Double.NEGATIVE_INFINITY
        value?.stringValue == "NaN" -> Double.NaN
        else -> fail("$name: not a number")
    }

    @Test
    fun top() {
        val rows = rows("top")
        assertTrue(rows.size > 10)
        for (row in rows) {
            val name = row["name"]?.stringValue ?: "?"
            val issues = mutableListOf<SduiIssue>()
            val top = SduiSwipeDeck.top(row["value"] ?: JsonValue.Null, number(row["count"], name).toInt(), "props.bind") { issues += it }
            assertEquals(number(row["expect"], name).toInt(), top, name)
            val expected = if (row["reported"]?.boolValue == true) listOf("invalidProp@props.bind") else emptyList()
            assertEquals(expected, issues.map { it.key }, name)
        }
    }

    @Test
    fun current() {
        val rows = rows("current")
        assertTrue(rows.size > 5)
        for (row in rows) {
            val name = row["name"]?.stringValue ?: "?"
            fun optional(key: String): Int? = if (row[key] == JsonValue.Null) null else number(row[key], name).toInt()
            val current = SduiSwipeDeck.current(optional("bound"), number(row["local"], name).toInt(), optional("pending"), number(row["count"], name).toInt())
            assertEquals(number(row["expect"], name).toInt(), current, name)
        }
    }

    @Test
    fun decide() {
        val rows = rows("decide")
        assertTrue(rows.size > 10)
        for (row in rows) {
            val name = row["name"]?.stringValue ?: "?"
            val direction = SduiSwipeDeck.decide(
                number(row["offset"], name),
                number(row["velocity"], name),
                number(row["width"], name),
                number(row["threshold"], name),
            )
            assertEquals(row["expect"]?.stringValue, direction?.rawValue, name)
        }
    }

    @Test
    fun shape() {
        val rows = rows("shape")
        assertTrue(rows.size > 5)
        for (row in rows) {
            val name = row["name"]?.stringValue ?: "?"
            val o = number(row["offset"], name)
            val w = number(row["width"], name)
            val t = number(row["threshold"], name)
            assertEquals(number(row["progress"], name), SduiSwipeDeck.progress(o, w, t), 1e-9, name)
            assertEquals(number(row["rotation"], name), SduiSwipeDeck.rotation(o, w), 1e-9, name)
            assertEquals(number(row["leftOpacity"], name), SduiSwipeDeck.overlayOpacity(SduiSwipeDirection.LEFT, o, w, t), 1e-9, name)
            assertEquals(number(row["rightOpacity"], name), SduiSwipeDeck.overlayOpacity(SduiSwipeDirection.RIGHT, o, w, t), 1e-9, name)
        }
    }

    @Test
    fun stackAndExit() {
        val stack = rows("stack")
        assertTrue(stack.size > 5)
        for (row in stack) {
            val name = row["name"]?.stringValue ?: "?"
            val depth = number(row["depth"], name).toInt()
            val progress = number(row["progress"], name)
            assertEquals(number(row["scale"], name), SduiSwipeDeck.stackScale(depth, progress), 1e-9, name)
            assertEquals(number(row["offset"], name), SduiSwipeDeck.stackOffset(depth, progress), 1e-9, name)
        }
        val exits = rows("exit")
        assertTrue(exits.isNotEmpty())
        for (row in exits) {
            val name = row["name"]?.stringValue ?: "?"
            val direction = SduiSwipeDirection.entries.firstOrNull { it.rawValue == row["direction"]?.stringValue } ?: fail(name)
            assertEquals(number(row["expect"], name), SduiSwipeDeck.exitOffset(direction, number(row["width"], name)), 1e-9, name)
        }
    }
}
