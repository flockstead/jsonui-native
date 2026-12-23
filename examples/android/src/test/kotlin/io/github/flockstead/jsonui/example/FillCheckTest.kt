package io.github.flockstead.jsonui.example

import androidx.compose.ui.geometry.Rect
import io.github.flockstead.jsonui.compose.JsonUILayoutRecorder
import io.github.flockstead.jsonui.core.style.JsonUIColor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** [FillCheck] の判定（純粋な関数）。 */
class FillCheckTest {
    private val ground = 0xFF121212.toInt()
    private val swatch = Rect(15f, 15f, 25f, 25f)

    /** 40 × 40 を地 [ground] で塗り、[swatch]（10 × 10）の中を [fill]、縁の 1 px を [border] で塗った絵。[visible] 個までの縁だけ塗る。 */
    private fun pixels(fill: Int, border: Int, visible: Int = Int.MAX_VALUE): ContrastCheck.Pixels {
        var drawn = 0
        val argb = IntArray(1600) { i ->
            val x = i % 40
            val y = i / 40
            when {
                x !in 15 until 25 || y !in 15 until 25 -> ground
                (x == 15 || x == 24 || y == 15 || y == 24) && drawn < visible -> border.also { drawn++ }
                else -> fill
            }
        }
        return ContrastCheck.Pixels(40, 40, argb)
    }

    private fun check(image: ContrastCheck.Pixels, bounds: Rect = swatch) = FillCheck.check(listOf(FillCheck.Fill("column #swatch", bounds)), image)

    /** #763 の形：ダークで黒の色の丸（#1F1F1F）の縁を `@color/shopLine`（#333333）で描き、地 #121212 に溶けた。 */
    @Test
    fun darkSwatchWithDarkBorderIsReported() {
        val found = check(pixels(0xFF1F1F1F.toInt(), 0xFF333333.toInt()))
        assertEquals(1, found.size)
        assertTrue(found[0], found[0].startsWith("地に溶けた塗り: column #swatch（地 #121212"))
    }

    /** 直した後（縁を `@color/shopSub` の #A6A6A6）：塗りが溶けても縁で見分けられる。 */
    @Test
    fun darkSwatchWithGrayBorderPasses() {
        assertEquals(emptyList<String>(), check(pixels(0xFF1F1F1F.toInt(), 0xFFA6A6A6.toInt())))
    }

    @Test
    fun brightFillPasses() {
        assertEquals(emptyList<String>(), check(pixels(0xFFE0455A.toInt(), 0xFFE0455A.toInt())))
    }

    /** 見分けられる画素の割合の境界（[ContrastCheck.MIN_VISIBLE_SHARE] = 10%。100 画素の 9・10 個）。 */
    @Test
    fun visibleShareBoundary() {
        assertEquals(1, check(pixels(ground, 0xFFFFFFFF.toInt(), visible = 9)).size)
        assertEquals(0, check(pixels(ground, 0xFFFFFFFF.toInt(), visible = 10)).size)
    }

    /** 小さすぎる箱（[ContrastCheck.MIN_AREA_PX] 未満）と、輪が取れない箱（絵いっぱい）は見ない。 */
    @Test
    fun undecidableFillsAreSkipped() {
        val melted = pixels(ground, ground)
        assertEquals(emptyList<String>(), check(melted, Rect(15f, 15f, 19f, 20f)))
        assertNull(FillCheck.visibleShare(ContrastCheck.Pixels(10, 10, IntArray(100) { ground }), Rect(0f, 0f, 10f, 10f)))
        assertEquals(emptyList<String>(), FillCheck.check(listOf(FillCheck.Fill("x", swatch)), null))
    }

    /** 見るのは、中にノードの無い 1 色の不透明な塗りの箱（column・row・stack）だけ。文字・ボタンなどの地の塗りは見ない。 */
    @Test
    fun onlyOpaqueLeafFillsAreChecked() {
        fun frame(location: String, bounds: Rect, background: JsonUIColor?, visible: Rect = bounds, type: String = "column") =
            JsonUILayoutRecorder.Frame(location, emptyList(), type, null, bounds, visible, null, null).also { it.background = background }
        val opaque = JsonUIColor(31, 31, 31)
        val card = frame("card", Rect(0f, 0f, 100f, 100f), opaque)
        val dot = frame("dot", Rect(10f, 10f, 20f, 20f), opaque)
        val clear = frame("clear", Rect(30f, 30f, 40f, 40f), JsonUIColor(31, 31, 31, 0))
        val plain = frame("plain", Rect(50f, 50f, 60f, 60f), null)
        val onImage = frame("onImage", Rect(70f, 70f, 80f, 80f), opaque)
        val hidden = frame("hidden", Rect(-20f, 0f, -10f, 10f), opaque, visible = Rect.Zero)
        val chip = frame("chip", Rect(110f, 0f, 150f, 20f), opaque, type = "text")
        val fills = FillCheck.fills(listOf(card, dot, clear, plain, onImage, hidden, chip), unpainted = listOf(Rect(65f, 65f, 90f, 90f)))
        assertEquals(listOf("column dot"), fills.map { it.label })
    }
}
