package io.github.flockstead.jsonui.example

import androidx.compose.ui.geometry.Rect
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** [AlignCheck] の判定。iOS の `AlignCheckTests` と同じ組。密度は 2（1dp = 2px）。 */
class AlignCheckTest {
    private val root = AlignCheck.Node("body", emptyList(), "column", Rect(0f, 0f, 720f, 1600f))

    /** 固定の [size]dp の丸を (100, 100) に置き、中身の文字を [childTop] から高さ [childHeight]px で横の真ん中に置く。 */
    private fun mark(
        type: String,
        childTop: Float,
        alignment: String? = "center",
        size: Double = 32.0,
        childHeight: Float = 34f,
    ): List<AlignCheck.Node> {
        val px = (size * 2).toFloat()
        val box = AlignCheck.Node("body.children.0", emptyList(), type, Rect(100f, 100f, 100f + px, 100f + px), alignment = alignment, width = size, height = size)
        val text = AlignCheck.Node("body.children.0.children.0", emptyList(), "text", Rect(100f + px / 2 - 10f, childTop, 100f + px / 2 + 10f, childTop + childHeight))
        return listOf(root, box, text)
    }

    @Test
    fun aMarkWhoseContentSitsAtTheTopIsReported() {
        // #707：column の alignment: center は横だけ。中身が上に寄る（ずれ 15px＝7.5dp）。
        val found = AlignCheck.check(mark("column", childTop = 100f))
        assertEquals(1, found.size)
        assertTrue(found.single(), found.single().startsWith("真ん中のずれ: column(body.children.0)"))
        // stack は縦横とも真ん中。
        assertEquals(emptyList<String>(), AlignCheck.check(mark("stack", childTop = 115f)))
    }

    @Test
    fun smallOffsetsAndOtherBoxesAreNotReported() {
        // 境目：32dp（64px）の箱は 2dp と短い辺の 1 割の大きいほう＝6.4px まで（箱の真ん中は 132、中身の真ん中は childTop + 17）。
        assertEquals(emptyList<String>(), AlignCheck.check(mark("column", childTop = 121f)))
        assertEquals(1, AlignCheck.check(mark("column", childTop = 122f)).size)
        // 20dp（40px）の箱は 2dp＝4px まで（箱の真ん中は 120、中身の真ん中は childTop + 10）。
        assertEquals(emptyList<String>(), AlignCheck.check(mark("column", childTop = 106f, size = 20.0, childHeight = 20f)))
        assertEquals(1, AlignCheck.check(mark("column", childTop = 105f, size = 20.0, childHeight = 20f)).size)
        // 真ん中に寄せると書いていない箱・大きい箱・中身の無い箱は見ない。
        assertEquals(emptyList<String>(), AlignCheck.check(mark("column", childTop = 100f, alignment = "start")))
        assertEquals(emptyList<String>(), AlignCheck.check(mark("column", childTop = 100f, size = 65.0)))
        assertEquals(emptyList<String>(), AlignCheck.check(mark("column", childTop = 100f).take(2)))
    }

    private fun chip(index: Int, height: Float, painted: Boolean = true, sized: Boolean = false, width: String? = "fill") =
        AlignCheck.Node(
            "body.children.0.children.$index", emptyList(), "column", Rect(index * 200f, 0f, index * 200f + 180f, height),
            widthSpec = width, sizedHeight = sized, painted = painted,
        )

    private val row = AlignCheck.Node("body.children.0", emptyList(), "row", Rect(0f, 0f, 720f, 200f))

    @Test
    fun paintedSiblingsOfDifferentHeightsInARowAreReported() {
        // #714：時間のチップのうち 1 つだけ背が高い。
        val found = AlignCheck.check(listOf(root, row, chip(0, 90f), chip(1, 90f), chip(2, 130f)))
        assertEquals(1, found.size)
        assertTrue(found.single(), found.single().startsWith("高さの不揃い: row(body.children.0) に並べた column 3 個の高さが 90〜130px"))
        // 3px までは丸めのゆらぎ。
        assertEquals(emptyList<String>(), AlignCheck.check(listOf(root, row, chip(0, 90f), chip(1, 93f))))
        assertEquals(1, AlignCheck.check(listOf(root, row, chip(0, 90f), chip(1, 94f))).size)
    }

