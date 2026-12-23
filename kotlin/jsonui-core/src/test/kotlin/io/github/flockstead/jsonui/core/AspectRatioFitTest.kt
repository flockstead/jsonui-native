package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.style.JsonUIAspectRatioFit
import java.io.File
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/layout/aspect-fit.json` の表（`aspectRatio` の枠の大きさ）。Swift 側（`AspectRatioFitTests`）と同じ表・同じ判定。 */
class AspectRatioFitTest {
    @Test
    fun table() {
        val cases = Samples.load(File(Samples.root, "layout/aspect-fit.json"))["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 14)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val ratio = c["ratio"]?.numberValue ?: fail("$name: ratio")
            val limit = c["limit"]?.numberValue ?: JsonUIAspectRatioFit.LIMIT
            val size = JsonUIAspectRatioFit.size(ratio, c["width"]?.numberValue, c["height"]?.numberValue, limit)
            val expect = (c["expect"]?.arrayValue ?: fail("$name: expect")).mapNotNull { it.numberValue }
            assertEquals(2, expect.size, name)
            for ((actual, expected) in listOf(size.width, size.height).zip(expect)) {
                assertEquals(expected, actual, maxOf(abs(expected) * 1e-9, 1e-300), name)
            }
        }
    }

    /** 表に書けない値（無限・NaN・比が 0 以下）でも落ちず、有限の大きさを返す。 */
    @Test
    fun valuesTheTableCannotHold() {
        assertEquals(JsonUIAspectRatioFit.Size(10_000.0, 10_000.0), JsonUIAspectRatioFit.size(1.0, Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY))
        assertEquals(JsonUIAspectRatioFit.Size(0.0, 0.0), JsonUIAspectRatioFit.size(1.0, Double.NaN, 100.0))
        assertEquals(JsonUIAspectRatioFit.Size(320.0, 10_000.0), JsonUIAspectRatioFit.size(0.0, 320.0, null))
        assertEquals(JsonUIAspectRatioFit.Size(320.0, 480.0), JsonUIAspectRatioFit.size(Double.NaN, 320.0, 480.0))
        assertEquals(JsonUIAspectRatioFit.Size(320.0, 480.0), JsonUIAspectRatioFit.size(Double.POSITIVE_INFINITY, 320.0, 480.0))
        assertEquals(JsonUIAspectRatioFit.Size(0.0, 0.0), JsonUIAspectRatioFit.size(2.0, -5.0, 480.0))
        val tiny = JsonUIAspectRatioFit.size(Double.MIN_VALUE, 320.0, null)
        assertEquals(10_000.0, tiny.height)
        assertTrue(tiny.width.isFinite())
    }
}
