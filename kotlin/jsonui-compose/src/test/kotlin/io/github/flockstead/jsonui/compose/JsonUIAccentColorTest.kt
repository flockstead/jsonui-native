package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 色を書かない部品が、アプリが渡した強調の色（[LocalJsonUIAccentColor]）で描かれること。渡さなければ Material 3 の既定の紫のまま、
 * JSON の `color` があればそちらが勝つ。絵の画素を読んで、その色の画素があるかを見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class JsonUIAccentColorTest {
    @get:Rule
    val rule = createComposeRule()

    /** [node] を白い地に描き、[colors] のそれぞれとちょうど同じ画素の数を返す。[accent] があれば強調の色として渡す。 */
    private fun pixels(node: String, accent: Color?, colors: List<Color>): List<Int> {
        val document = JsonUIDocument.parse(
            """
            {"version": 1, "body": {"type": "column", "props": {"width": "fill", "height": "fill", "background": "#FFFFFF"}, "children": [$node]}}
            """,
        )
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f), LocalJsonUIAccentColor provides (accent ?: Color.Unspecified)) {
                Box(Modifier.size(200.dp, 200.dp)) { JsonUIView(document) }
            }
        }
        rule.waitForIdle()
        val image = rule.onRoot().captureToImage().asAndroidBitmap()
        return colors.map { color ->
            val target = color.toArgb()
            var count = 0
            for (y in 0 until image.height) {
                for (x in 0 until image.width) {
                    if (image.getPixel(x, y) == target) count++
                }
            }
            count
        }
    }

    private val ring = """{"type": "progress", "props": {"shape": "circle", "value": 1}}"""
    private val accent = Color(0xFFFF0000)
    private val baseline = Color(0xFF6750A4)

    @Test
    fun anUncoloredProgressUsesTheAccentColor() {
        val (red, purple) = pixels(ring, accent, listOf(accent, baseline))
        assertTrue(red > 0)
        assertEquals(0, purple)
    }

    @Test
    fun anUncoloredProgressKeepsTheBaselineWithoutAnAccent() {
        val (red, purple) = pixels(ring, null, listOf(accent, baseline))
        assertEquals(0, red)
        assertTrue(purple > 0)
    }

    @Test
    fun theColorInTheJsonWinsOverTheAccent() {
        val node = """{"type": "progress", "props": {"shape": "circle", "value": 1, "color": "#0000FF"}}"""
        val (red, blue) = pixels(node, accent, listOf(accent, Color(0xFF0000FF)))
        assertEquals(0, red)
        assertTrue(blue > 0)
    }
}
