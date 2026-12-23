package io.github.flockstead.jsonui.compose.navigation

import androidx.compose.runtime.remember
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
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

/**
 * 描いた画面が、開いた画面から返った結果で `onResult` を 1 回だけ走らせる（仕様 1.5 節）。描き直しで 2 回走らず、← では走らない。
 * Swift の `JsonUINavigationResultRenderTests` と同じことを見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class JsonUINavigationResultRenderTest {
    @get:Rule
    val rule = createComposeRule()

    private val home = JsonUIDocument.parse(
        """
        {"state": {"n": 0},
         "body": {"type": "column", "children": [
           {"type": "text", "props": {"text": "n=${'$'}{state.n}"}},
           {"type": "button", "props": {"title": "pick"}, "onTap": {"type": "navigate", "route": "住所",
             "onResult": {"type": "custom", "name": "picked", "params": {"value": "${'$'}{result}"}}}},
           {"type": "button", "props": {"title": "redraw"}, "onTap": {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}}
         ]}}
        """.trimIndent(),
    )

    private val picker = JsonUIDocument.parse(
        """
        {"navigation": {"title": "住所を選ぶ"},
         "body": {"type": "button", "props": {"title": "choose"}, "onTap": {"type": "back", "result": "が❤️"}}}
        """.trimIndent(),
    )

    @Test
    fun runsOnResultOnceOnTheOpener() {
        val picked = mutableListOf<JsonValue>()
        val handler = JsonUIActionHandler { action ->
            if (action is JsonUIAction.Custom && action.name == "picked") picked += action.params
            JsonUIActionResult.Handled()
        }
        rule.setContent {
            JsonUIConfiguration(actionHandler = handler) {
                JsonUINavigationHost(root = "home") { entry, _ ->
                    val screen = remember(entry.id) { if (entry.route == "home") home else picker }
                    JsonUIView(screen)
                }
            }
        }
        rule.onNodeWithText("pick").performClick()
        rule.onNodeWithText("choose").performClick()
        rule.onNodeWithText("n=0").assertExists()
        val expected = JsonValue.Object(mapOf("value" to JsonValue.Str("が❤️")))
        rule.runOnIdle { assertEquals(listOf(expected), picked) }

        // 描き直しても 2 回は走らない。
        rule.onNodeWithText("redraw").performClick()
        rule.onNodeWithText("n=1").assertExists()
        rule.runOnIdle { assertEquals(listOf(expected), picked) }

        // 値を返さずに ← で戻ったときは走らない。
        rule.onNodeWithText("pick").performClick()
        rule.onNodeWithText("住所を選ぶ").assertExists()
        rule.onNodeWithContentDescription("Back").performClick()
        rule.onNodeWithText("n=1").assertExists()
        rule.runOnIdle { assertEquals(listOf(expected), picked) }
    }
}
