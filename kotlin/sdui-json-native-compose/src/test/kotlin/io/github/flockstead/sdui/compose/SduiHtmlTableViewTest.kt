package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performFirstLinkClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.unit.DpRect
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** `html` の表（仕様 13.7.1 節）の描き方: 結合したマスの置き場所、広い表だけの横のスクロール、読み上げ、マスの中のリンク。 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34])
class SduiHtmlTableViewTest {
    @get:Rule
    val rule = createComposeRule()

    private fun show(html: String, parent: String = "column") {
        val document = SduiDocument.parse(
            """
            {"state": {"hit": ""},
             "body": {"type": "column", "children": [
               {"type": "$parent", "props": {"axis": "horizontal"}, "children": [
                 {"type": "html", "props": {"text": "$html"}, "onLink": {"type": "setState", "path": "hit", "value": "${'$'}{link}"}}]},
               {"type": "text", "props": {"text": "hit=${'$'}{state.hit}"}}
             ]}}
            """.trimIndent().let { if (parent == "column") it.replace(""""props": {"axis": "horizontal"}, """, "") else it },
        )
        rule.setContent { Box(Modifier.width(300.dp)) { SduiView(document) } }
    }

    private fun bounds(text: String): DpRect = rule.onNodeWithText(text).getUnclippedBoundsInRoot()

    private fun middle(rect: DpRect): Float = (rect.top.value + rect.bottom.value) / 2

    private val scrollable = hasScrollAction() and SemanticsMatcher("scrolls sideways") {
        (it.config.getOrNull(SemanticsProperties.HorizontalScrollAxisRange)?.maxValue?.invoke() ?: 0f) > 0f
    }

    @Test
    fun mergedCellsReachOverRowsAndColumns() {
        show("<table><tr><th rowspan=2>色</th><th colspan=2>大きさ</th></tr><tr><td>S</td><td align=right>M</td></tr><tr><td>青</td><td>1</td><td>2</td></tr></table>")
        rule.onNode(scrollable).assertDoesNotExist()
        // 色は 1〜2 行目（0 から、3 行目の頭まで）の真ん中。
        assertEquals((bounds("青").top.value - 8) / 2, middle(bounds("色")), 1f)
        // 列の頭はマスの余白（12）でそろい、またいだマスは 2 列目から始まる。
        assertEquals(12f, bounds("色").left.value, 1f)
        assertEquals(bounds("S").left.value, bounds("大きさ").left.value, 1f)
        assertEquals(bounds("S").left.value, bounds("1").left.value, 1f)
        // 右に寄せたマスは、幅いっぱい（300）の表の右端の余白に付く。
        assertEquals(288f, bounds("M").right.value, 1.5f)
        assertTrue(isHeading().matches(rule.onNodeWithText("色").fetchSemanticsNode()))
        assertTrue(!isHeading().matches(rule.onNodeWithText("青").fetchSemanticsNode()))
        val item = rule.onNodeWithText("色").fetchSemanticsNode().config[SemanticsProperties.CollectionItemInfo]
        assertEquals(listOf(0, 2, 0, 1), listOf(item.rowIndex, item.rowSpan, item.columnIndex, item.columnSpan))
        // 次の部品は、表のすぐ下に来る。
        assertEquals(bounds("青").bottom.value + 8, bounds("hit=").top.value, 1f)
    }

    @Test
    fun onlyAWideTableScrollsSideways() {
        val cells = (1..5).joinToString("") { "<td>長い文の入った列の$it</td>" }
        show("<p>前の段落</p><table><tr>$cells</tr></table>")
        val before = bounds("長い文の入った列の1").left
        assertTrue(bounds("長い文の入った列の5").left > 300.dp)
        rule.onNode(scrollable).performTouchInput { swipeLeft() }
        rule.waitForIdle()
        assertTrue(bounds("長い文の入った列の1").left < before)
        assertEquals(0f, bounds("前の段落").left.value, 1f)
    }

    /** 幅の上限が無い所（横の scroll の中）でも落ちず、列は中身の幅になる。 */
    @Test
    fun aTableInsideASidewaysScrollIsAsWideAsItsContent() {
        show("<table><tr><td>あ</td><td>い</td></tr></table>", parent = "scroll")
        assertTrue(bounds("い").left < 100.dp)
    }

