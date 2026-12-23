package io.github.flockstead.sdui.compose

import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** `onDisappear`（仕様 1.1 節）。`visible` で隠すと走り、出し直すと `onAppear` がもう一度走る。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiDisappearTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun hidingRunsOnDisappearAndShowingAgainRunsOnAppear() {
        val document = SduiDocument.parse(
            """
            {"state": {"show": true, "log": ""},
             "body": {"type": "column", "children": [
               {"type": "text", "visible": "${'$'}{state.show}", "props": {"text": "お知らせ 📣"},
                "onAppear": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'in;'}"},
                "onDisappear": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'out;'}"}},
               {"type": "button", "props": {"title": "切り替え"},
                "onTap": {"type": "setState", "path": "show", "value": "${'$'}{!state.show}"}},
               {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}
             ]}}
            """.trimIndent(),
        )
        rule.setContent { SduiView(document) }
        rule.waitUntil(2_000) { shown("log=in;") }
        rule.onNodeWithText("切り替え").performClick()
        rule.waitUntil(2_000) { shown("log=in;out;") }
        rule.onNodeWithText("切り替え").performClick()
        rule.waitUntil(2_000) { shown("log=in;out;in;") }
    }

    private fun shown(text: String): Boolean = rule.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()
}
