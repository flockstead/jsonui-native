package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `scroll` が `scrollState` に様子を書いても、その値を読まない子は組み立て直さない（見出しの画面で、開いた直後の最初の書き込みや
 * スクロールのたびに、スクロールの中身全体を組み立て直さない）。様子を読む子（`visible`・文字）は新しい値で描く。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class JsonUIScrollStateRedrawTest {
    @get:Rule
    val rule = createComposeRule()

    private fun shown(text: String): Boolean = rule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    /**
     * 子の `visible` が `scrollState` を読む `scroll`（[sticky] なら貼り付く見出しのある並び）。読まない子の描いた回数を数える。
     * 縦の scroll は遅延の並びで、画面の外に出た項目を捨てて作り直すので、数える部品は 1 つだけにし、送るあいだずっと画面に残す
     * （貼り付く並びなら見出しの中、そうでなければ画面より高い行の中）。
     */
    private fun render(sticky: Boolean): () -> Int {
        val rows = (0 until 30).joinToString("") { """,{"type":"text","props":{"text":"行 $it","height":100}}""" }
        val document = JsonUIDocument.parse(
            """{"state":{"lp":{"scrolled":false,"direction":"none"}},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
              {"type":"text","props":{"text":"様子 ${'$'}{state.lp.scrolled}","height":20}},
              {"type":"scroll","props":{"scrollState":"lp","scrollThreshold":300,"width":"fill","height":"fill"},"children":[
                {"type":"text","visible":"${'$'}{state.lp.scrolled}","props":{"text":"送った🍰","height":40}},
                {"type":"text","visible":"${'$'}{!state.lp.scrolled}","props":{"text":"先頭","height":40}},
                {"type":"row"${if (sticky) ""","sticky":true""" else ""","props":{"height":800}"""},"children":[{"type":"column","children":[{"type":"counter"}]}]}
                $rows
              ]}
            ]}}""",
        )
        var draws = 0
        val counter: JsonUIComponentBuilder = {
            draws += 1
            BasicText("数える")
        }
        rule.setContent {
            JsonUIConfiguration(components = JsonUIComponents(mapOf("counter" to counter))) {
                Box(Modifier.size(320.dp, 300.dp)) { JsonUIView(document, Modifier.fillMaxSize()) }
            }
        }
        rule.waitForIdle()
        return { draws }
    }

    private fun scrollBy(distance: Float) {
        rule.onNode(hasScrollAction()).performTouchInput {
            val from = if (distance > 0f) height - 5f else 5f
            swipe(start = Offset(centerX, from), end = Offset(centerX, from - distance), durationMillis = 2_000)
        }
        rule.waitForIdle()
    }

    private fun check(sticky: Boolean) {
        val draws = render(sticky)
        // 開いた直後に、もう一度描かない。
        assertEquals(1, draws())
        assertTrue(shown("様子 false"))
        assertTrue(shown("先頭"))
        assertTrue(!shown("送った🍰"))
        // 境目を越えて送ると、様子を読む子だけが替わる（高い行は画面に残る所まで送る）。
        scrollBy(if (sticky) 1_000f else 600f)
        assertTrue(shown("様子 true"))
        scrollBy(-2_000f)
        assertTrue(shown("様子 false"))
        assertTrue(shown("先頭"))
        assertTrue(!shown("送った🍰"))
        assertEquals(1, draws())
    }

    @Test
    fun scrollStateWritesLeaveNonReadersAlone() = check(sticky = false)

    @Test
    fun stickyScrollStateWritesLeaveNonReadersAlone() = check(sticky = true)
}
