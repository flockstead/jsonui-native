package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIComponent
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * `slider` の刻みへの合わせ方（仕様 13.1 節）が、位置の順を保つこと（#456）。`min`・`max` が上限（±1e15）で刻みが小数のとき、
 * 刻みの数が 2^53 を超えて倍精度のまま数え、途中の刻みが `max` に合わさって順が逆になり、範囲の `slider` が下限 > 上限を返していた。
 * 期待値は合わせ方の細部で変わるので共有の表にはせず、「順を保つ」という性質で確かめる（Swift の `SliderOrderTests` と同じ）。
 */
class SliderOrderTest {
    private fun slider(min: Double, max: Double, step: Double, range: Boolean): JsonUIComponent.Slider {
        val props = mapOf(
            "bind" to JsonValue.Str("v"),
            "min" to JsonValue.Number(min),
            "max" to JsonValue.Number(max),
            "step" to JsonValue.Number(step),
            "range" to JsonValue.Bool(range),
        )
        val issues = mutableListOf<JsonUIIssue>()
        val slider = JsonUIComponent.resolve("slider", props, "props", null) { issues += it } as? JsonUIComponent.Slider
            ?: fail("not a slider")
        assertEquals(emptyList(), issues, "the props are inside the documented limits")
        return slider
    }

    /** 大きい位置を合わせた結果が、小さい位置を合わせた結果より小さくならない。 */
    @Test
    fun snapKeepsTheOrderOfTwoPositions() {
        val slider = slider(-1e15, 1e15, 0.1, range = false)
        assertTrue(slider.snap(999_999_999_999_999.6) <= slider.snap(999_999_999_999_999.8))
    }

    /** 上限の近くを細かく動かしても、合わせた値は戻らない（いくつかの設定で、`max` の手前の 2000 か所を順に見る）。 */
    @Test
    fun snapIsMonotoneNearTheUpperEnd() {
        val settings = listOf(
            Triple(-1e15, 1e15, 0.1),
            Triple(-1e15, 1e15, 0.05),
            Triple(-1e15, 1e12, 0.1),
            Triple(-5e14, 5e14, 0.05),
            Triple(0.0, 1.0, 0.1),
        )
        for ((min, max, step) in settings) {
            val slider = slider(min, max, step, range = false)
            var previous = Double.NEGATIVE_INFINITY
            var v = max
            repeat(2000) { v = Math.nextDown(v) }
            repeat(2000) {
                val snapped = slider.snap(v)
                assertTrue(snapped >= previous, "min $min max $max step $step at $v")
                previous = snapped
                v = Math.nextUp(v)
            }
        }
    }

    /** 範囲の `slider` は、`bind` が刻みに乗っていない 2 つの数でも `下限 <= 上限` を返す。 */
    @Test
    fun rangeBoundsOfTwoNumbersStayOrdered() {
        val slider = slider(-1e15, 1e15, 0.1, range = true)
        val bounds = slider.bounds(JsonValue.parse("[999999999999999.6, 999999999999999.8]"), "props.bind", null)
        assertTrue(bounds.start <= bounds.endInclusive, "lower ${bounds.start} must not be above upper ${bounds.endInclusive}")
        assertTrue(bounds.start >= slider.min && bounds.endInclusive <= slider.max)
    }
}
