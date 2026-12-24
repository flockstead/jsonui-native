package io.github.flockstead.sdui.compose

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performSemanticsAction
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 1 つの要素にまとめた行（`reorder`・`swipeActions`）の中の文字のリンクを、読み上げから開けるか（仕様 13 節）。
 * Compose はリンクを、まとめた木の中でも別の要素のまま残す（iOS は操作の一覧に載せる）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiGroupedLinksTest {
    @get:Rule
    val rule = createComposeRule()

    private fun check(list: String, row: String) {
        val document = SduiDocument.parse(
            """
            {"state": {"rows": [{"id": "a"}], "log": ""}, "body": {"type": "column", "children": [
              {"type": "list", "props": {"items": "§{state.rows}", "key": "id", $list "width": 320, "height": 300},
               "template": {"type": "column", $row "children": [
                 {"type": "text", "props": {"spans": [{"text": "続けると"}, {"text": "利用規約", "link": "terms"}]},
                  "onLink": {"type": "setState", "path": "log", "value": "§{state.log}§{link}§{item.id};"}},
                 {"type": "html", "props": {"text": "<a href='https://example.com/'>こちら</a>"},
                  "onLink": {"type": "setState", "path": "log", "value": "§{state.log}§{link};"}}]}},
              {"type": "text", "props": {"text": "log=§{state.log}"}}]}}
            """.trimIndent().replace('§', '$'),
        )
        rule.setContent { SduiView(document) }
        rule.waitForIdle()
        val links = rule.onAllNodes(
            SemanticsMatcher.keyIsDefined(SemanticsActions.OnClick) and hasAnyAncestor(SemanticsMatcher.keyIsDefined(SemanticsActions.CustomActions)),
        )
        assertEquals(2, links.fetchSemanticsNodes().size)
        for (i in 0..1) links[i].performSemanticsAction(SemanticsActions.OnClick)
        rule.waitForIdle()
        rule.onNodeWithText("log=termsa;https://example.com/;").assertExists()
    }

    @Test
    fun linksInAReorderableRowStaySeparate() =
        check(""""reorder": {"bind": "rows", "moveUpLabel": "上へ", "moveDownLabel": "下へ"},""", """"swipeActions": {"trailing": [{"label": "消す", "onTap": []}]},""")

    @Test
    fun linksInASwipeableRowStaySeparate() = check("", """"swipeActions": {"trailing": [{"label": "消す", "onTap": []}]},""")
}
