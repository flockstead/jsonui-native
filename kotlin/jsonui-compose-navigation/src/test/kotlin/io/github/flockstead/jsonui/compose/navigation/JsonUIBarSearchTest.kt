package io.github.flockstead.jsonui.compose.navigation

import androidx.compose.runtime.remember
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performTextInput
import io.github.flockstead.jsonui.compose.JsonUIView
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** `navigation.search`（仕様 1.4 節）。ホストのバーの検索欄から、入力・確定・打ち消しが画面の state とアクションに届く。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class JsonUIBarSearchTest {
    @get:Rule
    val rule = createComposeRule()

    private val document: JsonUIDocument by lazy {
        JsonUIDocument.parse(
            """
            {"state": {"q": "", "changes": 0, "submitted": "", "cancelled": 0},
             "navigation": {"title": "探す", "search": {
               "bind": "q", "placeholder": "名前で探す",
               "onChange": {"type": "setState", "path": "changes", "value": "${'$'}{state.changes + 1}"},
               "onSubmit": {"type": "setState", "path": "submitted", "value": "${'$'}{state.q}"},
               "onCancel": {"type": "setState", "path": "cancelled", "value": "${'$'}{state.cancelled + 1}"}
             }},
             "body": {"type": "column", "children": [
               {"type": "text", "props": {"text": "q=${'$'}{state.q} c=${'$'}{state.changes} s=${'$'}{state.submitted} x=${'$'}{state.cancelled}"}},
               {"type": "button", "props": {"title": "外から書く"}, "onTap": {"type": "setState", "path": "q", "value": "外の値"}}
             ]}}
            """.trimIndent(),
        )
    }

    @Test
    fun inputSubmitAndCancelReachTheScreen() {
        rule.setContent {
            JsonUINavigationHost(root = "home") { _, _ -> JsonUIView(remember { document }) }
        }
        rule.onNodeWithText("名前で探す").assertIsDisplayed()
        rule.onNodeWithText("名前で探す").performTextInput("カフェ❤️")
        rule.onNodeWithText("q=カフェ❤️ c=1 s= x=0").assertIsDisplayed()
        rule.onNodeWithText("カフェ❤️").performImeAction()
        rule.onNodeWithText("q=カフェ❤️ c=1 s=カフェ❤️ x=0").assertIsDisplayed()
        // ← で打ち消す: 欄を空にして（onChange）、その後で onCancel。
        rule.onNodeWithContentDescription("Cancel search").performClick()
        rule.onNodeWithText("q= c=2 s=カフェ❤️ x=1").assertIsDisplayed()
        rule.onNodeWithText("名前で探す").assertIsDisplayed()
    }

    /** × は文字を消して onChange だけを走らせる（onCancel は走らない）。ほかのアクションが bind を書くと、欄の表示が合う。 */
    @Test
    fun clearButtonAndOutsideWrites() {
        rule.setContent {
            JsonUINavigationHost(root = "home") { _, _ -> JsonUIView(remember { document }) }
        }
        rule.onNodeWithText("名前で探す").performTextInput("抹茶")
        rule.onNodeWithContentDescription("Clear search").performClick()
        rule.onNodeWithText("q= c=2 s= x=0").assertIsDisplayed()
        rule.onNodeWithText("外から書く").performClick()
        rule.onNodeWithText("外の値").assertIsDisplayed()
        rule.onNodeWithText("q=外の値 c=2 s= x=0").assertIsDisplayed()
    }
}
