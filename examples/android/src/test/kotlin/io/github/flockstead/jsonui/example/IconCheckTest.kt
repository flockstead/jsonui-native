package io.github.flockstead.jsonui.example

import androidx.compose.ui.geometry.Rect
import io.github.flockstead.jsonui.compose.JsonUILayoutRecorder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** [IconCheck] の判定（純粋な関数）。 */
class IconCheckTest {
    private val ground = 0xFF121212.toInt()
    private val icon = Rect(10f, 10f, 30f, 30f)

    /** 40 × 40 を地 [ground] で塗り、[icon]（20 × 20 = 400 画素）の中の [stroke] 個の画素を [ink] で塗った絵（字形の代わり）。 */
    private fun pixels(ink: Int, stroke: Int): ContrastCheck.Pixels {
        var drawn = 0
        val argb = IntArray(1600) { i ->
            val x = i % 40
            val y = i / 40
            if (x in 10 until 30 && y in 10 until 30 && drawn < stroke) ink.also { drawn++ } else ground
        }
        return ContrastCheck.Pixels(40, 40, argb)
    }

    private fun check(image: ContrastCheck.Pixels) = IconCheck.check(listOf(IconCheck.Icon("icon #bell", icon)), image)

    /** 地と同じ・近い色のアイコンは、字形を描いても見分けられない。 */
    @Test
    fun iconInGroundColorIsReported() {
        val found = check(pixels(0xFF1A1A1A.toInt(), stroke = 120))
        assertEquals(1, found.size)
        assertTrue(found[0], found[0].startsWith("地に溶けたアイコン: icon #bell（地 #121212"))
    }

    @Test
    fun visibleIconPasses() {
        assertEquals(emptyList<String>(), check(pixels(0xFFF2F2F2.toInt(), stroke = 120)))
    }

    /** 見分けられる画素の割合の境界（[IconCheck.MIN_VISIBLE_SHARE] = 1%。400 画素の 3・4 個）と、何も描かない枠。 */
    @Test
    fun visibleShareBoundary() {
        assertEquals(1, check(pixels(0xFFFFFFFF.toInt(), stroke = 0)).size)
        assertEquals(1, check(pixels(0xFFFFFFFF.toInt(), stroke = 3)).size)
        assertEquals(0, check(pixels(0xFFFFFFFF.toInt(), stroke = 4)).size)
        assertEquals(0, check(pixels(0xFFFFFFFF.toInt(), stroke = 5)).size)
    }

    @Test
    fun noImageChecksNothing() {
        assertEquals(emptyList<String>(), IconCheck.check(listOf(IconCheck.Icon("x", icon)), null))
    }

    /** 見るのはアイコンだけ。画像の上・見えていないもの・切られた・押し縮められたものは見ない。 */
    @Test
    fun onlyVisibleIconsAreChecked() {
        fun frame(location: String, bounds: Rect, visible: Rect = bounds, type: String = "icon", id: String? = null) =
            JsonUILayoutRecorder.Frame(location, emptyList(), type, id, bounds, visible, null, null)
        val bell = frame("bell", Rect(0f, 0f, 24f, 24f), id = "bell")
        val search = frame("search", Rect(30f, 0f, 54f, 24f))
        val onImage = frame("onImage", Rect(70f, 70f, 80f, 80f))
        val hidden = frame("hidden", Rect(-30f, 0f, -6f, 24f), visible = Rect.Zero)
        val text = frame("text", Rect(0f, 30f, 50f, 50f), type = "text")
        // 親に切られたもの・押し縮められたもの（縦横が 1 割より食い違う）は見ない。9 割 5 分は見る
        val clipped = frame("clipped", Rect(100f, 0f, 124f, 24f), visible = Rect(100f, 0f, 110f, 24f))
        val squeezed = frame("squeezed", Rect(130f, 0f, 140f, 24f))
        val narrow = frame("narrow", Rect(150f, 0f, 169f, 20f))
        val icons = IconCheck.icons(listOf(bell, search, onImage, hidden, text, clipped, squeezed, narrow), unpainted = listOf(Rect(65f, 65f, 90f, 90f)))
        assertEquals(listOf("icon #bell", "icon search", "icon narrow"), icons.map { it.label })
    }
}
