package io.github.flockstead.jsonui.compose.navigation

import androidx.activity.ComponentActivity
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import io.github.flockstead.jsonui.compose.JsonUIView
import io.github.flockstead.jsonui.core.document.JsonUIAppDocument
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 骨格の `navigationBar` の `tint`（バーのボタンの色）と `title`（題の文字の色。仕様 18 節、#1621）。[JsonUITabHost] の中の
 * [JsonUITopAppBar] が使う。書かなければ今までどおりテーマの背景の上の色。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class JsonUIAppBarContentTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private val screen = JsonUIDocument.parse(
        """
        {"navigation": {"title": "■■■", "actions": [{"id": "fav", "label": "お気に入り", "icon": "heart.fill", "onTap": []}]},
         "body": {"type": "text", "props": {"text": "本文"}}}
        """.trimIndent(),
    )

    private fun show(navigationBar: String?) {
        val bar = navigationBar?.let { ""","navigationBar": $it""" }.orEmpty()
        val app = JsonUIAppDocument.parse("""{"version": 1$bar, "tabs": [{"id": "a", "label": "TabA", "icon": "house", "route": "a"}]}""")
        rule.setContent { JsonUITabHost(app) { _, _ -> JsonUIView(remember { screen }) } }
        rule.waitForIdle()
    }

    /** 絵の中に、ほぼその色の画素があるか（文字・アイコンの縁は地と混ざるので、塗りの真ん中の画素を探す）。 */
    private fun hasColor(pixels: IntArray, color: Int): Boolean = pixels.any { near(it, color) }

    private fun near(a: Int, b: Int): Boolean = (0..2).all { shift ->
        val x = (a shr (shift * 8)) and 0xFF
        val y = (b shr (shift * 8)) and 0xFF
        kotlin.math.abs(x - y) <= 8
    } && (a ushr 24) == 0xFF

    private fun pixels(of: androidx.compose.ui.test.SemanticsNodeInteraction): IntArray {
        val image = of.captureToImage().asAndroidBitmap()
        return IntArray(image.width * image.height).also { image.getPixels(it, 0, image.width, 0, 0, image.width, image.height) }
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun tintColorsTheButtonsAndTitleColorsTheTitle() {
        show("""{"tint": "#E53935", "title": "#1E88E5"}""")
        val icon = pixels(rule.onNodeWithContentDescription("お気に入り"))
        assertTrue("ボタンのアイコンが tint の色", hasColor(icon, 0xFFE53935.toInt()))
        assertFalse("ボタンのアイコンは title の色でない", hasColor(icon, 0xFF1E88E5.toInt()))
        val title = pixels(rule.onNodeWithText("■■■"))
        assertTrue("題が title の色", hasColor(title, 0xFF1E88E5.toInt()))
        assertFalse("題は tint の色でない", hasColor(title, 0xFFE53935.toInt()))
    }

    /** 書かなければ今までどおり（テーマの背景の上の色）。 */
    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun withoutColorsTheBarKeepsTheThemeColor() {
        show(null)
        val icon = pixels(rule.onNodeWithContentDescription("お気に入り"))
        assertFalse(hasColor(icon, 0xFFE53935.toInt()))
        assertFalse(hasColor(pixels(rule.onNodeWithText("■■■")), 0xFF1E88E5.toInt()))
    }

    /** 色は、渡した色 → 骨格の `navigationBar` → テーマの背景の上の色の順で決める。 */
    @Test
    fun contentColorOrder() {
        assertEquals(Color.Red, topAppBarContent(Color.Red, Color.Green, Color.Blue))
        assertEquals(Color.Green, topAppBarContent(Color.Unspecified, Color.Green, Color.Blue))
        assertEquals(Color.Blue, topAppBarContent(Color.Unspecified, Color.Unspecified, Color.Blue))
    }
}
