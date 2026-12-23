package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 下から並べる縦の `list`（`anchor: "bottom"`。仕様 14.1 節）。何をするかはコアの表（`schema/samples/lists/bottom-anchor.json`）
 * で確かめるので、ここでは材料の渡し方と、返った動きどおりに動くかを、描いた枠の位置で見る。
 *
 * 枠は 320×[height]。上にボタン「追加」（末尾に項目を 1 つ足す）と「先頭へ」「最後へ」（`scrollTo`）、その下に枠の底まで
 * list を置く。項目の高さは 60（[render] の `row` で変える）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class JsonUIBottomAnchorTest {
    @get:Rule
    val rule = createComposeRule()

    private val issues = mutableListOf<JsonUIIssue>()
    private var height by mutableIntStateOf(300)

    private fun render(anchor: String = "bottom", count: Int = 20, row: Int = 60, sectioned: Boolean = false) {
        val items = (0 until count).joinToString(",") { """{"id":$it,"g":${it / 5}}""" }
        // 5 項目ごとに見出し（高さ 30。上端に貼り付く）で区切る。
        val section = if (sectioned) """"section":"g",""" else ""
        val header = if (sectioned) ""","sectionHeader":{"type":"text","props":{"text":"組 ${'$'}{item.g}","height":30,"width":60}}""" else ""
        val document = JsonUIDocument.parse(
            """{"state":{"items":[$items],"next":{"id":$count}},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
                {"type":"button","props":{"title":"追加"},"onTap":[
                    {"type":"setState","path":"items","value":"${'$'}{append(state.items, state.next)}"},
                    {"type":"setState","path":"next","value":{"id":"${'$'}{state.next.id + 1}"}}
                ]},
                {"type":"row","children":[
                    {"type":"button","props":{"title":"先頭へ"},"onTap":[{"type":"scrollTo","target":"list","to":"top"}]},
                    {"type":"button","props":{"title":"最後へ"},"onTap":[{"type":"scrollTo","target":"list","to":"bottom"}]}
                ]},
                {"type":"list","id":"list","props":{"items":"${'$'}{state.items}","key":"id",$section"anchor":"$anchor","width":"fill","height":"fill"},
                 "template":{"type":"text","props":{"text":"項目 ${'$'}{item.id}","height":$row,"width":60}}$header}
            ]}}""",
        )
        rule.setContent {
            JsonUIConfiguration(issueReporter = { issues += it }) {
                Box(Modifier.size(320.dp, height.dp)) { JsonUIView(document, Modifier.fillMaxSize()) }
            }
        }
        rule.waitForIdle()
    }

    private fun tap(title: String) {
        rule.onNodeWithText(title).performClick()
        rule.waitForIdle()
    }

    // 文字の節点の枠の上端は、行の枠の上端と一致する。
    private fun top(text: String): Float = rule.onNodeWithText(text).getUnclippedBoundsInRoot().top.value

    private fun shown(text: String): Boolean = rule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    @Test
    fun opensAtTheBottom() {
        render()
        assertEquals(height - 60f, top("項目 19"), 0.5f)
        assertFalse(shown("項目 0"))
        assertTrue(issues.isEmpty())
    }

    @Test
    fun shortContentStaysAtTheTop() {
        render(count = 2)
        // 中身が枠より短いときは、上から並べる（下へ寄せない）。
        assertTrue(top("項目 0") < top("項目 1"))
        assertTrue(top("項目 1") + 60f < height - 60f)
    }

    @Test
    fun appendWhileAtTheBottomFollows() {
        render()
        tap("追加")
        assertEquals(height - 60f, top("項目 20"), 0.5f)
        tap("追加")
        assertEquals(height - 60f, top("項目 21"), 0.5f)
    }

    @Test
    fun appendWhileReadingAboveKeepsThePosition() {
        render()
        // 指を下へ引いて、上を読み返す（200 px ほど戻す）。
        rule.onRoot().performTouchInput { swipe(Offset(160f, 120f), Offset(160f, 290f), 300) }
        rule.waitForIdle()
        val before = top("項目 15")
        tap("追加")
        assertEquals(before, top("項目 15"), 0.5f)
        // 足された項目へは動かない（末尾は枠の外）。
        assertTrue(!shown("項目 20") || top("項目 20") >= height.toFloat())
    }

    @Test
    fun shrinkingTheViewportKeepsTheLastItemVisible() {
        render()
        // キーボードが出て、見える高さが縮んだのと同じ。
        height = 200
        rule.waitForIdle()
        assertEquals(height - 60f, top("項目 19"), 0.5f)
        height = 300
        rule.waitForIdle()
        assertEquals(height - 60f, top("項目 19"), 0.5f)
    }

    @Test
    fun appendWhileTouchingDoesNotMove() {
        render()
        // 下端にいるまま（24 以内）指で少しだけ引いて、離さずにいる間に項目が来る。
        rule.onRoot().performTouchInput {
            down(1, Offset(160f, 200f))
            moveBy(1, Offset(0f, 12f))
            moveBy(1, Offset(0f, 12f))
        }
        rule.waitForIdle()
        val held = top("項目 19")
        tap("追加")
        assertEquals(held, top("項目 19"), 0.5f)
        rule.onRoot().performTouchInput { up(1) }
        rule.waitForIdle()
        // 離した後も、引き戻さない（足された項目は枠の外）。触っている間に来た項目で下端から離れたので、次の項目も追わない。
        assertEquals(held, top("項目 19"), 0.5f)
        tap("追加")
        assertEquals(held, top("項目 19"), 0.5f)
    }

    @Test
    fun scrollToTopStopsFollowingAndScrollToBottomFollowsAgain() {
        render()
        // JSON の scrollTo で先頭へ。動き終わった位置（上端）で、下端から離れたとする（引き戻さない・次の項目も追わない）。
        tap("先頭へ")
        assertTrue(shown("項目 0"))
        val first = top("項目 0")
        tap("追加")
        assertTrue(shown("項目 0"))
        assertEquals(first, top("項目 0"), 0.5f)
        // scrollTo で最後へ。止まった位置が下端なので、次の項目から追い直す。
        tap("最後へ")
        assertEquals(height - 60f, top("項目 20"), 0.5f)
        tap("追加")
        assertEquals(height - 60f, top("項目 21"), 0.5f)
    }

    @Test
    fun fastFlingUpOnShortRowsDoesNotSnapBack() {
        render(count = 60, row = 20)
        assertEquals(height - 20f, top("項目 59"), 0.5f)
        // 低い行の上へ速く払う（末尾の項目がすぐ枠の外へ出て、慣性で動き続ける）。
        rule.onRoot().performTouchInput { swipe(Offset(160f, 110f), Offset(160f, 295f), 40) }
        rule.waitForIdle()
        assertTrue(!shown("項目 59") || top("項目 59") >= height.toFloat())
        // 止まった位置は下端から離れているので、項目が来ても動かさない。
        val seen = (0 until 59).map { "項目 $it" }.first { shown(it) && top(it) >= 0f }
        val held = top(seen)
        tap("追加")
        assertEquals(held, top(seen), 0.5f)
    }

    @Test
    fun sectionedListOpensAtTheBottom() {
        render(sectioned = true)
        assertEquals(height - 60f, top("項目 19"), 0.5f)
        tap("追加")
        assertEquals(height - 60f, top("項目 20"), 0.5f)
        assertTrue(issues.isEmpty())
    }

    @Test
    fun topAnchorOpensAtTheTop() {
        render(anchor = "top")
        assertTrue(shown("項目 0"))
        assertFalse(shown("項目 19"))
        tap("追加")
        assertTrue(shown("項目 0"))
    }
}
