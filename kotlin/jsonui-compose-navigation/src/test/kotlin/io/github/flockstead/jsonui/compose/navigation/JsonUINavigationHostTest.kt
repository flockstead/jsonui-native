package io.github.flockstead.jsonui.compose.navigation

import androidx.compose.runtime.remember
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import io.github.flockstead.jsonui.compose.JsonUIConfiguration
import io.github.flockstead.jsonui.compose.JsonUIView
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIActionHandler
import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.document.JsonUIAction
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** ライブラリ標準の画面の遷移（仕様 1.5 節）。履歴の規則はコアの表で確かめるので、ここではつなぎ方を見る。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class JsonUINavigationHostTest {
    @get:Rule
    val rule = createComposeRule()

    /** シートの中の画面（下の画面とボタンの名前がぶつからないように、別の名前にする）。 */
    private fun sheetDocument(route: String): JsonUIDocument = JsonUIDocument.parse(
        """
        {"navigation": {"title": "シート $route"},
         "body": {"type": "column", "children": [
           {"type": "button", "props": {"title": "push in $route"}, "onTap": {"type": "navigate", "route": "中"}},
           {"type": "button", "props": {"title": "back in $route"}, "onTap": {"type": "back"}}
         ]}}
        """.trimIndent(),
    )

    /** route ごとの画面。押すと navigate・back を送るボタンと、params を出す文字。 */
    private fun document(route: String): JsonUIDocument = JsonUIDocument.parse(
        """
        {"navigation": {"title": "画面 $route"},
         "body": {"type": "column", "children": [
           {"type": "text", "props": {"text": "params=${'$'}{env.params}"}},
           {"type": "button", "props": {"title": "push"}, "onTap": {"type": "navigate", "route": "next", "params": {"from": "$route"}}},
           {"type": "button", "props": {"title": "modal"}, "onTap": {"type": "navigate", "route": "sheet", "presentation": "modal"}},
           {"type": "button", "props": {"title": "bottom sheet"}, "onTap": {"type": "navigate", "route": "絞り込み", "presentation": "sheet", "detents": ["large"]}},
           {"type": "button", "props": {"title": "outside"}, "onTap": {"type": "navigate", "route": "https://example.com"}},
           {"type": "button", "props": {"title": "back"}, "onTap": {"type": "back"}}
         ]}}
        """.trimIndent(),
    )

    @Test
    fun navigatesWithTheStandardBar() {
        val forwarded = mutableListOf<String>()
        val outer = JsonUIActionHandler { action ->
            forwarded += action.typeName + ((action as? JsonUIAction.Navigate)?.route?.stringValue?.let { " $it" } ?: "")
            JsonUIActionResult.Handled()
        }
        rule.setContent {
            JsonUIConfiguration(actionHandler = outer) {
                JsonUINavigationHost(root = "home", canOpen = { !it.startsWith("https:") }) { entry, _ ->
                    val screen = remember(entry.id) { if (entry.route == "絞り込み" || entry.route == "中") sheetDocument(entry.route) else document(entry.route) }
                    JsonUIView(screen, env = JsonValue.Object(mapOf("params" to entry.params)))
                }
            }
        }
        rule.onNodeWithText("画面 home").assertExists()
        rule.onNodeWithContentDescription("Back").assertDoesNotExist()

        // 積むと ← が出て、params が次の画面に届く。
        rule.onNodeWithText("push").performClick()
        rule.onNodeWithText("画面 next").assertExists()
        rule.onNodeWithText("""params={"from":"home"}""").assertExists()
        rule.onNodeWithContentDescription("Back").performClick()
        rule.onNodeWithText("画面 home").assertExists()
        rule.onNodeWithText("画面 next").assertDoesNotExist()

        // モーダルは × で閉じる。JSON の back でも戻る。
        rule.onNodeWithText("modal").performClick()
        rule.onNodeWithText("画面 sheet").assertExists()
        rule.onNodeWithContentDescription("Close").performClick()
        rule.onNodeWithText("画面 home").assertExists()
        rule.onNodeWithText("画面 sheet").assertDoesNotExist()
        rule.onNodeWithText("push").performClick()
        rule.onNodeWithText("back").performClick()
        rule.onNodeWithText("画面 home").assertExists()

        // シートは ModalBottomSheet の中に出す。中で積んだ画面は ← で戻り、シートの最初の画面の × で、シートごと閉じる。
        rule.onNodeWithText("bottom sheet").performClick()
        rule.onNodeWithText("シート 絞り込み").assertExists()
        rule.onNodeWithText("push in 絞り込み").tapInSheet()
        rule.onNodeWithText("シート 中").assertExists()
        rule.onNodeWithText("back in 中").tapInSheet()
        rule.onNodeWithText("シート 中").assertDoesNotExist()
        rule.onNodeWithText("push in 絞り込み").tapInSheet()
        rule.onNodeWithContentDescription("Back").tapInSheet()
        rule.onNodeWithText("シート 中").assertDoesNotExist()
        rule.onNodeWithContentDescription("Close").tapInSheet()
        rule.onNodeWithText("シート 絞り込み").assertDoesNotExist()
        rule.onNodeWithText("画面 home").assertExists()
        // JSON の back でもシートを閉じる（閉じるアニメーションの後に消える）。
        rule.onNodeWithText("bottom sheet").performClick()
        rule.onNodeWithText("back in 絞り込み").tapInSheet()
        rule.onNodeWithText("シート 絞り込み").assertDoesNotExist()

        // 開かない route と、最初の画面での back は外側のハンドラへ。
        rule.onNodeWithText("outside").performClick()
        rule.onNodeWithText("back").performClick()
        rule.runOnIdle { assertEquals(listOf("navigate https://example.com", "back"), forwarded) }
    }

    /**
     * シートの中のボタンを押す。Robolectric では、Material 3 の ModalBottomSheet のウィンドウに performClick の
     * タッチが届かない（素の ModalBottomSheet に Button だけを置いても押せない）ので、押したときの動作を直接呼ぶ。
     */
    private fun SemanticsNodeInteraction.tapInSheet(): SemanticsNodeInteraction = performSemanticsAction(SemanticsActions.OnClick)
}
