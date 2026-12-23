package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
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
 * 貼り付く見出しのある並び（`sticky` のある `scroll`・`sectionHeader` のある `list`）の `scrollState`（仕様 13.8 節）。
 * 見出しが上端に貼り付いている間も、位置は中身の動いた量に追従する（同じスクロールの量なら iOS と同じ `scrolled`・`direction`）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class JsonUIStickyScrollStateTest {
    @get:Rule
    val rule = createComposeRule()

    /** 上に様子（`scrolled`/`direction`）を出す文字、その下に枠いっぱいの [content] を置いた画面。 */
    private fun render(content: String) {
        val document = JsonUIDocument.parse(
            """{"state":{"s":{"scrolled":false,"direction":"none"}},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
                {"type":"text","props":{"text":"様子 ${'$'}{state.s.scrolled}/${'$'}{state.s.direction}","height":20}}, $content
            ]}}""",
        )
        rule.setContent { Box(Modifier.size(320.dp, 300.dp)) { JsonUIView(document, Modifier.fillMaxSize()) } }
        rule.waitForIdle()
    }

    /** 上の文字が出している様子。 */
    private fun state(): String =
        rule.onNode(hasText("様子", substring = true)).fetchSemanticsNode().config[SemanticsProperties.Text].joinToString("") { it.text }

    private fun shown(text: String): Boolean = rule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    /** [distance] px だけスクロールさせる（正は先へ、負は戻す。ゆっくりなぞって、はじかない）。 */
    private fun scrollBy(distance: Float) {
        rule.onNode(hasScrollAction()).performTouchInput {
            // 先へ送るときは下端の近くから上へ、戻すときは上端の近くから下へなぞる（枠の外へ出てもよい）。
            val from = if (distance > 0f) height - 5f else 5f
            swipe(start = Offset(centerX, from), end = Offset(centerX, from - distance), durationMillis = 2_000)
        }
        rule.waitForIdle()
    }

    /** 上の子 200・タブ 50（[sticky] なら貼り付く）・行 100 × 40 の `scroll`。`scrolled` の境目は 300。 */
    private fun scroll(sticky: String): String {
        val rows = (0 until 40).joinToString("") { """,{"type":"text","props":{"text":"行 $it","height":100}}""" }
        return """{"type":"scroll","props":{"scrollState":"s","scrollThreshold":300,"width":"fill","height":"fill"},"children":[
            {"type":"text","props":{"text":"前","height":200}},
            {"type":"text","sticky":$sticky,"props":{"text":"タブ🍰","height":50,"width":"fill","background":"#FFFFFF"}}$rows
        ]}"""
    }

    /** 見出し（高さ 40）で 20 項目ずつに区切った、高さ 60 の項目 60 個の `list`。`scrolled` の境目は 300。 */
    private fun sectionedList(): String {
        val items = (0 until 60).joinToString(",") { """{"id":$it,"g":"節 が${it / 20}"}""" }
        return """{"type":"list","props":{"items":[$items],"key":"id","section":"g","scrollState":"s","scrollThreshold":300,
            "width":"fill","height":"fill"},
            "sectionHeader":{"type":"text","props":{"text":"${'$'}{item.g}","height":40,"width":"fill","background":"#FFFFFF"}},
            "template":{"type":"text","props":{"text":"項目 ${'$'}{item.id}","height":60}}}"""
    }

    /** 1,000dp 送ると境目（300）を越えて `scrolled` が真・`direction` が down、そこから 100dp 戻すと up になる。 */
    private fun assertFollows(content: String) {
        render(content)
        assertEquals("様子 false/none", state())
        // mdpi なので px = dp。なぞり始めの遊びの分だけ少なく動くが、境目は大きく越える。
        scrollBy(1_000f)
        assertEquals("様子 true/down", state())
        scrollBy(-100f)
        assertEquals("様子 true/up", state())
    }

    /** 対照: 貼り付く子が無ければ（`sticky` が偽でも、並びは同じ遅延の並び）、動いた量どおりになる。 */
    @Test
    fun aLazyScrollWithoutAPinnedChildFollowsTheOffset() {
        assertFollows(scroll(sticky = "false"))
    }

    /** 貼り付く子が上端に貼り付いた後も、位置は動いた量に追従する。 */
    @Test
    fun aScrollWithAPinnedChildFollowsTheOffset() {
        assertFollows(scroll(sticky = "true"))
    }

    /** 見出しのある `list`（最初の見出しは先頭から貼り付いている）でも、位置は動いた量に追従する。 */
    @Test
    fun aSectionedListFollowsTheOffset() {
        assertFollows(sectionedList())
    }

    /**
     * 遠くへ飛んで（見えている項目の平均の高さから位置を置く）から、置いた位置より多く戻しても、先頭の子が見えるまでは先頭と
     * みなさない（`JsonUILazyOffset` の下限は、dp にしても 0.5 を越える）。密度 3 の画面で確かめる（mdpi では 1px = 1dp なので隠れる）。
     */
    @Test
    @Config(sdk = [34], qualifiers = "w360dp-h640dp-xxhdpi")
    fun aFlooredOffsetIsNotTheTopOnADenseScreen() {
        // 低い子 30・高い子 300 × 10・低い子 30 × 50（dp）。貼り付く子は無い（最初の子の `sticky` が偽で、遅延の並びになる）。
        // 出たときに 40 番目の子へ動きなしで飛ぶ: 置く位置は 40 × 30 = 1,200dp、本当の位置は 30 + 3,000 + 29 × 30 = 3,900dp。
        val heights = listOf(30) + List(10) { 300 } + List(50) { 30 }
        val children = heights.withIndex().joinToString(",") { (index, height) ->
            val first = if (index == 0) ""","sticky":false,"onAppear":{"type":"scrollTo","target":"s","key":"c40","animated":false}""" else ""
            """{"type":"text","id":"c$index"$first,"props":{"text":"子 $index","height":$height}}"""
        }
        render("""{"type":"scroll","id":"s","props":{"scrollState":"s","width":"fill","height":"fill"},"children":[$children]}""")
        assertTrue("40 番目の子へ飛んでいない", shown("子 40") && !shown("子 0"))
        // 200dp（600px）ずつ 8 回、合わせて 1,600dp 弱を戻す（置いた 1,200dp より多く、本当の位置 3,900dp より少ない）。
        repeat(8) { scrollBy(-600f) }
        assertTrue("先頭まで戻ってしまった", !shown("子 0"))
        assertEquals("様子 true/up", state())
    }
}
