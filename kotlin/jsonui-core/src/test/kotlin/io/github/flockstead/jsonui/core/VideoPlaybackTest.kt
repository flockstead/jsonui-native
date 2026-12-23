package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIVideoPlayback
import io.github.flockstead.jsonui.core.component.JsonUIVideoPlayback.Event
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 共有の表 `schema/samples/video/playback.json`（画面の中で再生する動画の選び方）と `visibility.json`（見え方の計算）。Swift の `VideoPlaybackTests` と同じ。 */
class VideoPlaybackTest {
    @Test
    fun playbackTable() {
        val file = Samples.files("video").first { it.name == "playback.json" }
        val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("cases")
        assertTrue(cases.isNotEmpty(), "cases")
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            var playback = JsonUIVideoPlayback()
            for ((i, step) in (c["steps"]?.arrayValue ?: emptyList()).withIndex()) {
                val label = "$name #$i"
                playback = playback.next(event(step["event"] ?: fail(label), label))
                assertEquals(step["playing"]?.stringValue, playback.playing, label)
                step["startedByUser"]?.boolValue?.let { assertEquals(it, playback.startedByUser, label) }
                step["prepared"]?.arrayValue?.let { prepared ->
                    val expected = prepared.map { it.stringValue ?: fail("$label prepared") }
                    assertEquals(expected, playback.prepared, "$label prepared")
                    expected.forEach { assertTrue(playback.isPrepared(it), "$label isPrepared $it") }
                }
                step["notPrepared"]?.arrayValue?.forEach { id ->
                    val v = id.stringValue ?: fail("$label notPrepared")
                    assertTrue(!playback.isPrepared(v), "$label not isPrepared $v")
                }
            }
        }
    }

    @Test
    fun visibilityTable() {
        val file = Samples.files("video").first { it.name == "visibility.json" }
        val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("cases")
        assertTrue(cases.isNotEmpty(), "cases")
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val event = JsonUIVideoPlayback.visible(
                "v",
                rect(c["frame"], name),
                rect(c["window"], name),
                c["rightToLeft"]?.boolValue ?: fail("$name: rightToLeft"),
                true,
            )
            val expect = c["expect"] ?: fail("$name: expect")
            assertEquals(number(expect["fraction"]), event.fraction, 1e-9, name)
            assertSame(number(expect["top"]), event.top, "$name top")
            assertSame(number(expect["leading"]), event.leading, "$name leading")
        }
    }

    // NaN どうしも同じとみなす。
    private fun assertSame(expected: Double, actual: Double, label: String) {
        if (expected.isNaN()) assertTrue(actual.isNaN(), label) else assertEquals(expected, actual, 1e-9, label)
    }

    private fun rect(value: JsonValue?, label: String): JsonUIVideoPlayback.Rect {
        val n = value?.arrayValue ?: fail("$label: rect")
        assertEquals(4, n.size, label)
        return JsonUIVideoPlayback.Rect(number(n[0]), number(n[1]), number(n[2]), number(n[3]))
    }

    // 数か、"Infinity" / "-Infinity" / "NaN" と書いた数。書き忘れは失敗にする。
    private fun number(value: JsonValue?): Double = when (value) {
        is JsonValue.Number -> value.value
        JsonValue.Str("Infinity") -> Double.POSITIVE_INFINITY
        JsonValue.Str("-Infinity") -> Double.NEGATIVE_INFINITY
        JsonValue.Str("NaN") -> Double.NaN
        else -> fail("not a number: $value")
    }

    private fun event(e: JsonValue, label: String): Event {
        e["visible"]?.stringValue?.let {
            return Event.Visible(it, number(e["fraction"]), number(e["top"]), number(e["leading"]), e["autoplay"]?.boolValue ?: fail("$label: autoplay"))
        }
        e["play"]?.stringValue?.let { return Event.Play(it) }
        e["pause"]?.stringValue?.let { return Event.Pause(it) }
        e["ended"]?.stringValue?.let { return Event.Ended(it) }
        e["failed"]?.stringValue?.let { return Event.Failed(it) }
        e["removed"]?.stringValue?.let { return Event.Removed(it) }
        e["active"]?.boolValue?.let { return Event.Active(it) }
        (e["batch"] as? JsonValue.Array)?.let { batch ->
            return Event.Batch(batch.items.mapIndexed { i, it -> event(it, "$label batch[$i]") })
        }
        fail("$label: unknown event")
    }
}
