package io.github.flockstead.jsonui.example

import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** [ContrastCheck] の判定（純粋な関数）。 */
class ContrastCheckTest {
    private val white = 0xFFFFFFFF.toInt()
    private val black = 0xFF000000.toInt()
    private val nearWhite = 0xFFF2F2F2.toInt()
    private val blue = 0xFF1F4FD0.toInt()

    /** 40 × 20 を [fill] で塗り、先頭の [ink] 個の画素だけ [inkColor] にした絵。 */
    private fun pixels(fill: Int, inkColor: Int = fill, ink: Int = 0): ContrastCheck.Pixels =
        ContrastCheck.Pixels(40, 20, IntArray(800) { if (it < ink) inkColor else fill })

    private val box = Rect(0f, 0f, 40f, 20f)

    private fun check(text: String, color: Color?, image: ContrastCheck.Pixels, unpainted: List<Rect> = emptyList(), bounds: Rect = box) =
        ContrastCheck.check(listOf(ContrastCheck.TextPaint(text, 0, bounds, color)), listOf(image), unpainted)

    @Test
    fun ratioFollowsWcag() {
        assertEquals(21.0, ContrastCheck.ratio(white, black), 0.01)
        assertEquals(1.0, ContrastCheck.ratio(white, white), 0.0)
    }

    /** #763 の形：白い文字を、ほぼ白の地に描いた。 */
    @Test
    fun whiteTextOnNearWhiteIsReported() {
        val found = check("NEW", Color.White, pixels(nearWhite, inkColor = white, ink = 200))
        assertEquals(1, found.size)
        assertTrue(found[0], found[0].startsWith("地に溶けた文字: 「NEW」"))
    }

    @Test
    fun readableTextPasses() {
        assertEquals(emptyList<String>(), check("本文", Color.Black, pixels(nearWhite, inkColor = black, ink = 200)))
    }

    /** 大きな 1 文字の丸い札：字の画素の方が多くても、地が見分けられれば通る。 */
    @Test
    fun glyphHeavyBadgePasses() {
        assertEquals(emptyList<String>(), check("ゆ", Color.White, pixels(blue, inkColor = white, ink = 600)))
    }

    /** 見分けられる画素の割合の境界（[ContrastCheck.MIN_VISIBLE_SHARE] = 10%。800 画素の 79・80 個）。 */
    @Test
    fun visibleShareBoundary() {
        assertEquals(1, check("境", Color.White, pixels(white, inkColor = black, ink = 79)).size)
        assertEquals(0, check("境", Color.White, pixels(white, inkColor = black, ink = 80)).size)
    }

    /** 濃さが同じでも色の違う文字は見分けられる（よぞらの赤い題字 #E0455A と青い地 #166FB9 は濃さの比 1.3）。 */
    @Test
    fun hueContrastIsDistinguishable() {
        val red = 0xFFE0455A.toInt()
        val skyBlue = 0xFF166FB9.toInt()
        assertTrue(ContrastCheck.ratio(red, skyBlue) < ContrastCheck.MIN_RATIO)
        assertTrue(ContrastCheck.distinguishable(red, skyBlue))
        assertEquals(emptyList<String>(), check("よぞら", Color(red), pixels(skyBlue, inkColor = red, ink = 100)))
        // 色の差の境界（[ContrastCheck.MAX_CHANNEL_DIFF] = 48）。
        val grey = 0xFF808080.toInt()
        assertTrue(!ContrastCheck.distinguishable(grey, 0xFF8080B0.toInt()))
        assertTrue(ContrastCheck.distinguishable(grey, 0xFF8080B1.toInt()))
    }

    /** 半透明の文字は地に重ねた色で比べる（10% の黒は白の地に溶ける）。 */
    @Test
    fun translucentTextIsBlendedOverBackground() {
        assertEquals(1, check("薄い", Color.Black.copy(alpha = 0.1f), pixels(white)).size)
    }

    /** 色が 1 つに決まらない・画像の上・画面の外・空の文字は見ない。 */
    @Test
    fun undecidableTextsAreSkipped() {
        val plain = pixels(white)
        assertEquals(emptyList<String>(), check("虹", null, plain))
        assertEquals(emptyList<String>(), check("写真の上", Color.White, plain, unpainted = listOf(Rect(0f, 0f, 100f, 100f))))
        assertEquals(emptyList<String>(), check("外", Color.White, plain, bounds = Rect(50f, 50f, 90f, 70f)))
        assertEquals(emptyList<String>(), check(" ", Color.White, plain))
    }

    /** 見えている所が小さすぎる（端だけ画面に入った）文字は見ない。境界は [ContrastCheck.MIN_AREA_PX]。 */
    @Test
    fun tinyVisibleAreaIsSkipped() {
        val image = pixels(white)
        val area = ContrastCheck.MIN_AREA_PX
        assertNull(ContrastCheck.visibleShare(image, Rect(0f, 0f, (area - 1).toFloat(), 1f), Color.White))
        assertNotNull(ContrastCheck.visibleShare(image, Rect(0f, 0f, area.toFloat(), 1f), Color.White))
    }

    /** 確かめる画面のノードが書いた文字だけを見る（下のタブの裏に残したほかの画面の文字・上の窓に隠れた文字を外す）。 */
    @Test
    fun onlyTextsOfTheScreenAreOwned() {
        val node = LayoutCheck.Box("body.children.0", emptyList(), "text", Rect(0f, 0f, 100f, 40f), Rect(0f, 0f, 100f, 40f), null, "カート")
        val mine = ContrastCheck.TextPaint("カート", 0, Rect(10f, 10f, 60f, 30f), Color.Black)
        val otherTab = ContrastCheck.TextPaint("冬の特集", 0, Rect(10f, 10f, 60f, 30f), Color.White)
        val elsewhere = ContrastCheck.TextPaint("カート", 0, Rect(200f, 200f, 260f, 230f), Color.Black)
        assertEquals(listOf(mine), ContrastCheck.owned(listOf(mine, otherTab, elsewhere), listOf(node)))
        // パネルの窓があるときは、どの文字も見ない（パネルの窓だけを撮れず、下の窓の文字は幕に隠れる）。
        val panel = ContrastCheck.TextPaint("カート", 1, Rect(0f, 500f, 60f, 520f), Color.Black)
        assertEquals(emptyList<ContrastCheck.TextPaint>(), ContrastCheck.owned(listOf(mine, panel), listOf(node)))
    }
}
