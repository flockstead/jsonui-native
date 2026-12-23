package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIRefreshRule
import io.github.flockstead.jsonui.core.component.JsonUIAxis
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUIScrollEffect
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 共有の表 `schema/samples/scroll-effect/transform.json`（`scrollEffect` の見た目の変化）。Swift の `ScrollEffectTests` と同じ。 */
class ScrollEffectTest {
    @Test
    fun transformTable() {
        val file = Samples.files("scroll-effect").first { it.name == "transform.json" }
        val rows = Samples.load(file)["rows"]?.arrayValue ?: fail("rows")
        assertTrue(rows.isNotEmpty(), "rows")

        // 数か、"Infinity" / "-Infinity" / "NaN" と書いた数。
        fun number(value: JsonValue?): Double = when (value) {
            is JsonValue.Number -> value.value
            JsonValue.Str("Infinity") -> Double.POSITIVE_INFINITY
            JsonValue.Str("-Infinity") -> Double.NEGATIVE_INFINITY
            JsonValue.Str("NaN") -> Double.NaN
            else -> fail("not a number: $value")
        }
        for (row in rows) {
            val e = row["effect"] ?: fail("effect")
            val effect = JsonUIScrollEffect(
                stretch = e["stretch"]?.boolValue ?: false,
                parallax = e["parallax"]?.let { number(it) } ?: 0.0,
                fade = e["fade"]?.boolValue ?: false,
            )
            val actual = effect.transform(
                number(row["scrolled"]),
                number(row["pulled"]),
                number(row["height"]),
                row["reduceMotion"]?.boolValue ?: fail("reduceMotion"),
            )
            assertEquals(number(row["scale"]), actual.scale, 1e-9, "$row")
            assertEquals(number(row["translateY"]), actual.translateY, 1e-9, "$row")
            assertEquals(number(row["opacity"]), actual.opacity, 1e-9, "$row")
        }
    }

    /** 共有の表 `schema/samples/scroll-effect/stretch.json`（引き伸ばす子の決め方）。 */
    @Test
    fun stretchIndexTable() {
        val file = Samples.files("scroll-effect").first { it.name == "stretch.json" }
        val rows = Samples.load(file)["rows"]?.arrayValue ?: fail("rows")
        assertTrue(rows.isNotEmpty(), "rows")
        for (row in rows) {
            val document = JsonUIDocument.parse(row["document"] ?: fail("document"))
            val shown = (row["shown"]?.arrayValue ?: fail("shown")).map { it.boolValue ?: false }
            val refreshes = JsonUIRefreshRule.of(document.body.events, JsonUIAxis.VERTICAL) == JsonUIRefreshRule.ENABLED
            val actual = JsonUIScrollEffect.stretchIndex(document.body.children, { shown[it] }, refreshes)
            val expected = (row["stretchIndex"] as? JsonValue.Number)?.value?.toInt()
            assertEquals(expected, actual, row["name"]?.stringValue)
        }
    }
}
