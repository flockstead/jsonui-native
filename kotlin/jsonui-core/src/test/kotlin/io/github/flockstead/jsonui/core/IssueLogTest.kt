package io.github.flockstead.jsonui.core

import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** 報告を手元に溜めるログ（#19）。Swift の `IssueLogTests` と同じ。 */
class IssueLogTest {
    private fun issue(location: String, message: String = "bad", code: JsonUIIssue.Code = JsonUIIssue.Code.INVALID_PROP) =
        JsonUIIssue(code, location, message)

    @Test
    fun sameIssuesAreCountedOnOneLine() {
        val log = JsonUIIssueLog()
        val report = log.reporter
        report(issue("body.props.text"))
        report(issue("body.children.0.props", "色が読めない ❤️"))
        report(issue("body.props.text"))
        report(issue("body.ｔｅｘｔ😀❤️"))
        report(issue("body.props.text"))
        report(issue("body.ｔｅｘｔ😀❤️"))
        assertEquals(
            listOf(
                "invalidProp@body.props.text: bad (×3)",
                "invalidProp@body.children.0.props: 色が読めない ❤️",
                "invalidProp@body.ｔｅｘｔ😀❤️: bad (×2)",
            ),
            log.lines,
        )
        // code・location・message のどれかが違えば別の行。
        report(issue("body.props.text", "other"))
        report(issue("body.props.text", "bad", JsonUIIssue.Code.INVALID_NODE))
        assertEquals(listOf(3, 1, 2, 1, 1), log.entries.value.map { it.count })
    }

    @Test
    fun normalizationIsNotApplied() {
        // NFC と NFD の場所・説明は別の行（文字列は正規化しない）。
        val log = JsonUIIssueLog()
        log.reporter(issue("body.が"))
        log.reporter(issue("body.が"))
        log.reporter(issue("body.x", "が"))
        log.reporter(issue("body.x", "が"))
        assertEquals(listOf(1, 1, 1, 1), log.entries.value.map { it.count })
    }

    @Test
    fun capacityDropsOldestLines() {
        val log = JsonUIIssueLog(capacity = 3)
        for (i in 0 until 2) log.reporter(issue("p$i"))
        assertEquals(2, log.entries.value.size) // cap - 1
        log.reporter(issue("p2"))
        assertEquals(listOf("p0", "p1", "p2"), log.entries.value.map { it.issue.location }) // cap
        assertEquals(0, log.droppedCount)
        log.reporter(issue("p3"))
        assertEquals(listOf("p1", "p2", "p3"), log.entries.value.map { it.issue.location }) // cap + 1
        assertEquals(1, log.droppedCount)
        // 捨てた行がもう一度来たら、新しい行として数え直す。残っている行は数を足す。
        log.reporter(issue("p2"))
        log.reporter(issue("p0"))
        assertEquals(listOf("p2", "p3", "p0"), log.entries.value.map { it.issue.location })
        assertEquals(listOf(2, 1, 1), log.entries.value.map { it.count })
        assertEquals(2, log.droppedCount)
    }

    @Test
    fun capacityIsAtLeastOne() {
        assertEquals(1, JsonUIIssueLog(capacity = 0).capacity)
        assertEquals(1, JsonUIIssueLog(capacity = -5).capacity)
        assertEquals(JsonUIIssueLog.DEFAULT_CAPACITY, JsonUIIssueLog().capacity)
        val log = JsonUIIssueLog(capacity = 1)
        log.reporter(issue("a"))
        log.reporter(issue("b"))
        assertEquals(listOf("invalidProp@b: bad"), log.lines)
    }

    @Test
    fun clearAndForwarding() {
        val forwarded = mutableListOf<String>()
        val log = JsonUIIssueLog(capacity = 1, next = { forwarded += it.key })
        log.reporter(issue("a"))
        log.reporter(issue("b"))
        log.reporter(issue("b"))
        // 次の報告先には、まとめずにそのまま渡す。
        assertEquals(listOf("invalidProp@a", "invalidProp@b", "invalidProp@b"), forwarded)
        log.clear()
        assertEquals(emptyList(), log.entries.value)
        assertEquals(0, log.droppedCount)
        assertEquals(emptyList(), log.lines)
        // 空のログ。
        assertEquals(emptyList(), JsonUIIssueLog().lines)
    }

    @Test
    fun reportsFromManyThreads() {
        // 8 スレッドが、共通の報告と自分だけの報告を、上限をまたいで送る。
        val log = JsonUIIssueLog(capacity = 50)
        val threads = (0 until 8).map { t ->
            Thread {
                repeat(500) { i ->
                    log.reporter(issue("shared"))
                    log.reporter(issue("t$t.$i"))
                }
            }
        }
        threads.forEach { it.start() }
        threads.forEach { it.join(10_000) }
        val entries = log.entries.value
        assertEquals(50, entries.size)
        // 行は重ならない。捨てた行と残った行で、別々の報告（共通 1 + 各スレッド 500 × 8）を数え漏らさない。
        assertEquals(entries.size, entries.map { it.issue }.toSet().size)
        val distinct = 1 + 8 * 500
        assertTrue(log.droppedCount >= distinct - entries.size)
        assertTrue(entries.sumOf { it.count } <= 8 * 500 * 2)
    }

    @Test
    fun entriesFlowHoldsCurrentLines() = runBlocking {
        val log = JsonUIIssueLog()
        log.reporter(issue("a"))
        withTimeout(2_000) { assertEquals(listOf("invalidProp@a: bad"), log.entries.first().map { it.line }) }
        log.reporter(issue("a"))
        withTimeout(2_000) { assertEquals(listOf("invalidProp@a: bad (×2)"), log.entries.first().map { it.line }) }
        log.clear()
        withTimeout(2_000) { assertEquals(emptyList(), log.entries.first()) }
    }
}
