package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.SaverScope
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.click
import androidx.compose.ui.test.doubleClick
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.compose.ui.test.swipeLeft
import io.github.flockstead.sdui.core.component.SduiImageZoom
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * `bind` の無い部品が持つ利用者の操作（めくったページ・払ったカード）は、別の画面から戻っても残る。
 * 画面の履歴・タブと同じ `SaveableStateHolder` の中で、画面を一度外して戻す。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w320dp-h480dp-mdpi")
class SduiKeptStateTest {
    @get:Rule
    val rule = createComposeRule()

    private var shown by mutableStateOf(true)

    private fun show(document: String) {
        val parsed = SduiDocument.parse(document)
        rule.setContent {
            val holder = rememberSaveableStateHolder()
            if (shown) {
                holder.SaveableStateProvider("screen") {
                    SduiConfiguration(imageProvider = { Box(Modifier.fillMaxSize().testTag("image-${it.url}")) }) { SduiView(parsed) }
                }
            }
        }
        rule.waitForIdle()
    }

    private fun leaveAndReturn() {
        shown = false
        rule.waitForIdle()
        shown = true
        rule.waitForIdle()
    }

    private fun pager(props: String) =
        """
        {"version": 1, "state": {"p": 0}, "body": {"type": "column", "props": {"width": "fill"}, "children": [
          {"type": "button", "props": {"title": "go"}, "onTap": {"type": "setState", "path": "p", "value": 1}},
          {"type": "pager", "props": {"items": ["あ", "い", "う"], "height": 200$props},
           "template": {"type": "text", "props": {"text": "${'$'}{item}"}}}
        ]}}
        """

    @Test
    fun aPagerWithoutABindKeepsItsPage() {
        show(pager(""))
        rule.onNode(hasScrollAction()).performTouchInput { swipeLeft() }
        rule.waitForIdle()
        rule.onNodeWithText("い").assertIsDisplayed()
        leaveAndReturn()
        rule.onNodeWithText("い").assertIsDisplayed()
        // 戻った後もめくれる。
        rule.onNode(hasScrollAction()).performTouchInput { swipeLeft() }
        rule.waitForIdle()
        leaveAndReturn()
        rule.onNodeWithText("う").assertIsDisplayed()
    }

