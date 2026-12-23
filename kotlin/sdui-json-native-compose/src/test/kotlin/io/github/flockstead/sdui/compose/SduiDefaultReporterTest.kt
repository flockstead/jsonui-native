package io.github.flockstead.sdui.compose

import android.content.pm.ApplicationInfo
import androidx.compose.ui.test.junit4.createComposeRule
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLog

/** 報告先を渡し忘れても、開発のビルド（debuggable）では JSON の誤りがログに出る。本番のビルドでは出さない。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiDefaultReporterTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = SduiDocument.parse("""{"body": {"type": "text", "props": {"text": "${'$'}{"}}}""")

    private fun logged(debuggable: Boolean, reporter: ((Any) -> Unit)? = null): Int {
        val info = RuntimeEnvironment.getApplication().applicationInfo
        info.flags = if (debuggable) info.flags or ApplicationInfo.FLAG_DEBUGGABLE else info.flags and ApplicationInfo.FLAG_DEBUGGABLE.inv()
        ShadowLog.clear()
        rule.setContent { SduiConfiguration(issueReporter = reporter?.let { r -> { issue -> r(issue) } }) { SduiView(document) } }
        rule.waitForIdle()
        return ShadowLog.getLogsForTag("SduiNative").size
    }

    @Test
    fun debuggableAppLogsIssues() = assertEquals(1, logged(debuggable = true))

    @Test
    fun releaseAppLogsNothing() = assertEquals(0, logged(debuggable = false))

    @Test
    fun theAppsReporterReplacesTheLog() {
        val seen = mutableListOf<Any>()
        assertEquals(0, logged(debuggable = true) { seen += it })
        assertEquals(1, seen.size)
    }
}
