package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIStackAlignment
import io.github.flockstead.jsonui.core.style.opposite
import io.github.flockstead.jsonui.core.style.point
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.fail

/** `schema/samples/points/points.json`。Swift 側（`PointTests`）と同じ表・同じ判定。 */
class PointTest {
    @Test
    fun pointTable() {
        val file = Samples.files("points").firstOrNull { it.name == "points.json" } ?: fail("points.json is missing")
        val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("cases are missing")
        assertEquals(18, cases.size)
        for (c in cases) {
            val name = c["name"]?.stringValue
            val point = JsonUIStackAlignment.entries.firstOrNull { it.rawValue == c["point"]?.stringValue } ?: fail("$name: unknown point")
            val (x, y) = point.point(c["rightToLeft"] == JsonValue.Bool(true))
            assertEquals(c["x"]?.numberValue, x, name)
            assertEquals(c["y"]?.numberValue, y, name)
            assertEquals(c["opposite"]?.stringValue, point.opposite.rawValue, name)
        }
    }
}
