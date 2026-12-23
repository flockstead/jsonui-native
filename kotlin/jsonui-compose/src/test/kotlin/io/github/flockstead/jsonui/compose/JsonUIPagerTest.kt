package io.github.flockstead.jsonui.compose

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTopPositionInRootIsEqualTo
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.unit.dp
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

/** `pager`（仕様 14.3 節）: `bind` の値のページを出し、めくって止まったら書いてから `onChange`、`setState` ではそのページへ動く。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w320dp-h480dp-mdpi")
class JsonUIPagerTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = JsonUIDocument.parse(
        """
        {"version": 1, "state": {"p": 1}, "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
          {"type": "text", "props": {"text": "page:${'$'}{state.p}"}},
          {"type": "button", "props": {"title": "go"}, "onTap": {"type": "setState", "path": "p", "value": 0}},
          {"type": "pager", "props": {"items": ["あ", "い", "う"], "bind": "p", "height": 200},
           "template": {"type": "text", "props": {"text": "${'$'}{item}"}},
           "onChange": {"type": "track", "name": "changed", "params": {"page": "${'$'}{state.p}"}}}
        ]}}
        """,
    )

    @Test
    fun followsTheBoundPageAndWritesWhenSwiped() {
        val tracked = mutableListOf<JsonValue>()
        rule.setContent {
            JsonUIConfiguration(
                actionHandler = JsonUIActionHandler { action ->
                    (action as? JsonUIAction.Track)?.let { tracked += it.params }
                    JsonUIActionResult.Handled()
                },
            ) {
                JsonUIView(document)
            }
        }
        rule.waitForIdle()
        // 初めは bind の値（1）のページ。
        rule.onNodeWithText("い").assertIsDisplayed()
        rule.onNodeWithText("page:1").assertIsDisplayed()

        // めくって止まったら、番号を書いてから onChange（書いた後の値を読む）。
        rule.onNode(hasScrollAction()).performTouchInput { swipeLeft() }
        rule.waitForIdle()
        rule.onNodeWithText("page:2").assertIsDisplayed()
        rule.onNodeWithText("う").assertIsDisplayed()
        assertEquals(listOf<JsonValue>(JsonValue.Object(mapOf("page" to JsonValue.Number(2.0)))), tracked)

        // setState で値が変わったら、そのページへ動く（onChange は実行しない）。
        rule.onNodeWithText("go").performClick()
        rule.waitForIdle()
        rule.onNodeWithText("page:0").assertIsDisplayed()
        rule.onNodeWithText("あ").assertIsDisplayed()
        assertEquals(1, tracked.size)
    }

    /** 縦の scroll の中で高さを aspectRatio で決めた pager は、幅と比の大きさで出て、めくれる（#1752）。 */
    @Test
    fun anAspectRatioGivesThePagerItsHeightInsideAVerticalScroll() {
        val ratio = JsonUIDocument.parse(
            """
            {"version": 1, "state": {"p": 0}, "body": {"type": "scroll", "props": {"width": "fill", "height": "fill"}, "children": [
              {"type": "column", "props": {"width": "fill"}, "children": [
                {"type": "pager", "props": {"items": ["あ", "い"], "bind": "p", "aspectRatio": 2},
                 "template": {"type": "text", "props": {"text": "${'$'}{item}", "width": "fill", "height": "fill"}}},
                {"type": "text", "props": {"text": "page:${'$'}{state.p}"}}
              ]}
            ]}}
            """,
        )
        rule.setContent { JsonUIView(ratio) }
        rule.waitForIdle()
        rule.onNodeWithText("あ").assertIsDisplayed()
        rule.onNodeWithText("page:0").assertTopPositionInRootIsEqualTo(160.dp)
        // 外の scroll と pager の 2 つがスクロールできるので、pager の真ん中の高さを画面の座標で払う。
        rule.onRoot().performTouchInput { swipe(Offset(280f, 80f), Offset(40f, 80f), 200) }
        rule.waitForIdle()
        rule.onNodeWithText("い").assertIsDisplayed()
        rule.onNodeWithText("page:1").assertIsDisplayed()
    }

    /** 範囲外の値は最後のページを描き、めくらない限り書き戻さない。めくると書いて onChange。 */
    @Test
    fun anOutOfRangeValueIsNotWrittenBackUntilSwiped() {
        val tracked = mutableListOf<JsonValue>()
        rule.setContent {
            JsonUIConfiguration(actionHandler = trackInto(tracked)) { JsonUIView(pagerDocument(state = "{\"p\": 5}", bind = "\"p\"")) }
        }
        rule.waitForIdle()
        rule.onNodeWithText("う").assertIsDisplayed()
        rule.onNodeWithText("page:5").assertIsDisplayed()
        assertEquals(0, tracked.size)
        rule.onNode(hasScrollAction()).performTouchInput { swipeRight() }
        rule.waitForIdle()
        rule.onNodeWithText("page:1").assertIsDisplayed()
        assertEquals(1, tracked.size)
    }

    /** bind が無ければ、めくっても書かず onChange も実行しない（ページは描き直しで 0 に戻らない）。 */
    @Test
    fun withoutBindSwipingWritesNothing() {
        val tracked = mutableListOf<JsonValue>()
        rule.setContent {
            JsonUIConfiguration(actionHandler = trackInto(tracked)) { JsonUIView(pagerDocument(state = "{\"p\": 1}", bind = "null")) }
        }
        rule.waitForIdle()
        rule.onNodeWithText("あ").assertIsDisplayed()
        rule.onNode(hasScrollAction()).performTouchInput { swipeLeft() }
        rule.waitForIdle()
        rule.onNodeWithText("い").assertIsDisplayed()
        rule.onNodeWithText("page:1").assertIsDisplayed()
        assertEquals(0, tracked.size)
        // 描き直し（state の変化）でも、めくったページのまま。
        rule.onNodeWithText("go").performClick()
        rule.waitForIdle()
        rule.onNodeWithText("page:0").assertIsDisplayed()
        rule.onNodeWithText("い").assertIsDisplayed()
    }

    private fun trackInto(tracked: MutableList<JsonValue>) = JsonUIActionHandler { action ->
        (action as? JsonUIAction.Track)?.let { tracked += it.params }
        JsonUIActionResult.Handled()
    }

    /** 項目「あ・い・う」の pager と、state.p を出す文字・p を 0 にするボタン。 */
    private fun pagerDocument(state: String, bind: String) = JsonUIDocument.parse(
        """
        {"version": 1, "state": $state, "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
          {"type": "text", "props": {"text": "page:${'$'}{state.p}"}},
          {"type": "button", "props": {"title": "go"}, "onTap": {"type": "setState", "path": "p", "value": 0}},
          {"type": "pager", "props": {"items": ["あ", "い", "う"], "bind": $bind, "height": 200},
           "template": {"type": "text", "props": {"text": "${'$'}{item}"}},
           "onChange": {"type": "track", "name": "changed"}}
        ]}}
        """,
    )
}
