package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.doubleClick
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeLeft
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** `zoomable` の `image`（仕様 13 節）。ダブルタップで 2.5 倍になり、押す操作は拡大に使う（onTap は走らず、外にも届かない）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIZoomableTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = JsonUIDocument.parse(
        """
        {"state": {"log": ""},
         "body": {"type": "column",
          "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'outer;'}"},
          "children": [
           {"type": "image", "props": {"url": "zoom", "zoomable": true, "width": 200, "height": 100, "accessibilityLabel": "拡大できる写真"},
            "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'zoomTap;'}"}},
           {"type": "image", "props": {"url": "plain", "width": 200, "height": 100},
            "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'plainTap;'}"}},
           {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}
         ]}}
        """.trimIndent(),
    )

    private fun show() {
        rule.setContent {
            JsonUIConfiguration(imageProvider = { image -> Box(Modifier.fillMaxSize().testTag("image-${image.url}")) }) {
                JsonUIView(document)
            }
        }
    }

    @Test
    fun doubleTapZoomsAndTapsDoNotRunOnTap() {
        show()
        // accessibilityLabel の枠に読み上げがまとまるので、中の絵はまとめる前の木で探す。
        val zoomed = rule.onNodeWithTag("image-zoom", useUnmergedTree = true)
        val left = zoomed.getUnclippedBoundsInRoot().left.value
        // 押す操作は拡大に使うので、zoomable の image の枠は押せず（onTap は走らない）、外の column の onTap にも届かない。
        rule.onNodeWithContentDescription("拡大できる写真", useUnmergedTree = true).assert(SemanticsMatcher.keyNotDefined(SemanticsActions.OnClick))
        zoomed.performClick()
        rule.mainClock.advanceTimeBy(1_000)
        rule.onNodeWithText("log=").assertExists()
        // 真ん中でダブルタップすると 2.5 倍: 幅 200 の絵の左端は 100 − 2.5 × 100 = −150 だけ動く（大きさは層の変換で、位置に出る）。
        zoomed.performTouchInput { doubleClick(center) }
        rule.waitForIdle()
        assertEquals(left - 150f, zoomed.getUnclippedBoundsInRoot().left.value, 1f)
        // もう一度ダブルタップすると元の大きさに戻る。
        zoomed.performTouchInput { doubleClick(center) }
        rule.waitForIdle()
        assertEquals(left, zoomed.getUnclippedBoundsInRoot().left.value, 1f)
        rule.onNodeWithText("log=").assertExists()
        // zoomable でない image は今までどおり押せる。
        rule.onNodeWithTag("image-plain", useUnmergedTree = true).performClick()
        rule.onNodeWithText("log=plainTap;").assertExists()
    }

    /** 元の大きさなら pager の横のめくりはそのまま効き、拡大している間はめくらずにずらす。 */
    @Test
    fun pagerPagesOnlyWhileNotZoomed() {
        val pager = JsonUIDocument.parse(
            """
            {"state": {"page": 0},
             "body": {"type": "column", "children": [
               {"type": "pager", "props": {"items": ["a", "b", "c"], "bind": "page", "width": 300, "height": 200},
                "template": {"type": "image", "props": {"url": "${'$'}{item}", "zoomable": true, "width": "fill", "height": "fill"}}},
               {"type": "text", "props": {"text": "page=${'$'}{state.page}"}}
             ]}}
            """.trimIndent(),
        )
        rule.setContent {
            JsonUIConfiguration(imageProvider = { image -> Box(Modifier.fillMaxSize().testTag("image-${image.url}")) }) {
                JsonUIView(pager)
            }
        }
        rule.onNodeWithTag("image-a").performTouchInput { swipeLeft() }
        rule.waitForIdle()
        rule.onNodeWithText("page=1").assertExists()
        val image = rule.onNodeWithTag("image-b")
        image.performTouchInput { doubleClick(center) }
        rule.waitForIdle()
        val left = image.getUnclippedBoundsInRoot().left.value
        image.performTouchInput { swipeLeft() }
        rule.waitForIdle()
        // 拡大している間はめくらず、絵をずらす（左へずらすと左端が左へ動く）。
        rule.onNodeWithText("page=1").assertExists()
        assertTrue(image.getUnclippedBoundsInRoot().left.value < left)
    }
}
