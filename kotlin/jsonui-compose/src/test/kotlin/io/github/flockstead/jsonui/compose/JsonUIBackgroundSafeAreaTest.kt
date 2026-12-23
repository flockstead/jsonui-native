package io.github.flockstead.jsonui.compose

import android.graphics.Bitmap
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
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
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 塗りだけを安全領域の外まで広げる `backgroundIgnoresSafeArea`（仕様 12 節。#374）。ホストが重ねたバー・状態バーの高さを
 * [LocalJsonUISafeArea] で渡したとき、塗りだけをその分広げ、中身と枠は動かさない。密度 1 で描くので px = dp。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w480dp-h800dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class JsonUIBackgroundSafeAreaTest {
    @get:Rule
    val rule = createComposeRule()

    private var image: Bitmap? = null

    private fun show(body: String, safeArea: JsonUISafeArea, host: Color = Color.White) {
        val document = JsonUIDocument.parse("""{"version": 1, "body": $body}""")
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f), LocalJsonUISafeArea provides safeArea) {
                // ホストの背景（ふつうは白）。
                Box(Modifier.size(100.dp, 100.dp).background(host)) { JsonUIView(document) }
            }
        }
        rule.waitForIdle()
        image = rule.onRoot().captureToImage().asAndroidBitmap()
    }

    private fun pixel(x: Int, y: Int): Int = image?.getPixel(x, y) ?: error("not shown")

    /** 上に重ねたヘッダー: 塗りは状態バーの下まで広がり、中身（緑）は安全領域の中のまま。 */
    private fun header(extra: String = "") = """{"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
         {"type": "stack", "props": {"width": "fill", "height": 10, "background": "#FF0000", "backgroundIgnoresSafeArea": "top"$extra},
          "children": [{"type": "stack", "props": {"width": 10, "height": 10, "background": "#00FF00"}}]}
       ]}"""

    @Test
    fun fillReachesTheTopButTheContentStays() {
        show(header(), JsonUISafeArea(top = 20.dp))
        assertEquals(0xFFFF0000.toInt(), pixel(50, 0))
        assertEquals(0xFFFF0000.toInt(), pixel(50, 19))
        assertEquals(0xFFFF0000.toInt(), pixel(50, 25))
        // 中身は安全領域の中（20〜30）。状態バーの下（0〜20）には来ない。
        assertEquals(0xFFFF0000.toInt(), pixel(5, 5))
        assertEquals(0xFF00FF00.toInt(), pixel(5, 25))
        // 枠の下は広げない。
        assertEquals(0xFFFFFFFF.toInt(), pixel(50, 35))
    }

    /** 角丸を書いたノードは塗りを枠で切るので広げない（コアの extendedBackgroundEdges が null）。 */
    @Test
    fun cornerRadiusKeepsTheFillInTheFrame() {
        show(header(""", "cornerRadius": 2"""), JsonUISafeArea(top = 20.dp))
        assertEquals(0xFFFFFFFF.toInt(), pixel(50, 5))
        assertEquals(0xFFFF0000.toInt(), pixel(50, 25))
    }

    /** 安全領域を渡さない（重ねたバーが無い）画面では何も変わらない。 */
    @Test
    fun zeroSafeAreaChangesNothing() {
        show(header(), JsonUISafeArea())
        assertEquals(0xFF00FF00.toInt(), pixel(5, 5))
        assertEquals(0xFFFF0000.toInt(), pixel(50, 5))
        assertEquals(0xFFFFFFFF.toInt(), pixel(50, 15))
    }

    /** 下も広げる。下の帯（ジェスチャーの帯）の分だけ、ルートの塗りが下へ伸びる。 */
    @Test
    fun fillReachesTheBottom() {
        show(
            """{"type": "column", "props": {"width": "fill", "height": "fill", "background": "#0000FF", "backgroundIgnoresSafeArea": "bottom"}}""",
            JsonUISafeArea(top = 0.dp, bottom = 20.dp),
        )
        assertEquals(0xFF0000FF.toInt(), pixel(50, 79))
        assertEquals(0xFF0000FF.toInt(), pixel(50, 95))
    }

    /** グラデーションは広げた範囲全体を 1 つの範囲として掛ける（上の端が最初の色）。 */
    @Test
    fun gradientSpansTheExtendedArea() {
        show(
            """{"type": "column", "props": {"width": "fill", "height": 20, "backgroundIgnoresSafeArea": "top",
                 "background": {"linear": {"colors": ["#FF0000", "#0000FF"], "from": "top", "to": "bottom"}}}}""",
            JsonUISafeArea(top = 20.dp),
        )
        val red = { y: Int -> (pixel(50, y) shr 16) and 0xFF }
        assertTrue(red(0) > 240)
        assertTrue(red(39) < 15)
    }

    /** すりガラス（Android は半透明の白）も広げる。黒いホストの上で、帯と枠が同じ色になり、枠の下は黒のまま。 */
    @Test
    fun materialReachesTheTop() {
        show(
            """{"type": "column", "props": {"width": "fill", "height": 10, "material": "thick", "backgroundIgnoresSafeArea": "top"}}""",
            JsonUISafeArea(top = 20.dp),
            host = Color.Black,
        )
        assertEquals(pixel(50, 25), pixel(50, 5))
        assertNotEquals(0xFF000000.toInt(), pixel(50, 5))
        assertEquals(0xFF000000.toInt(), pixel(50, 35))
    }

    /** 枠ごと上へ広げたノード（ignoresSafeArea: top）に all を書くと、塗りは下だけ広げる（上は枠がもう届いている）。 */
    @Test
    fun allWithIgnoresTopWidensOnlyTheBottom() {
        show(
            """{"type": "column", "props": {"width": "fill", "height": "fill", "background": "#0000FF",
                 "ignoresSafeArea": "top", "backgroundIgnoresSafeArea": "all"}}""",
            JsonUISafeArea(top = 20.dp, bottom = 20.dp),
        )
        assertEquals(0xFF0000FF.toInt(), pixel(50, 0))
        assertEquals(0xFF0000FF.toInt(), pixel(50, 95))
    }

    /** バーを隠した画面のルートにすりガラスと top を書くと、帯の所もすりガラスで塗る（帯だけならすりガラスは塗らない）。 */
    @Test
    fun rootMaterialReachesTheBandWhenWritten() {
        show(
            """{"type": "column", "props": {"width": "fill", "height": "fill", "material": "thick", "backgroundIgnoresSafeArea": "top"}}""",
            JsonUISafeArea(top = 20.dp, extendsRootBackground = true),
            host = Color.Black,
        )
        assertEquals(pixel(50, 50), pixel(50, 5))
        assertNotEquals(0xFF000000.toInt(), pixel(50, 5))
    }
}