    @Test
    fun linksInCellsRunOnLink() {
        show("<table><tr><td>前 <a href='https://example.com/a'>詳しく</a></td><td>b</td></tr></table>")
        rule.onNodeWithText("前 詳しく").performFirstLinkClick()
        rule.onNodeWithText("hit=https://example.com/a").assertExists()
    }

    /** 上限いっぱいの表・とても長いマスでも落ちない。 */
    @Test
    fun hugeTablesDoNotCrash() {
        show("<table>" + "<tr><td>あ<td rowspan=0 colspan=9>い".repeat(500) + "</table><table><tr><td>" + "あ".repeat(20_000) + "<td>" + "い<br>".repeat(2_000) + "</table>")
        rule.onNodeWithText("hit=").assertExists()
    }

    /** 3 行以上にまたがるマスの文字は 1 行目より下に来るが、読む順はマスの順のまま。 */
    @Test
    fun cellsAreReadInTheirOrder() {
        show("<table><tr><th rowspan=3>S</th><td>a</td></tr><tr><td>b</td></tr><tr><td>c</td></tr></table>")
        assertTrue(bounds("S").top > bounds("a").bottom)
        val order = listOf("S", "a", "b", "c").map { rule.onNodeWithText(it).fetchSemanticsNode().config[SemanticsProperties.TraversalIndex] }
        assertEquals(order.sorted().distinct(), order)
    }

    private fun showBody(body: String, direction: LayoutDirection = LayoutDirection.Ltr) {
        val document = SduiDocument.parse("""{"state": {"hit": ""}, "body": $body}""")
        assertEquals(emptyList<Any>(), document.issues)
        rule.setContent {
            CompositionLocalProvider(LocalLayoutDirection provides direction) {
                Box(Modifier.width(300.dp)) { SduiView(document) }
            }
        }
    }

    /** 固有の高さは、渡された幅で折り返した高さ（中身の幅で並べた低い高さを答えると、下が親からはみ出す）。 */
    @Test
    fun theIntrinsicHeightFollowsTheGivenWidth() {
        val long = "折り返すくらいに長い文の入ったマスの文字です"
        showBody(
            """
            {"type": "column", "props": {"height": 300, "width": "fill"}, "children": [
              {"type": "column", "props": {"height": "fill", "width": "fill", "background": "#EEEEEE"}, "children": []},
              {"type": "html", "props": {"width": "fill", "text": "<table><tr><td>$long</td><td>${long}2</td></tr></table>"}}]}
            """.trimIndent(),
        )
        assertTrue(bounds(long).bottom <= 292.5.dp)
    }

    /** 収まる表は横の動きを取らない（行を払う操作が、表の上からでも効く）。 */
    @Test
    fun aTableThatFitsLetsTheRowSwipe() {
        showBody(
            """
            {"type": "list", "props": {"items": [1]}, "template": {"type": "column", "props": {"width": "fill"},
              "swipeActions": {"trailing": [{"label": "消す", "onTap": [{"type": "setState", "path": "hit", "value": "1"}]}]},
              "children": [{"type": "html", "props": {"text": "<table><tr><td>あ</td><td>い</td></tr></table>"}}]}}
            """.trimIndent(),
        )
        val before = bounds("あ").left
        rule.onNodeWithText("あ").performTouchInput { swipe(center, center - Offset(200f, 0f), 400) }
        rule.waitForIdle()
        assertTrue(bounds("あ").left < before)
    }

    /** 右から左の向きでは、1 列目が右端に来て、広い表も右端から始まる。 */
    @Test
    fun columnsStartFromTheRightInRightToLeft() {
        val cells = (1..5).joinToString("") { "<td>長い文の入った列の$it</td>" }
        showBody("""{"type": "html", "props": {"text": "<table><tr>$cells</tr></table>"}}""", LayoutDirection.Rtl)
        assertEquals(288f, bounds("長い文の入った列の1").right.value, 1f)
        assertTrue(bounds("長い文の入った列の2").right < bounds("長い文の入った列の1").left)
    }
}