    @Test
    fun unpaintedSizedOrDifferentSiblingsAreNotCompared() {
        assertEquals(emptyList<String>(), AlignCheck.check(listOf(root, row, chip(0, 90f, painted = false), chip(1, 130f, painted = false))))
        assertEquals(emptyList<String>(), AlignCheck.check(listOf(root, row, chip(0, 90f, sized = true), chip(1, 130f, sized = true))))
        assertEquals(emptyList<String>(), AlignCheck.check(listOf(root, row, chip(0, 90f, width = "80.0"), chip(1, 130f))))
        // 中身の幅の子（吹き出しと時刻など、違う物を並べることが多い）は比べない。
        assertEquals(emptyList<String>(), AlignCheck.check(listOf(root, row, chip(0, 90f, width = null), chip(1, 130f, width = null))))
        // column の中に縦に積んだものは並べたものではない。
        val column = row.copy(type = "column")
        assertEquals(emptyList<String>(), AlignCheck.check(listOf(root, column, chip(0, 90f), chip(1, 130f))))
    }

    @Test
    fun gridItemsInTheSameLineAreCompared() {
        val grid = AlignCheck.Node("body.children.0", emptyList(), "grid", Rect(0f, 0f, 720f, 1600f))
        fun card(key: String, left: Float, top: Float, height: Float, visible: Boolean = true) = Rect(left, top, left + 340f, top + height).let {
            AlignCheck.Node("body.children.0.template", listOf(key), "column", it, visible = if (visible) it else Rect.Zero, painted = true)
        }
        // 同じ行の 2 枚の高さが違う。
        assertEquals(1, AlignCheck.check(listOf(root, grid, card("a", 0f, 0f, 400f), card("b", 360f, 0f, 440f))).size)
        // 別の行・見えていない項目どうしは比べない。
        assertEquals(emptyList<String>(), AlignCheck.check(listOf(root, grid, card("a", 0f, 0f, 400f), card("b", 0f, 420f, 440f))))
        assertEquals(emptyList<String>(), AlignCheck.check(listOf(root, grid, card("a", 0f, 0f, 400f), card("b", 360f, 0f, 440f, visible = false))))
    }

    /** 押し縮められたアイコン（#1199）。size 20 を 2.0 倍で描くと 40px。1dp までの不足は許す。 */
    @Test
    fun squeezedIconIsReported() {
        fun icon(width: Float, height: Float = 40f, size: Double? = 20.0, visible: Boolean = true) = Rect(10f, 10f, 10f + width, 10f + height).let {
            AlignCheck.Node("body.children.1", emptyList(), "icon", it, visible = if (visible) it else Rect.Zero, iconSize = size)
        }
        val found = AlignCheck.check(listOf(root, icon(12f)), density = 2f)
        assertEquals(1, found.size)
        assertTrue(found[0], found[0].startsWith("押し縮められたアイコン: icon(body.children.1) の枠が 6.0x20.0dp"))
        assertEquals(emptyList<String>(), AlignCheck.check(listOf(root, icon(40f)), density = 2f))
        // ちょうど 1dp 足りないのは許し、それを超えたら落とす
        assertEquals(emptyList<String>(), AlignCheck.check(listOf(root, icon(38f)), density = 2f))
        assertEquals(1, AlignCheck.check(listOf(root, icon(37f)), density = 2f).size)
        // padding を足した大きい枠・size を書いていない・見えていない・density を渡さないものは見ない
        assertEquals(emptyList<String>(), AlignCheck.check(listOf(root, icon(68f, 68f)), density = 2f))
        assertEquals(emptyList<String>(), AlignCheck.check(listOf(root, icon(12f, size = null)), density = 2f))
        assertEquals(emptyList<String>(), AlignCheck.check(listOf(root, icon(12f, visible = false)), density = 2f))
        assertEquals(emptyList<String>(), AlignCheck.check(listOf(root, icon(12f))))
    }
}
