package io.github.flockstead.sdui.compose

import android.content.ClipboardManager
import android.content.Intent
import android.provider.Settings
import android.view.HapticFeedbackConstants
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiHapticStyle
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** `share`・`copy`・`haptic`・`openSettings`・`requestReview`（仕様 1.3 節）: アプリのハンドラが処理しなければ、画面が OS の標準で処理する。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiSystemActionsTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = SduiDocument.parse(
        """
        {"version": 1, "state": {"code": "か${'゙'}🍵-42", "done": false}, "body": {"type": "column", "children": [
          {"type": "button", "props": {"title": "copy"},
           "onTap": [{"type": "copy", "text": "招待コード ${'$'}{state.code}"}, {"type": "setState", "path": "done", "value": true}]},
          {"type": "button", "props": {"title": "share"},
           "onTap": {"type": "share", "text": "${'$'}{state.code} ❤️", "url": "https://example.com/i/7"}},
          {"type": "button", "props": {"title": "haptic"},
           "onTap": [{"type": "haptic", "style": "error"}, {"type": "setState", "path": "done", "value": true}]},
          {"type": "button", "props": {"title": "settings"},
           "onTap": [{"type": "openSettings"}, {"type": "setState", "path": "done", "value": true}]},
          {"type": "button", "props": {"title": "review"},
           "onTap": [{"type": "requestReview"}, {"type": "setState", "path": "done", "value": true}]},
          {"type": "text", "props": {"text": "done=${'$'}{state.done}"}}
        ]}}
        """,
    )

    private fun clipboard(): ClipboardManager =
        RuntimeEnvironment.getApplication().getSystemService(ClipboardManager::class.java)

    @Test
    fun copyPutsTheTextOnTheClipboardWhenTheAppDoesNotHandleIt() {
        val issues = mutableListOf<SduiIssue>()
        rule.setContent { SduiConfiguration(issueReporter = { issues += it }) { SduiView(document) } }
        rule.onNodeWithText("copy").performClick()
        rule.onNodeWithText("done=true").assertExists()
        assertEquals("招待コード が🍵-42", clipboard().primaryClip?.getItemAt(0)?.text?.toString())
        assertTrue(issues.none { it.code == SduiIssue.Code.ACTION_NOT_HANDLED })
    }

    @Test
    fun theAppHandlerWins() {
        val seen = mutableListOf<SduiAction>()
        rule.setContent {
            SduiConfiguration(
                actionHandler = SduiActionHandler { action ->
                    seen += action
                    SduiActionResult.Handled()
                },
            ) { SduiView(document) }
        }
        rule.onNodeWithText("copy").performClick()
        rule.onNodeWithText("done=true").assertExists()
        assertEquals(listOf<SduiAction>(SduiAction.Copy(JsonValue.Str("招待コード が🍵-42"))), seen)
        assertNull(clipboard().primaryClip)
        rule.onNodeWithText("settings").performClick()
        rule.waitForIdle()
        assertEquals(SduiAction.OpenSettings, seen.last())
        assertNull(shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity)
    }

    @Test
    fun shareOpensTheChooserWithTextAndUrl() {
        rule.setContent { SduiView(document) }
        rule.onNodeWithText("share").performClick()
        rule.waitForIdle()
        val started = shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity
        assertEquals(Intent.ACTION_CHOOSER, started?.action)
        @Suppress("DEPRECATION")
        val send = started?.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
        assertEquals(Intent.ACTION_SEND, send?.action)
        assertEquals("が🍵-42 ❤️\nhttps://example.com/i/7", send?.getStringExtra(Intent.EXTRA_TEXT))
    }

    @Test
    fun hapticIsHandledAndTheListContinues() {
        val issues = mutableListOf<SduiIssue>()
        rule.setContent { SduiConfiguration(issueReporter = { issues += it }) { SduiView(document) } }
        rule.onNodeWithText("haptic").performClick()
        rule.onNodeWithText("done=true").assertExists()
        assertTrue(issues.none { it.code == SduiIssue.Code.ACTION_NOT_HANDLED })
    }

    @Test
    fun openSettingsOpensThisAppsDetailsScreen() {
        val issues = mutableListOf<SduiIssue>()
        rule.setContent { SduiConfiguration(issueReporter = { issues += it }) { SduiView(document) } }
        rule.onNodeWithText("settings").performClick()
        rule.onNodeWithText("done=true").assertExists()
        val started = shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity
        assertEquals(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, started?.action)
        assertEquals("package:${RuntimeEnvironment.getApplication().packageName}", started?.dataString)
        assertTrue(issues.none { it.code == SduiIssue.Code.ACTION_NOT_HANDLED })
    }

    @Test
    fun requestReviewIsLeftToTheAppAndReportedWhenNotHandled() {
        val issues = mutableListOf<SduiIssue>()
        rule.setContent { SduiConfiguration(issueReporter = { issues += it }) { SduiView(document) } }
        rule.onNodeWithText("review").performClick()
        rule.onNodeWithText("done=true").assertExists()
        assertEquals(1, issues.count { it.code == SduiIssue.Code.ACTION_NOT_HANDLED })
        assertNull(shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity)
    }

    @Test
    fun hapticStylesFallBackBeforeAndroid11() {
        assertEquals(HapticFeedbackConstants.REJECT, SduiSystemActions.hapticConstant(SduiHapticStyle.ERROR, 30))
        assertEquals(HapticFeedbackConstants.LONG_PRESS, SduiSystemActions.hapticConstant(SduiHapticStyle.ERROR, 29))
        assertEquals(HapticFeedbackConstants.CONFIRM, SduiSystemActions.hapticConstant(SduiHapticStyle.SUCCESS, 30))
        assertEquals(HapticFeedbackConstants.VIRTUAL_KEY, SduiSystemActions.hapticConstant(SduiHapticStyle.SUCCESS, 24))
    }

    @Test
    fun shareTextJoinsTheNonEmptyParts() {
        assertEquals("https://example.com", SduiSystemActions.shareText(JsonValue.Null, JsonValue.Str("https://example.com")))
        assertEquals("3", SduiSystemActions.shareText(JsonValue.Number(3.0), JsonValue.Str("")))
        assertEquals("", SduiSystemActions.shareText(JsonValue.Null, JsonValue.Null))
    }
}
