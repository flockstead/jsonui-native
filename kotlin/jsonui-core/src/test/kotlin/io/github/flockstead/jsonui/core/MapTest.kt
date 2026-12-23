package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIMapCamera
import io.github.flockstead.jsonui.core.component.JsonUIMapCoordinate
import io.github.flockstead.jsonui.core.component.JsonUIMapPin
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 共有の表 `schema/samples/map/camera.json`（地図の縮尺とピンの置き方）。Swift の `MapTests` と同じ。 */
class MapTest {
    @Test
    fun cameraTable() {
        val file = Samples.files("map").first { it.name == "camera.json" }
        val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("cases")
        assertTrue(cases.size > 10, "cases")
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"

            fun numbers(value: JsonValue?): List<Double> = value?.arrayValue?.mapNotNull { it.numberValue } ?: fail("$name: numbers")

            fun number(value: JsonValue?): Double = value?.numberValue ?: fail("$name: number")
            val size = numbers(c["size"])
            val zoom = number(c["zoom"])
            val expect = c["expect"] ?: fail("$name: expect")
            when (c["fn"]?.stringValue) {
                "point" -> {
                    val p = numbers(c["coordinate"])
                    val center = numbers(c["center"])
                    val point =
                        JsonUIMapCamera.point(
                            JsonUIMapCoordinate(p[0], p[1]),
                            JsonUIMapCoordinate(center[0], center[1]),
                            zoom,
                            size[0],
                            size[1],
                        )
                    val want = numbers(expect["point"])
                    assertEquals(want[0], point.x, 1e-6, name)
                    assertEquals(want[1], point.y, 1e-6, name)
                    assertEquals(expect["contains"]?.boolValue, JsonUIMapCamera.contains(point, size[0], size[1]), name)
                }
                "span" -> {
                    val latitude = number(c["latitude"])
                    assertEquals(number(expect["longitude"]), JsonUIMapCamera.longitudeSpan(zoom, size[0]), 1e-6, name)
                    assertEquals(number(expect["latitude"]), JsonUIMapCamera.latitudeSpan(latitude, zoom, size[1]), 1e-6, name)
                }
                else -> fail("$name: unknown fn")
            }
        }
    }

    /** ピンを押したときに読める値は、JSON に書いた要素のままと配列の中の番号。 */
    @Test
    fun pinLocals() {
        val item = JsonValue.Object(mapOf("latitude" to JsonValue.Number(1.0), "longitude" to JsonValue.Number(2.0), "id" to JsonValue.Str("a")))
        val pin = JsonUIMapPin(3, JsonUIMapCoordinate(1.0, 2.0), item = item)
        assertEquals(mapOf("item" to item, "index" to JsonValue.Number(3.0)), JsonUIComponent.Map.locals(pin))
    }
}
