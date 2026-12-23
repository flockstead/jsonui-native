package io.github.flockstead.jsonui.compose

import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isSelected
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `picker`（仕様 13.1 節）。選び方の判定はコアの表（`inputs/values.json` の `selected`・`select`）で確かめるので、
 * ここではレンダラが選んでいる文字を出し、選ばれた値を書いて `onChange` を実行することを見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIPickerTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = JsonUIDocument.parse(
        """{"state": {"size": null, "changes": 0}, "body": {"type": "column", "children": [
          {"type": "picker", "props": {"bind": "size", "placeholder": "サイズを選ぶ",
            "options": [{"value": "s", "label": "S"}, {"value": "l", "label": "L（大きめ）👕"}]},
           "onChange": {"type": "setState", "path": "changes", "value": "${'$'}{state.changes + 1}"}},
          {"type": "text", "props": {"text": "size=${'$'}{state.size} changes=${'$'}{state.changes}"}}
        ]}}""",
    )

    /** 何も選んでいなければ placeholder を出し、選ぶと値を書いて onChange を実行する。同じ値を選び直しても書かない。 */
    @Test
    fun choosingAnOptionWritesItsValueOnce() {
        val issues = mutableListOf<JsonUIIssue>()
        rule.setContent {
            JsonUIConfiguration(issueReporter = { issues += it }) { JsonUIView(document) }
        }
        rule.onNodeWithText("サイズを選ぶ").performClick()
        rule.onNodeWithText("L（大きめ）👕").performClick()
        rule.onNodeWithText("size=l changes=1").assertExists()
        rule.onNodeWithText("サイズを選ぶ").assertDoesNotExist()

        // 開くと、選んでいる文字と一覧の項目の 2 つが出る。選んでいるものに印を付け、選び直しても書かない。
        rule.onNodeWithText("L（大きめ）👕").performClick()
        assertEquals(2, rule.onAllNodes(hasText("L（大きめ）👕")).fetchSemanticsNodes().size)
        rule.onNodeWithText("✓").assertExists()
        rule.onNode(hasText("L（大きめ）👕") and isSelected()).performClick()
        rule.onNodeWithText("size=l changes=1").assertExists()
        assertEquals(1, rule.onAllNodes(hasText("L（大きめ）👕")).fetchSemanticsNodes().size)
        rule.waitForIdle()
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    /** disabled なら押しても一覧を出さない。 */
    @Test
    fun aDisabledPickerDoesNotOpen() {
        val disabled = JsonUIDocument.parse(
            """{"state": {"size": "s"}, "body": {"type": "picker",
              "props": {"bind": "size", "disabled": true, "options": [{"value": "s", "label": "S"}, {"value": "l", "label": "L"}]}}}""",
        )
        rule.setContent { JsonUIView(disabled) }
        rule.onNodeWithText("S").performClick()
        rule.onNodeWithText("L").assertDoesNotExist()
    }
}
