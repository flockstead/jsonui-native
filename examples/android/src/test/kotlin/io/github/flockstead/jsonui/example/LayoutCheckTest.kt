package io.github.flockstead.jsonui.example

import androidx.compose.ui.geometry.Rect
import org.junit.Assert.assertEquals
import org.junit.Test

/** [LayoutCheck] の判定（#1075）。 */
class LayoutCheckTest {
    private fun box(
        location: String,
        type: String,
        rect: Rect,
        visible: Rect = rect,
        maxLines: Int? = null,
        keys: List<String> = emptyList(),
        text: String? = null,
    ) = LayoutCheck.Box(location, keys, type, rect, visible, maxLines, text)

    private val root = box("body", "column", Rect(0f, 0f, 360f, 800f))

    @Test
    fun overlappingTextsAreReported() {
        val a = box("body.children.0", "text", Rect(0f, 0f, 50f, 20f))
        val b = box("body.children.1", "text", Rect(40f, 10f, 90f, 30f))
        assertEquals(listOf("重なり: text(body.children.0) と text(body.children.1)"), LayoutCheck.check(listOf(root, a, b), emptyList()))
        // 1px までの重なり・接するだけはゆらぎ。
        val touching = box("body.children.1", "text", Rect(49f, 0f, 90f, 20f))
        assertEquals(emptyList<String>(), LayoutCheck.check(listOf(root, a, touching), emptyList()))
    }

    @Test
    fun layeredContainersAndListItemsAreSeparate() {
        val deck = box("body.children.0", "swipeCards", Rect(0f, 0f, 300f, 300f))
        val c1 = box("body.children.0.template", "text", Rect(0f, 0f, 100f, 20f), keys = listOf("1"))
        val c2 = box("body.children.0.template", "text", Rect(0f, 0f, 100f, 20f), keys = listOf("2"))
        assertEquals(emptyList<String>(), LayoutCheck.check(listOf(root, deck, c1, c2), emptyList()))
        val stack = deck.copy(type = "stack")
        assertEquals(1, LayoutCheck.check(listOf(root, stack, c1, c2), emptyList()).count { it.startsWith("重なり") })
    }

    @Test
    fun aPanelOverThePageIsNotAnOverlap() {
        val page = box("body.children.0", "text", Rect(0f, 0f, 100f, 20f))
        val panel = box("body.children.1", "panel", Rect(0f, 0f, 300f, 800f))
        val inside = box("body.children.1.children.0", "text", Rect(0f, 0f, 100f, 20f))
        assertEquals(emptyList<String>(), LayoutCheck.check(listOf(root, page, panel, inside), emptyList()))
        // パネル自身は枠を持たない（親の外とみなさない）。
        val zero = box("body.children.1", "panel", Rect(0f, 0f, 0f, 0f))
        assertEquals(emptyList<String>(), LayoutCheck.check(listOf(root.copy(bounds = Rect(10f, 10f, 360f, 800f)), zero), emptyList()))
    }

    @Test
    fun scrollingContentUnderAFloatingButtonIsNotAnOverlap() {
        val scroll = box("body.children.0", "scroll", Rect(0f, 0f, 360f, 800f))
        val content = box("body.children.0.children.0", "text", Rect(0f, 700f, 360f, 760f))
        val floating = box("body.children.1", "text", Rect(250f, 720f, 340f, 750f))
        assertEquals(emptyList<String>(), LayoutCheck.check(listOf(root, scroll, content, floating), emptyList()))
    }

    @Test
    fun childOutsideItsParentIsReportedExceptInsideScrolling() {
        val row = box("body.children.0", "row", Rect(0f, 700f, 360f, 800f))
        val below = box("body.children.0.children.0", "text", Rect(0f, 760f, 100f, 830f))
        assertEquals(
            listOf("はみ出し: text(body.children.0.children.0) が親 row(body.children.0) の外へ 30px"),
            LayoutCheck.check(listOf(root, row, below), emptyList()),
        )
        assertEquals(emptyList<String>(), LayoutCheck.check(listOf(root, row.copy(type = "scroll"), below), emptyList()))
        // 名前が前に重なるだけの別のノード（children.1 と children.10）は親子ではない。
        val other = box("body.children.1", "row", Rect(0f, 0f, 10f, 10f))
        val notChild = box("body.children.10", "text", Rect(20f, 20f, 40f, 40f))
        assertEquals(emptyList<String>(), LayoutCheck.check(listOf(root, other, notChild), emptyList()))
    }

    @Test
    fun ellipsisWithoutMaxLinesIsReported() {
        val text = box("body.children.0", "text", Rect(0f, 0f, 100f, 20f), text = "クレジットカード")
        val line = LayoutCheck.TextLine("クレジットカード", Rect(0f, 0f, 100f, 20f), ellipsized = true)
        assertEquals(
            listOf("切れ(…): 「クレジットカード」（text(body.children.0)、maxLines を書いていない）"),
            LayoutCheck.check(listOf(root, text), listOf(line)),
        )
        assertEquals(emptyList<String>(), LayoutCheck.check(listOf(root, text.copy(maxLines = 1)), listOf(line)))
        // JSON の外の文字（どのノードの枠にも入らない）・違う文字のノードの上の文字は見ない。
        assertEquals(emptyList<String>(), LayoutCheck.check(emptyList(), listOf(line)))
        assertEquals(emptyList<String>(), LayoutCheck.check(listOf(root, text.copy(text = "別の文字")), listOf(line)))
    }

    @Test
    fun ellipsisOfTextOutsideTheJsonOverSameTextIsNotReported() {
        // 下のタブのバーの「お気に入り」（JSON の外。大きい文字で切れる）が、バーの下を通る同じ文字の行の真ん中に重なる。
        val row = box("body.children.0", "text", Rect(50f, 760f, 200f, 800f), text = "お気に入り")
        val tab = LayoutCheck.TextLine("お気に入り", Rect(150f, 770f, 210f, 790f), ellipsized = true)
        assertEquals(emptyList<String>(), LayoutCheck.check(listOf(root, row), listOf(tab)))
        // 行の文字そのものが切れたら知らせる。
        val own = LayoutCheck.TextLine("お気に入り", Rect(50f, 760f, 200f, 800f), ellipsized = true)
        assertEquals(listOf("切れ(…): 「お気に入り」（text(body.children.0)、maxLines を書いていない）"), LayoutCheck.check(listOf(root, row), listOf(own)))
    }

    @Test
    fun ellipsisInsidePickersIsReported() {
        val picker = box("body.children.0", "picker", Rect(0f, 0f, 100f, 40f))
        val line = LayoutCheck.TextLine("クレジッ", Rect(10f, 10f, 80f, 30f), ellipsized = true)
        assertEquals(listOf("切れ(…): 「クレジッ」（picker(body.children.0) の中の文字）"), LayoutCheck.check(listOf(root, picker), listOf(line)))
        assertEquals(emptyList<String>(), LayoutCheck.check(listOf(root, picker), listOf(line.copy(ellipsized = false))))
        // 部品の外の文字は見ない。
        assertEquals(emptyList<String>(), LayoutCheck.check(listOf(root, picker), listOf(line.copy(bounds = Rect(200f, 200f, 260f, 220f)))))
    }
}
