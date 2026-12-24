package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** `html`（仕様 13.7.1 節）の描き方: 高さは中身に合わせ、画像の枠は書いた大きさで決め、リンクの中の画像を押すと `onLink` を実行する。 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34])
class SduiHtmlViewTest {
    @get:Rule
    val rule = createComposeRule()

    private fun show(html: String, onLink: String = ON_LINK) {
        val document = SduiDocument.parse(
            """
            {"state": {"hit": ""},
             "body": {"type": "scroll", "children": [{"type": "column", "children": [
               {"type": "html", "props": {"text": "$html"}$onLink},
               {"type": "text", "props": {"text": "hit=${'$'}{state.hit}"}}
             ]}]}}
            """.trimIndent(),
        )
        rule.setContent {
            Box(Modifier.width(300.dp)) {
                SduiConfiguration(imageProvider = { image -> Box(Modifier.fillMaxSize().testTag("image-${image.url}")) }) { SduiView(document) }
            }
        }
    }

    private fun bounds(tag: String) = rule.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot()

    @Test
    fun theHeightFollowsTheContentInsideAScroll() {
        show("<h2>見出し</h2><p>一つ目</p><ul><li>項目<ul><li>中</li></ul></li></ul><script>x()</script>")
        assertTrue(isHeading().matches(rule.onNodeWithText("見出し").fetchSemanticsNode()))
        val texts = listOf("見出し", "一つ目", "項目", "中", "hit=").map { rule.onNodeWithText(it).getUnclippedBoundsInRoot() }
        for ((above, below) in texts.zipWithNext()) assertTrue("$above / $below", above.bottom <= below.top)
        // 次の部品は、最後のかたまりのすぐ下に来る（余った高さも、足りない高さも無い）。
        assertEquals(texts[3].bottom.value, texts[4].top.value, 1f)
        // 入れ子の箇条書きは 1 段（20）下げる。
        assertEquals(20f, (texts[3].left - texts[2].left).value, 1f)
    }

    /** 大きい画像は親の幅まで縮め、小さい画像は書いた幅のまま。大きさの無い画像は 3:2。字下げの分は幅から引く。 */
    @Test
    fun imageFramesComeFromTheWrittenSize() {
        show("<img src=big width=600 height=300><img src=small width=100 height=50><img src=plain><blockquote><img src=quoted></blockquote>")
        for ((tag, left, width, height) in listOf(Frame("big", 0f, 300f, 150f), Frame("small", 0f, 100f, 50f), Frame("plain", 0f, 300f, 200f), Frame("quoted", 20f, 280f, 186.7f))) {
            val frame = bounds("image-$tag")
            assertEquals(tag, left, frame.left.value, 1f)
            assertEquals(tag, width, (frame.right - frame.left).value, 1f)
            assertEquals(tag, height, (frame.bottom - frame.top).value, 1f)
        }
    }

    private data class Frame(val tag: String, val left: Float, val width: Float, val height: Float)

    /** 極端な大きさを書いた画像でも落ちない（幅 ÷ 高さは 1/20〜20 に収める）。 */
    @Test
    fun extremeImageSizesDoNotCrash() {
        show("<img src=tall width=300 height=99999><img src=thin width=1 height=99999><img src=flat width=99999 height=1>")
        assertEquals(6000f, bounds("image-tall").let { (it.bottom - it.top).value }, 1f)
        assertEquals(15f, bounds("image-flat").let { (it.bottom - it.top).value }, 1f)
    }

    @Test
    fun aLinkedImageRunsOnLink() {
        show("<a href='https://example.com/a'><img src=a></a>")
        // alt の無いリンクの画像は、URL を名前にする。
        rule.onNodeWithContentDescription("https://example.com/a").performClick()
        rule.onNodeWithText("hit=https://example.com/a").assertExists()
    }

    @Test
    fun aLinkedImageWithoutOnLinkIsNotTappable() {
        show("<a href='https://example.com/a'><img src=a></a>", onLink = "")
        rule.onNodeWithTag("image-a").assertHasNoClickAction()
    }

    private companion object {
        const val ON_LINK = """, "onLink": {"type": "setState", "path": "hit", "value": "${'$'}{link}"}"""
    }
}
