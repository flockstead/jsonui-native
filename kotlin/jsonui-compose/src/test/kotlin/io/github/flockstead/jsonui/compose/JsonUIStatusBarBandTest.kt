package io.github.flockstead.jsonui.compose

import android.graphics.Bitmap
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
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
import kotlin.math.abs

/**
 * 上のバーを隠した画面の状態バーの帯（仕様 1.4 節。#370）。ホストが [JsonUISafeArea.extendsRootBackground] で渡した帯を、
 * ルートの背景で塗り、`ignoresSafeArea: top` のノードは帯まで広げる。密度 1 で描くので px = dp。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w480dp-h800dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class JsonUIStatusBarBandTest {
    @get:Rule
    val rule = createComposeRule()

    private var image: Bitmap? = null

    /** [nested] なら、外の `JsonUIView` の中の部品として描いたものとして描く（入れ子は帯を塗らない）。 */
    private fun show(body: String, safeArea: JsonUISafeArea, nested: Boolean = false) {
        val document = JsonUIDocument.parse("""{"version": 1, "body": $body}""")
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f), LocalJsonUISafeArea provides safeArea) {
                // ホストの背景（白）。
                Box(Modifier.size(100.dp, 100.dp).background(Color.White)) {
                    if (nested) {
                        // 外の画面が帯の分を空けた所に置く（広げれば、その上の白い所に塗る）。
                        CompositionLocalProvider(LocalJsonUIKeyboardFields provides JsonUIKeyboardFields()) {
                            Box(Modifier.padding(top = 20.dp)) { JsonUIView(document) }
                        }
                    } else {
                        JsonUIView(document)
                    }
                }
            }
        }
        rule.waitForIdle()
        image = rule.onRoot().captureToImage().asAndroidBitmap()
    }

    private fun pixel(x: Int, y: Int): Int = image?.getPixel(x, y) ?: error("not shown")

    /** 帯はルートの背景の色で塗り、ルートの子は帯の下から置く。 */
    @Test
    fun bandTakesTheRootBackground() {
        show(
            """{"type": "column", "props": {"width": "fill", "height": "fill", "background": "#0000FF"}, "children": [
                 {"type": "stack", "props": {"width": "fill", "height": 10, "background": "#FF0000"}}
               ]}""",
            JsonUISafeArea(top = 20.dp, extendsRootBackground = true),
        )
        assertEquals(0xFF0000FF.toInt(), pixel(50, 5))
        assertEquals(0xFF0000FF.toInt(), pixel(50, 19))
        assertEquals(0xFFFF0000.toInt(), pixel(50, 20))
        assertEquals(0xFFFF0000.toInt(), pixel(50, 29))
        assertEquals(0xFF0000FF.toInt(), pixel(50, 30))
    }

    /** 透かしたバーの画面（`extendsRootBackground` が偽）は、今までどおり帯を塗らない。 */
    @Test
    fun overlayKeepsTheHostBackground() {
        show(
            """{"type": "column", "props": {"width": "fill", "height": "fill", "background": "#0000FF"}}""",
            JsonUISafeArea(top = 20.dp),
        )
        assertEquals(0xFFFFFFFF.toInt(), pixel(50, 5))
        assertEquals(0xFF0000FF.toInt(), pixel(50, 25))
    }

    /** 帯に掛けるグラデーションは、帯とルートの枠を 1 つの範囲にする（上の端が最初の色）。 */
    @Test
    fun gradientSpansTheBandAndTheRoot() {
        show(
            """{"type": "column", "props": {"width": "fill", "height": "fill",
                 "background": {"linear": {"colors": ["#FF0000", "#0000FF"], "from": "top", "to": "bottom"}}}}""",
            JsonUISafeArea(top = 20.dp, extendsRootBackground = true),
        )
        val red = { y: Int -> (pixel(50, y) shr 16) and 0xFF }
        // 上の端は最初の色、下の端はほぼ最後の色。帯とルートの枠の境目で色が飛ばない（1 つの範囲で掛けている）。
        assertTrue(red(0) > 240)
        assertTrue(red(99) < 15)
        assertTrue(abs(red(19) - red(20)) <= 4)
    }

    /** ルートに背景が無ければ帯は塗らない。子の背景は広げない（ルートだけ）。 */
    @Test
    fun onlyTheRootBackgroundExtends() {
        show(
            """{"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
                 {"type": "stack", "props": {"width": "fill", "height": 10, "background": "#FF0000"}}
               ]}""",
            JsonUISafeArea(top = 20.dp, extendsRootBackground = true),
        )
        assertEquals(0xFFFFFFFF.toInt(), pixel(50, 5))
        assertEquals(0xFFFF0000.toInt(), pixel(50, 25))
    }

    /** `ignoresSafeArea: top` のノードは、帯の裏まで広がる。 */
    @Test
    fun ignoresSafeAreaReachesTheTop() {
        show(
            """{"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
                 {"type": "stack", "props": {"width": "fill", "height": "fill", "background": "#FF0000", "ignoresSafeArea": "top"}}
               ]}""",
            JsonUISafeArea(top = 20.dp, extendsRootBackground = true),
        )
        assertEquals(0xFFFF0000.toInt(), pixel(50, 0))
        assertEquals(0xFFFF0000.toInt(), pixel(50, 99))
    }

    /** ルートに `ignoresSafeArea: top` があれば、枠ごと上端まで広がる（背景を二重に広げない）。 */
    @Test
    fun rootIgnoringTheSafeAreaFillsFromTheTop() {
        show(
            """{"type": "column", "props": {"width": "fill", "height": "fill", "background": "#0000FF", "ignoresSafeArea": "top"}}""",
            JsonUISafeArea(top = 20.dp, extendsRootBackground = true),
        )
        assertEquals(0xFF0000FF.toInt(), pixel(50, 0))
        assertEquals(0xFF0000FF.toInt(), pixel(50, 99))
    }

    /** 角丸・opacity のルートは帯を塗らない（両 OS とも。仕様 1.4 節）。 */
    @Test
    fun clippedRootDoesNotPaintTheBand() {
        show(
            """{"type": "column", "props": {"width": "fill", "height": "fill", "background": "#0000FF", "cornerRadius": 4}}""",
            JsonUISafeArea(top = 20.dp, extendsRootBackground = true),
        )
        assertEquals(0xFFFFFFFF.toInt(), pixel(50, 5))
        assertEquals(0xFF0000FF.toInt(), pixel(50, 50))
    }

    /** 入れ子の `JsonUIView` のルートは帯を塗らない。 */
    @Test
    fun nestedViewDoesNotPaintTheBand() {
        show(
            """{"type": "column", "props": {"width": "fill", "height": "fill", "background": "#0000FF"}}""",
            JsonUISafeArea(top = 20.dp, extendsRootBackground = true),
            nested = true,
        )
        assertEquals(0xFFFFFFFF.toInt(), pixel(50, 5))
        assertEquals(0xFF0000FF.toInt(), pixel(50, 25))
    }

    /** 帯の高さが 0 なら、何も広げない。 */
    @Test
    fun zeroBandChangesNothing() {
        show(
            """{"type": "column", "props": {"width": "fill", "height": "fill", "background": "#0000FF"}}""",
            JsonUISafeArea(top = 0.dp, extendsRootBackground = true),
        )
        assertEquals(0xFF0000FF.toInt(), pixel(50, 0))
    }
}
