package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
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
 * `scrollTo`（仕様 9 節）で動いた量が、指で動かしたときと同じに外の入れ子のスクロールへ届くか（大きなタイトルのバーの縮み・
 * `scrollEdge` の背景。仕様 1.4 節。SwiftUI は中身の位置で決めるので、`scrollTo` でも同じに動く）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class JsonUIScrollToEchoTest {
    @get:Rule
    val rule = createComposeRule()

    /** 外で受けた量。先へ進むと pre の y が負になる。広げる分（post の available の y が正）は渡さない（iOS の scrollTo と同じ）。 */
    private class Recorder : NestedScrollConnection {
        var pre = 0f
        var postConsumed = 0f
        var release = false

        override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
            pre += available.y
            return Offset.Zero
        }

        override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
            postConsumed += consumed.y
            if (available.y > 0f) release = true
            return Offset.Zero
        }
    }

    private val recorder = Recorder()

    private fun render(content: String, target: String, animated: Boolean) {
        val document = JsonUIDocument.parse(
            """{"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
                {"type":"row","children":[
                  {"type":"button","props":{"title":"下へ"},"onTap":{"type":"scrollTo","target":"$target","to":"bottom","animated":$animated}},
                  {"type":"button","props":{"title":"上へ"},"onTap":{"type":"scrollTo","target":"$target","to":"top","animated":$animated}}
                ]}, $content
            ]}}""",
        )
        rule.setContent {
            Box(Modifier.size(320.dp, 300.dp).nestedScroll(recorder)) { JsonUIView(document, Modifier.fillMaxSize()) }
        }
    }

    private fun tap(title: String) {
        rule.onNodeWithText(title).performClick()
        rule.waitForIdle()
    }

    /** 高さ 60 の行を 20 個（1,200dp）並べた scroll。 */
    private val scroll: String = (0 until 20).joinToString(",", """{"type":"scroll","id":"s","props":{"width":"fill","height":"fill"},"children":[""", "]}") {
        """{"type":"text","props":{"text":"行 $it","height":60,"width":60}}"""
    }

    private val list: String = (0 until 50).joinToString(",", """{"type":"list","id":"l","props":{"items":[""", "") { """{"id":$it}""" } +
        """],"key":"id","width":"fill","height":"fill"},"template":{"type":"text","props":{"text":"項目 ${'$'}{item.id}","height":60,"width":60}}}"""

    /** 先頭の子（高さ 40）が貼り付く scroll。その後に高さ 60 の行を 20 個並べる。 */
    private val stickyScroll: String = (0 until 20).joinToString(
        "",
        """{"type":"scroll","id":"s","props":{"width":"fill","height":"fill"},"children":[{"type":"text","sticky":true,"props":{"text":"見出し","height":40,"width":"fill"}}""",
        "]}",
    ) { """,{"type":"text","props":{"text":"行 $it","height":60,"width":60}}""" }

    /** 見出し（高さ 40）のあるかたまり 1 つの list（高さ 60 の項目を 50 個）。見出しは先頭から貼り付いている。 */
    private val sectionedList: String = (0 until 50).joinToString(",", """{"type":"list","id":"l","props":{"items":[""", "") { """{"id":$it,"g":"節"}""" } +
        """],"key":"id","section":"g","width":"fill","height":"fill"},
            "sectionHeader":{"type":"text","props":{"text":"見出し","height":40,"width":"fill"}},
            "template":{"type":"text","props":{"text":"項目 ${'$'}{item.id}","height":60,"width":60}}}"""

    /** [exact] なら、戻したときの差し引きが 0 に戻ることも見る（Lazy の並びは、遠くへ飛ぶと量を枠の高さで見積もる）。 */
    private fun assertEchoes(exact: Boolean = true) {
        tap("下へ")
        // 動いた量は、先にバーへ（pre）、残りとして外へ（post）渡す。どちらも先へ進む向き（負）。
        assertTrue("pre=${recorder.pre}", recorder.pre < -100f)
        assertEquals(recorder.pre, recorder.postConsumed, 1f)
        assertTrue(!recorder.release)
        tap("上へ")
        // 先頭へ戻したら、差し引きで 0 に戻る。縮んだバーを広げる分は渡さない。
        if (exact) assertEquals(0f, recorder.postConsumed, 1f) else assertTrue(recorder.postConsumed > recorder.pre)
        assertTrue(!recorder.release)
    }

    @Test
    fun scrollEchoesWithoutAnimation() {
        render(scroll, "s", animated = false)
        assertEchoes()
    }

    @Test
    fun scrollEchoesWithAnimation() {
        render(scroll, "s", animated = true)
        assertEchoes()
    }

    @Test
    fun listEchoes() {
        render(list, "l", animated = true)
        assertEchoes(exact = false)
    }

    /** 貼り付いた子があっても、動いた量が外へ届く（貼り付いた子は本当の位置に描いていないので、動いた量を測るのに使わない）。 */
    @Test
    fun aScrollWithAPinnedChildEchoes() {
        render(stickyScroll, "s", animated = true)
        assertEchoes(exact = false)
    }

    /** 見出しが貼り付いている list でも、動いた量が外へ届く。 */
    @Test
    fun aSectionedListEchoes() {
        render(sectionedList, "l", animated = true)
        assertEchoes(exact = false)
    }
}
