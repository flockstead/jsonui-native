package io.github.flockstead.sdui.compose

import io.github.flockstead.sdui.core.SduiIssue
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 報告の重複よけは、覚える数に上限がある。SwiftUI の `SduiIssueBufferTests` と同じ確かめ。 */
class SduiIssueBufferTest {
    private fun issue(message: String, location: String = "body.props.text") = SduiIssue(SduiIssue.Code.INVALID_PROP, location, message)

    @Test
    fun sameIssueIsNewOnlyOnce() {
        val buffer = SduiIssueBuffer(limit = 3)
        assertTrue(buffer.insert(issue("a")))
        assertFalse(buffer.insert(issue("a")))
        assertTrue(buffer.insert(issue("b")))
        // 場所が違えば別の報告。
        assertTrue(buffer.insert(issue("a", location = "body.props.color")))
    }

    /** 最近の limit 種類は必ず覚えている（limit - 1・limit・limit + 1 種類を入れた後）。 */
    @Test
    fun remembersTheMostRecentKinds() {
        for (total in 2..4) {
            val buffer = SduiIssueBuffer(limit = 3)
            for (i in 0 until total) assertTrue("$total 種類の $i", buffer.insert(issue("$i")))
            for (i in maxOf(0, total - 3) until total) assertFalse("$total 種類の $i", buffer.insert(issue("$i")))
        }
    }

    /** 毎回違う報告が来続けても数が増え続けず、来続けている報告は忘れない（もう一度報告しない）。 */
    @Test
    fun staysBoundedAndKeepsRepeatedIssues() {
        val buffer = SduiIssueBuffer()
        assertTrue(buffer.insert(issue("いつも")))
        for (i in 0 until 10 * SduiIssueBuffer.LIMIT) {
            assertTrue(buffer.insert(issue("時刻 $i")))
            assertFalse(buffer.insert(issue("いつも")))
            assertTrue(buffer.count < 2 * SduiIssueBuffer.LIMIT)
        }
        // 古いものは忘れている。
        assertTrue(buffer.insert(issue("時刻 0")))
    }
}
