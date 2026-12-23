package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.document.JsonUINowClock
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/screen/now.json`。Swift 側（`NowClockTests`）と同じ表・同じ判定。 */
class NowClockTest {
    private fun table(): JsonValue {
        val file = Samples.files("screen").firstOrNull { it.name == "now.json" } ?: fail("now.json is missing")
        return Samples.load(file)
    }

    @Test
    fun reads() {
        val cases = table()["reads"]?.arrayValue ?: fail("reads are missing")
        assertTrue(cases.size > 15)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val document = c["document"] ?: JsonValue.Null
            val expect = c["expect"] == JsonValue.Bool(true)
            assertEquals(expect, JsonUINowClock.reads(document), name)
            assertEquals(expect, JsonUIDocument.parse(document).readsNow, "$name: document")
        }
    }

    @Test
    fun nodes() {
        val cases = table()["nodes"]?.arrayValue ?: fail("nodes are missing")
        assertTrue(cases.size > 10)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val body = JsonUIDocument.parse(c["document"] ?: JsonValue.Null).body
            val found = mutableListOf<String>()
            fun walk(node: JsonUINode, location: String) {
                if (node.readsNow) found += location
                node.children.forEachIndexed { i, child -> walk(child, "$location.children.$i") }
                node.slots.keys.sorted().forEach { key -> walk(node.slots.getValue(key), "$location.$key") }
            }
            walk(body, "body")
            val expect = c["expect"]?.arrayValue?.map { it.stringValue ?: fail("$name: expect must be strings") } ?: fail(name)
            assertEquals(expect, found, name)
        }
    }

    @Test
    fun changes() {
        val cases = table()["changes"]?.arrayValue ?: fail("changes are missing")
        assertTrue(cases.size > 8)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val expect = c["expect"] == JsonValue.Bool(true)
            assertEquals(expect, JsonUINowClock.onlyNowChanged(c["old"] ?: JsonValue.Null, c["new"] ?: JsonValue.Null), name)
        }
    }

    @Test
    fun env() {
        val cases = table()["env"]?.arrayValue ?: fail("env is missing")
        assertTrue(cases.size > 5)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val readsNow = c["readsNow"] == JsonValue.Bool(true)
            val env = c["env"] ?: JsonValue.Null
            val now = c["now"]?.numberValue ?: fail(name)
            assertTrue(JsonUINowClock.env(env, readsNow, now).strictlyEquals(c["expect"] ?: JsonValue.Null), name)
            assertEquals(c["ticks"] == JsonValue.Bool(true), JsonUINowClock.ticks(readsNow, env), "$name: ticks")
        }
    }

    @Test
    fun delay() {
        val cases = table()["delay"]?.arrayValue ?: fail("delay is missing")
        assertTrue(cases.size > 5)
        for (c in cases) {
            val now = c["now"]?.numberValue ?: fail("now is missing")
            assertEquals(c["expect"]?.numberValue, JsonUINowClock.delay(now), "now $now")
        }
        assertEquals(1000.0, JsonUINowClock.delay(Double.NaN))
    }

    @Test
    fun tick() {
        val cases = table()["tick"]?.arrayValue ?: fail("tick is missing")
        assertTrue(cases.size > 5)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val now = c["now"]?.numberValue ?: fail(name)
            assertEquals(c["expect"]?.numberValue, JsonUINowClock.tick(c["previous"] ?: JsonValue.Null, now), name)
        }
        assertEquals(42.0, JsonUINowClock.tick(JsonValue.Number(42.0), Double.NaN))
        assertEquals(2000.0, JsonUINowClock.tick(JsonValue.Number(Double.POSITIVE_INFINITY), 2500.0))
        assertTrue(JsonUINowClock.tick(JsonValue.Null, Double.NaN).isNaN())
    }

    /** 押したときの `env.now` に 10 秒足した締め切りまでの残り秒（切り捨て）が、起きる遅れがばらついても 1 秒ずつ減る（10 → 08 と飛ばない）。 */
    @Test
    fun countdownDoesNotSkipWithJitter() {
        val jitters = listOf(3.0, 41.0, 7.0, 95.0, 12.0, 0.0, 60.0, 1.0, 88.0, 30.0, 5.0)
        val start = 1_700_000_000_000.0
        for (pressedAt in listOf(start + 2.0, start + 520.0, start + 999.0)) {
            var envNow = JsonUINowClock.env(JsonValue.Object(emptyMap()), true, pressedAt)["now"] ?: fail("now")
            val deadline = (envNow.numberValue ?: fail("now")) + 10_000
            var shown = kotlin.math.floor((deadline - (envNow.numberValue ?: 0.0)) / 1000)
            assertEquals(10.0, shown)
            for ((k, jitter) in jitters.withIndex()) {
                val wake = start + (k + 1) * 1000 + jitter
                envNow = JsonValue.Number(JsonUINowClock.tick(envNow, wake))
                val next = maxOf(0.0, kotlin.math.floor((deadline - (envNow.numberValue ?: 0.0)) / 1000))
                assertEquals(maxOf(0.0, shown - 1), next, "pressed at +${pressedAt - start}, tick $k")
                shown = next
            }
        }
    }

    @Test
    fun watched() {
        val cases = table()["watched"]?.arrayValue ?: fail("watched is missing")
        assertTrue(cases.size > 4)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val path = c["path"]?.stringValue?.let { JsonPath.parse(it) } ?: fail(name)
            assertTrue(JsonUINowClock.watched(c["value"] ?: JsonValue.Null, path).strictlyEquals(c["expect"] ?: JsonValue.Null), name)
        }
    }
}