    /** `bind` があるときは、保存したページでなく Store の値に従う。 */
    @Test
    fun aPagerWithABindFollowsTheStoreAfterReturning() {
        show(pager(""", "bind": "p""""))
        rule.onNode(hasScrollAction()).performTouchInput { swipeLeft() }
        rule.waitForIdle()
        rule.onNode(hasScrollAction()).performTouchInput { swipeLeft() }
        rule.waitForIdle()
        rule.onNodeWithText("う").assertIsDisplayed()
        rule.onNodeWithText("go").performClick()
        rule.waitForIdle()
        leaveAndReturn()
        rule.onNodeWithText("い").assertIsDisplayed()
    }

    @Test
    fun dismissedCardsWithoutABindStayDismissed() {
        show(
            """
            {"version": 1, "body": {"type": "column", "props": {"width": "fill"}, "children": [
              {"type": "button", "props": {"title": "払う"}, "onTap": {"type": "swipeCard", "target": "deck", "direction": "left"}},
              {"type": "swipeCards", "id": "deck", "props": {"items": ["一枚目"], "height": 200},
               "template": {"type": "text", "props": {"text": "${'$'}{item}"}},
               "empty": {"type": "text", "props": {"text": "おしまい"}}}
            ]}}
            """,
        )
        rule.onNodeWithText("一枚目").assertIsDisplayed()
        rule.onNodeWithText("払う").performClick()
        rule.mainClock.advanceTimeBy(1_000)
        rule.waitForIdle()
        rule.onNodeWithText("おしまい").assertIsDisplayed()
        leaveAndReturn()
        rule.onNodeWithText("おしまい").assertIsDisplayed()
    }

    /** 縦の一覧の行の pager も、窓の外へ流して戻したときに残る。 */
    @Test
    fun aPagerInAListRowKeepsItsPageAfterScrollingAway() {
        show(
            """
            {"version": 1, "body": {"type": "list", "id": "rows", "props": {
              "items": [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19], "width": "fill", "height": "fill"},
              "template": {"type": "column", "props": {"width": "fill"}, "children": [
                {"type": "text", "props": {"text": "行${'$'}{item}", "height": 100}},
                {"type": "pager", "props": {"visible": "${'$'}{item == 0}", "items": ["あ", "い"], "height": 200},
                 "template": {"type": "text", "props": {"text": "${'$'}{item}"}}}
              ]}}}
            """,
        )
        rule.onRoot().performTouchInput { swipe(Offset(280f, 200f), Offset(20f, 200f), 200) }
        rule.waitForIdle()
        rule.onNodeWithText("い").assertIsDisplayed()
        val list = rule.onAllNodes(hasScrollToIndexAction())[0]
        list.performScrollToIndex(19)
        rule.waitForIdle()
        rule.onNodeWithText("行0").assertDoesNotExist()
        list.performScrollToIndex(0)
        rule.waitForIdle()
        rule.onNodeWithText("い").assertIsDisplayed()
    }

    /** 拡大した画像は、離れている間に別の画像に替わっていなければ、拡大したまま。 */
    @Test
    fun aZoomedImageStaysZoomed() {
        show(
            """
            {"version": 1, "body": {"type": "column", "children": [
              {"type": "image", "props": {"url": "photo", "zoomable": true, "width": 200, "height": 100}}
            ]}}
            """,
        )
        val image = rule.onNodeWithTag("image-photo", useUnmergedTree = true)
        image.performTouchInput { doubleClick(center) }
        rule.waitForIdle()
        assertEquals(-150f, image.getUnclippedBoundsInRoot().left.value, 1f)
        leaveAndReturn()
        assertEquals(-150f, image.getUnclippedBoundsInRoot().left.value, 1f)
    }

    /** 拡大していなければ保存せず、拡大していても長い `data:` の URL そのものは保存しない。別の画像には使わない。 */
    @Test
    fun theSavedZoomIsSmallAndBelongsToOneImage() {
        val url = "data:image/png;base64," + "A".repeat(500_000)
        val scope = SaverScope { true }
        val zoomed = SduiImageZoom.of(2.0, 10.0, -5.0)
        val saved = with(zoomSaver(url)) { scope.save(zoomed) }
        assertTrue("長さ ${saved.toString().length}", saved.toString().length < 200)
        assertEquals(zoomed, zoomSaver(url).restore(requireNotNull(saved)))
        assertEquals(SduiImageZoom.IDENTITY, zoomSaver("other").restore(saved))
        assertNull(with(zoomSaver(url)) { scope.save(SduiImageZoom.IDENTITY) })
    }

    /** 選んだ項目の印は絵だけなので、画素で比べる。 */
    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun theSelectedItemOfAChartStaysSelected() {
        show(
            """
            {"version": 1, "body": {"type": "chart", "props": {"variant": "bar", "width": 300, "height": 200, "tooltip": true, "label": "day",
              "items": [{"day": "月", "n": 1}, {"day": "火", "n": 2}, {"day": "水", "n": 3}],
              "series": [{"name": "数", "value": "n"}]}}}
            """,
        )
        val before = pixels()
        rule.onRoot().performTouchInput { click(Offset(160f, 120f)) }
        rule.waitForIdle()
        val selected = pixels()
        assertFalse("押しても絵が変わらない", before.contentEquals(selected))
        leaveAndReturn()
        assertTrue("戻ると選んだ項目が消えた", selected.contentEquals(pixels()))
    }

    private fun pixels(): IntArray {
        val image = rule.onRoot().captureToImage().asAndroidBitmap()
        return IntArray(image.width * image.height).also { image.getPixels(it, 0, image.width, 0, 0, image.width, image.height) }
    }
}
