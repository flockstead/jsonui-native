package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIEndReachedGate
import io.github.flockstead.jsonui.core.action.JsonUIEventGate
import io.github.flockstead.jsonui.core.document.JsonUIConcurrency
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/lists/end-reached.json` と、Lean の模型が期待値を決めた `end-reached-model-random.json`。Swift 側（`EndReachedTests`）と同じ表・同じ判定。 */
class EndReachedTest {
    @Test
    fun endReachedTable() {
        val table = Samples.load(File(Samples.root, "lists/end-reached.json"))
        steps(table)
        steps(Samples.load(File(Samples.root, "lists/end-reached-model-random.json")))
        thresholds(table)
    }

    private fun steps(table: JsonValue) {
        val cases = table["cases"]?.arrayValue.orEmpty()
        assertTrue(cases.isNotEmpty())
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val edge = if (c["edge"]?.stringValue == "start") JsonUIEndReachedGate.Edge.START else JsonUIEndReachedGate.Edge.END
            val gate = JsonUIEndReachedGate(c["threshold"]?.numberValue?.toInt() ?: fail("$name: threshold"), edge)
            c["steps"]?.arrayValue.orEmpty().forEachIndexed { i, step ->
                val appeared = step["appeared"]?.numberValue
                val disappeared = step["disappeared"]?.numberValue
                when {
                    appeared != null -> {
                        val count = step["count"]?.numberValue ?: fail("$name: count")
                        assertEquals(step["fire"]?.boolValue, gate.appeared(appeared.toInt(), count.toInt()), "$name step $i")
                    }
                    disappeared != null -> gate.disappeared(disappeared.toInt(), step["count"]?.numberValue?.toInt())
                    step["dropped"] != null -> gate.dropped()
                    step["idle"] != null -> assertEquals(step["fire"]?.boolValue, gate.idle(), "$name step $i")
                    else -> fail("$name: unknown step $step")
                }
            }
        }
    }

    private fun thresholds(table: JsonValue) {
        val rows = table["thresholds"]?.arrayValue.orEmpty()
        assertTrue(rows.isNotEmpty())
        for (row in rows) {
            val issues = mutableListOf<JsonUIIssue>()
            val props = row["props"]?.objectValue.orEmpty()
            val edge = if (row["edge"]?.stringValue == "start") JsonUIEndReachedGate.Edge.START else JsonUIEndReachedGate.Edge.END
            val threshold = JsonUIEndReachedGate.threshold(props, "props", { issues += it }, edge)
            assertEquals(row["expect"]?.numberValue, threshold.toDouble(), "$props")
            val expected = row["issues"]?.arrayValue.orEmpty().map { it.stringValue }
            assertEquals(expected, issues.map { "${it.code.rawValue}@${it.location}" }, "$props")
        }
    }

    /**
     * `debounceMs` と `drop` の `onEndReached`：期限の `tick` で捨てられた実行も、列が終わったときに見直す（仕様 14.1 節）。
     * レンダラは `trigger`・`tick` の後に `droppedLast` を見て `dropped` を呼ぶ（両方のアダプタの配線と同じ順）。
     * 前は `trigger` が空を返したときだけ伝えていたので、debounce があると捨てたことが伝わらず、短い一覧が続きを読まなかった。
     */
    @Test
    fun debouncedDropIsRetriedWhenTheRunEnds() {
        val events = JsonUIEventGate(JsonUIConcurrency.DROP, 100)
        val end = JsonUIEndReachedGate(5)
        fun tell(effects: List<JsonUIEventGate.Effect>): List<JsonUIEventGate.Effect> {
            if (events.droppedLast) end.dropped()
            return effects
        }
        assertTrue(end.appeared(0, 3))
        assertEquals(listOf(JsonUIEventGate.Effect.Schedule(100)), tell(events.trigger(0)))
        assertEquals(listOf(JsonUIEventGate.Effect.Start(1)), tell(events.tick(100)))
        // 1 回目の列が走っている間に続きが届き、末尾の範囲がまだ見えている。
        assertTrue(end.appeared(3, 6))
        assertEquals(listOf(JsonUIEventGate.Effect.Schedule(250)), tell(events.trigger(150)))
        assertEquals(emptyList(), tell(events.tick(250))) // まだ走っているので捨てる。
        assertEquals(emptyList(), events.finished(1))
        assertTrue(end.idle(), "the dropped run must be retried")
        assertEquals(listOf(JsonUIEventGate.Effect.Schedule(400)), tell(events.trigger(300)))
        assertEquals(listOf(JsonUIEventGate.Effect.Start(2)), tell(events.tick(400)))
        assertFalse(end.idle())
    }
}
