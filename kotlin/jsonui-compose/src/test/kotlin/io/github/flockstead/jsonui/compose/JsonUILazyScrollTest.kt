package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 自分でスクロールする縦の `scroll` は、`sticky` を書いた子が無くても見えている所の子だけを描き、遠くの子の `onAppear` は
 * 画面に入るまで走らない（仕様 13 節）。中身の幅を取る縦の `scroll`（`row` の中で `width` が無い・外側の横の `scroll` の中）は、
 * `sticky` を書いた子が無ければ子を全部描く（iOS と同じ材料で決める。iOS は `LazyScrollTests` が見る）。
 * 先頭の高さ 0 の子（`visible` が偽・空の `column`）は、上端の位置を狂わせない（`JsonUILazyTop`）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class JsonUILazyScrollTest {
    @get:Rule
    val rule = createComposeRule()

    private val built = mutableSetOf<String>()

    private fun shown(text: String): Boolean = rule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    /** 40 行の縦の scroll（[scrollProps] を足す）を [wrap] で包んで描く。行 30 の `onAppear` が `state.seen` を真にする。 */
    private fun render(scrollProps: String, wrap: (String) -> String) {
        val rows = (1..40).joinToString(",") { index ->
            val appear = if (index == 30) ""","onAppear":{"type":"setState","path":"seen","value":true}""" else ""
            """{"type":"probe","props":{"text":"行 $index","height":100}$appear}"""
        }
        val scroll = """{"type":"scroll","props":{$scrollProps},"children":[$rows]}"""
        val document = JsonUIDocument.parse(
            """{"state":{"seen":false},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
              {"type":"text","props":{"text":"見た ${'$'}{state.seen}","height":20}},
              ${wrap(scroll)}
            ]}}""",
        )
        val probe: JsonUIComponentBuilder = { node ->
            val text = node.props.string("text") ?: ""
            built += text
            BasicText(text)
        }
        rule.setContent {
            JsonUIConfiguration(components = JsonUIComponents(mapOf("probe" to probe))) {
                Box(Modifier.size(320.dp, 300.dp)) { JsonUIView(document, Modifier.fillMaxSize()) }
            }
        }
        rule.waitForIdle()
    }

    private fun scrollDown() {
        rule.onNode(hasScrollAction()).performTouchInput {
            swipe(start = Offset(centerX, height - 5f), end = Offset(centerX, 5f), durationMillis = 300)
        }
        rule.waitForIdle()
    }

    @Test
    fun verticalScrollDrawsOnlyVisibleChildren() {
        render(""""width":"fill","height":"fill"""") { it }
        assertFalse("開いた直後に遠くの子を作った", "行 30" in built)
        assertTrue("開いた直後に画面の外の子まで作った（${built.size} 個）", built.size < 20)
        assertTrue("開いた直後に遠くの子の onAppear が走った", shown("見た false"))
        repeat(20) { if (!shown("見た true")) scrollDown() }
        assertTrue("画面に入った子の onAppear が走らない", shown("見た true"))
    }

    @Test
    fun scrollHuggingWidthInRowDrawsAllChildren() {
        render(""""height":"fill"""") { """{"type":"row","props":{"width":"fill","height":"fill"},"children":[$it]}""" }
        assertTrue("row の中で幅を取る scroll が子を全部描かない（${built.size} 個）", built.size == 40)
        assertTrue(shown("見た true"))
    }

    @Test
    fun scrollInsideHorizontalScrollDrawsAllChildren() {
        // 幅を決めた row を挟んでも、外側の横の scroll の中なら全部描く（iOS の jsonUIScrollingAxes と同じ範囲）。
        render(""""width":200,"height":"fill"""") {
            """{"type":"scroll","props":{"axis":"horizontal","width":"fill","height":"fill"},"children":[
              {"type":"row","props":{"width":300,"height":"fill"},"children":[$it]}
            ]}"""
        }
        assertTrue("横の scroll の中の縦の scroll が子を全部描かない（${built.size} 個）", built.size == 40)
        assertTrue(shown("見た true"))
    }

    /** 先頭に [leading] の子を置き、`scrollThreshold` 30 で様子を書く縦の scroll。上に「出す」ボタン（`state.banner` を真にする）。 */
    private fun renderLeading(leading: String) {
        val rows = (0 until 30).joinToString("") { """,{"type":"text","props":{"text":"行 $it","height":100}}""" }
        val document = JsonUIDocument.parse(
            """{"state":{"banner":false,"lp":{"scrolled":false}},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
              {"type":"button","props":{"title":"出す"},"onTap":{"type":"setState","path":"banner","value":true}},
              {"type":"text","props":{"text":"様子 ${'$'}{state.lp.scrolled}","height":20}},
              {"type":"scroll","props":{"scrollState":"lp","scrollThreshold":30,"width":"fill","height":"fill"},"children":[$leading$rows]}
            ]}}""",
        )
        rule.setContent { Box(Modifier.size(320.dp, 400.dp)) { JsonUIView(document, Modifier.fillMaxSize()) } }
        rule.waitForIdle()
    }

    private val banner = """{"type":"text","visible":"${'$'}{state.banner}","props":{"text":"お知らせ","height":50}}"""

    @Test
    fun hiddenFirstChildShowsAtTopWhenItAppears() {
        // LazyColumn は先頭の高さ 0 の項目を通り過ぎたとみなす。出てきたら上の外に置かず、上端に見せる。
        renderLeading(banner)
        rule.onNodeWithText("行 0").assertIsDisplayed()
        rule.onNodeWithText("出す").performClick()
        rule.waitForIdle()
        rule.onNodeWithText("お知らせ").assertIsDisplayed()
        rule.onNodeWithText("行 0").assertIsDisplayed()
        assertTrue(shown("様子 false"))
    }

    @Test
    fun hiddenChildAfterEmptyColumnShowsAtTopWhenItAppears() {
        renderLeading("""{"type":"column","children":[]},$banner""")
        rule.onNodeWithText("出す").performClick()
        rule.waitForIdle()
        rule.onNodeWithText("お知らせ").assertIsDisplayed()
        assertTrue(shown("様子 false"))
    }

    @Test
    fun zeroHeightFirstChildDoesNotLookScrolled() {
        renderLeading("""{"type":"column","children":[]}""")
        assertTrue("先頭の空の column で、開いた直後に送ったことになった", shown("様子 false"))
    }

    @Test
    fun hiddenFirstChildrenDoNotLookScrolled() {
        // 出ていない子が先頭に 0・1・2 個。どれも開いた直後は送っていない。
        listOf(0, 1, 2).forEach { hidden ->
            val leading = (0 until hidden).joinToString("") { """{"type":"text","visible":false,"props":{"text":"隠す $it","height":50}},""" }
            renderLeadingOnce(leading)
            assertTrue("出ていない子が $hidden 個のとき、開いた直後に送ったことになった", shown("様子 false"))
        }
    }

    /** setContent は 1 つのテストで 1 回だけなので、[hiddenFirstChildrenDoNotLookScrolled] は中身を差し替えて描く。 */
    private var leadingContent: MutableState<String>? = null

    private fun renderLeadingOnce(leading: String) {
        val state = leadingContent
        if (state != null) {
            state.value = leading
            rule.waitForIdle()
            return
        }
        val content = mutableStateOf(leading)
        leadingContent = content
        rule.setContent {
            val rows = (0 until 30).joinToString("") { """,{"type":"text","props":{"text":"行 $it","height":100}}""" }
            val document = remember(content.value) {
                JsonUIDocument.parse(
                    """{"state":{"lp":{"scrolled":false}},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
                      {"type":"text","props":{"text":"様子 ${'$'}{state.lp.scrolled}","height":20}},
                      {"type":"scroll","props":{"scrollState":"lp","scrollThreshold":30,"width":"fill","height":"fill"},"children":[${content.value}{"type":"text","props":{"text":"先頭","height":10}}$rows]}
                    ]}}""",
                )
            }
            key(content.value) { Box(Modifier.size(320.dp, 400.dp)) { JsonUIView(document, Modifier.fillMaxSize()) } }
        }
        rule.waitForIdle()
    }
}
