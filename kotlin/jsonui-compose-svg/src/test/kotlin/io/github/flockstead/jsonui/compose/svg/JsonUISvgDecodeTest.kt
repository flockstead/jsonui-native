package io.github.flockstead.jsonui.compose.svg

import android.graphics.Color
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** [JsonUISvg.decode] が SVG を画素に描くか（Robolectric の本物の描画）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class JsonUISvgDecodeTest {
    /** 左半分が赤、右半分が青の 20×10。 */
    private val halves =
        """<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10" viewBox="0 0 2 1">
          <rect x="0" y="0" width="1" height="1" fill="#ff0000"/>
          <rect x="1" y="0" width="1" height="1" fill="#0000ff"/>
        </svg>""".toByteArray()

    @Test
    fun drawsAtCssSizeTimesDensity() {
        val bitmap = JsonUISvg.decode(halves, density = 2f)
        assertNotNull(bitmap)
        assertEquals(40, bitmap!!.width)
        assertEquals(20, bitmap.height)
        assertEquals(Color.RED, bitmap.getPixel(5, 10))
        assertEquals(Color.BLUE, bitmap.getPixel(35, 10))
    }

    @Test
    fun stretchesWithoutViewBox() {
        // viewBox が無くても、描く大きさに合わせて伸ばす（右下の角まで塗る）。
        val svg = """<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#00ff00"/></svg>"""
        val bitmap = JsonUISvg.decode(svg.toByteArray(), density = 3f)!!
        assertEquals(12, bitmap.width)
        assertEquals(Color.GREEN, bitmap.getPixel(11, 11))
    }

    @Test
    fun shrinksToMaxSide() {
        val bitmap = JsonUISvg.decode(halves, density = 100f, maxSide = 64)!!
        assertEquals(64, bitmap.width)
        assertEquals(32, bitmap.height)
    }

    @Test
    fun brokenInputIsNull() {
        assertNull(JsonUISvg.decode("<svg".toByteArray()))
        assertNull(JsonUISvg.decode(ByteArray(0)))
        assertNull(JsonUISvg.decode("not svg".toByteArray()))
        // SVG でない名前空間の <svg>（見分けは SVG とみなす）。描けるかは描く部品しだいだが、落ちない。
        JsonUISvg.decode("""<svg xmlns="http://example.com/" width="1" height="1"/>""".toByteArray())
        // 0 の width・height。
        assertNull(JsonUISvg.decode("""<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" viewBox="0 0 30 20"/>""".toByteArray()))
    }

    @Test
    fun noSizeIsBrowserDefault() {
        // width・height・viewBox が無ければ、ブラウザと同じ 300×150。
        val bitmap = JsonUISvg.decode("""<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>""".toByteArray())!!
        assertEquals(300, bitmap.width)
        assertEquals(150, bitmap.height)
    }

    @Test
    fun doesNotFetchExternalImages() {
        // 外部の画像は取りに行かず、その部分を描かないだけで、残りは描く。
        val svg =
            """<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="2" height="1">
              <rect width="1" height="1" fill="#ff0000"/>
              <image x="1" width="1" height="1" xlink:href="https://example.com/a.png"/>
            </svg>"""
        val bitmap = JsonUISvg.decode(svg.toByteArray())!!
        assertEquals(Color.RED, bitmap.getPixel(0, 0))
        assertEquals(Color.TRANSPARENT, bitmap.getPixel(1, 0))
    }
}
