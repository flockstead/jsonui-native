package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.data.SduiStreamAppend
import io.github.flockstead.sdui.core.document.SduiDataSource
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * 共有の表 `schema/samples/stream/append.json`（mode が append のときの足し方）と、Lean の模型が決めた
 * `append-model-random.json`。Swift の `StreamAppendTests` と同じ。
 */
class StreamAppendTest {
    @Test
    fun appendTable() {
        val files = Samples.files("stream").filter { it.name in setOf("append.json", "append-model-random.json") }
        assertEquals(2, files.size)
        val cases = files.flatMap { Samples.load(it)["cases"]?.arrayValue.orEmpty() }
        assertTrue(cases.size > 300)
        for (c in cases) {
            val name = c["name"]?.stringValue
            val limit = c["limit"]?.numberValue?.toInt() ?: error("$name: limit")
            val result = SduiStreamAppend.append(c["current"] ?: JsonValue.Null, c["incoming"] ?: JsonValue.Null, limit)
            val expected = c["expected"] ?: JsonValue.Null
            assertTrue(result.value.strictlyEquals(expected), "$name: ${result.value}, expected $expected")
            assertEquals(c["problem"]?.boolValue, result.problem != null, "$name: problem ${result.problem}")
        }
    }

    /** `mode`・`limit` の読み方。cap-1・cap・cap+1 と、範囲の外・整数でない値・paging との組み合わせ。 */
    @Test
    fun parsesModeAndLimit() {
        fun parse(extra: Map<String, JsonValue>): Pair<SduiDataSource?, List<String>> {
            val issues = mutableListOf<SduiIssue>()
            val source = SduiDataSource.parse(JsonValue.Object(mapOf("request" to JsonValue.Str("r")) + extra), "data.s", issues)
            return source to issues.map { it.location }
        }
        val n = { v: Double -> JsonValue.Number(v) }
        val append = "mode" to JsonValue.Str("append")
        assertEquals(SduiDataSource.Mode.REPLACE, parse(emptyMap()).first?.mode)
        assertEquals(SduiDataSource.DEFAULT_APPEND_LIMIT, parse(emptyMap()).first?.limit)
        assertEquals(SduiDataSource.Mode.APPEND, parse(mapOf(append)).first?.mode)
        for ((raw, want, reported) in listOf(Triple(1.0, 1, false), Triple(9999.0, 9999, false), Triple(10000.0, 10000, false), Triple(10001.0, 10000, true), Triple(0.0, 1, true))) {
            val (source, issues) = parse(mapOf(append, "limit" to n(raw)))
            assertEquals(want, source?.limit, "limit $raw")
            assertEquals(if (reported) listOf("data.s.limit") else emptyList(), issues, "limit $raw")
        }
        val (fractional, fractionalIssues) = parse(mapOf(append, "limit" to n(1.5)))
        assertEquals(SduiDataSource.DEFAULT_APPEND_LIMIT, fractional?.limit)
        assertEquals(listOf("data.s.limit"), fractionalIssues)
        val (unknown, unknownIssues) = parse(mapOf("mode" to JsonValue.Str("prepend")))
        assertEquals(SduiDataSource.Mode.REPLACE, unknown?.mode)
        assertEquals(listOf("data.s.mode"), unknownIssues)
        val paging = "paging" to JsonValue.Object(mapOf("items" to JsonValue.Str("items")))
        val (paged, pagedIssues) = parse(mapOf(append, paging))
        assertEquals(SduiDataSource.Mode.REPLACE, paged?.mode)
        assertEquals(listOf("data.s.mode"), pagedIssues)
    }
}
