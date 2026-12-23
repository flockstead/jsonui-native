package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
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

/** 縦の `scroll` の子に書いた `sticky`（仕様 1.1 節）。スクロールしたあとの、描いた枠の位置で確かめる。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class JsonUIStickyTest {
    @get:Rule
    val rule = createComposeRule()

    /** 前に 100dp の子、[headers] の見出し（高さ 40）のそれぞれの後に 60dp の行を 10 個ずつ並べた画面。 */
    private fun document(sticky: String, headers: List<String>): JsonUIDocument {
        val children = buildList {
            add("""{"type":"text","props":{"text":"前","height":100}}""")
            headers.forEachIndexed { h, header ->
                add("""{"type":"text","sticky":$sticky,"props":{"text":"$header","height":40,"width":"fill","background":"#FFFFFF"}}""")
                repeat(10) { add("""{"type":"text","props":{"text":"行 $h-$it","height":60}}""") }
            }
        }
        return JsonUIDocument.parse(
            """{"body":{"type":"scroll","props":{"width":"fill","height":"fill"},"children":[${children.joinToString(",")}]}}""",
        )
    }

    private fun render(document: JsonUIDocument) {
        rule.setContent { Box(Modifier.size(320.dp, 300.dp)) { JsonUIView(document, Modifier.fillMaxSize()) } }
    }

    /** 下から上へなぞって、[distance] px だけスクロールさせる（ゆっくり動かして、はじかない）。 */
    private fun scrollBy(distance: Float) {
        // 画面は 300dp の高さで左上に置くので、その中の下端近くから始める（mdpi なので px = dp）。
        rule.onNode(hasScrollAction()).performTouchInput {
            swipe(start = Offset(centerX, 295f), end = Offset(centerX, 295f - distance), durationMillis = 2_000)
        }
        rule.waitForIdle()
    }

    private fun top(text: String): Float = rule.onNodeWithText(text).getUnclippedBoundsInRoot().top.value

    @Test
    fun aStickyChildStaysAtTheTop() {
        render(document("true", listOf("見出し🌏")))
        assertEquals(100f, top("見出し🌏"), 0.5f)
        scrollBy(250f)
        assertEquals(0f, top("見出し🌏"), 0.5f)
        // 本文はその下を通っている（スクロールした）。
        assertTrue(top("行 0-1") < 100f + 40f + 60f)
    }

    /** 貼り付かない（false）ときは、同じだけスクロールすると見出しも上へ出ていく（上の確かめが空振りしていない）。 */
    @Test
    fun aChildWithoutStickyScrollsAway() {
        render(document("false", listOf("見出し🌏")))
        scrollBy(250f)
        // 見えている所だけを描くので、外へ出た見出しは、もう描いていないか、上へ出ている。
        val header = rule.onAllNodesWithText("見出し🌏").fetchSemanticsNodes()
        assertTrue("見出しがスクロールしていない: ${header.map { it.boundsInRoot }}", header.all { it.boundsInRoot.top < -50f })
        // 本文はスクロールしている。
        assertTrue(top("行 0-3") < 100f + 40f + 180f - 50f)
    }

    /** 次の貼り付く子が来ると、前の見出しは押し出され、次の見出しが上端に残る。 */
    @Test
    fun theNextStickyChildPushesThePreviousOne() {
        render(document("true", listOf("が", "❤️")))
        // 2 つ目の見出しは 100 + 40 + 600 = 740dp から。それより 100dp 先までスクロールする。
        scrollBy(840f)
        assertEquals(0f, top("❤️"), 0.5f)
        rule.onNodeWithText("が").assertDoesNotExist()
    }

    /**
     * `scrollTo` で節の子へ動かすと、子の上端は貼り付いた見出しの直下に来る（見出しの裏に潜らない。仕様 9 節）。
     * 見出しそのものへは手前で止めず、上端に合わせる。
     */
    @Test
    fun scrollToStopsBelowThePinnedHeader() {
        fun screen(key: String, animated: Boolean): JsonUIDocument {
            val rows = (0 until 10).joinToString("") { """,{"type":"text","id":"r$it","props":{"text":"行 が$it","height":60}}""" }
            val first = """{"type":"text","props":{"text":"前","height":100},"onAppear":{"type":"scrollTo","target":"s","key":"$key","animated":$animated}}"""
            val header = """{"type":"text","id":"h","sticky":true,"props":{"text":"見出し🍰","height":40,"width":"fill","background":"#FFFFFF"}}"""
            return JsonUIDocument.parse("""{"body":{"type":"scroll","id":"s","props":{"width":"fill","height":"fill"},"children":[$first,$header$rows]}}""")
        }
        render(screen("r5", animated = false))
        rule.waitForIdle()
        assertEquals(0f, top("見出し🍰"), 0.5f)
        assertEquals(40f, top("行 が5"), 0.5f)
    }

    /** 動きを付けても（500 ミリ秒かけて動く）、着いた所は同じ。描いていない遠い子へも、見積もってから合わせる。 */
    @Test
    fun animatedScrollToStopsBelowThePinnedHeader() {
        fun screen(key: String): JsonUIDocument {
            val rows = (0 until 20).joinToString("") { """,{"type":"text","id":"r$it","props":{"text":"行 が$it","height":60}}""" }
            val first = """{"type":"text","props":{"text":"前","height":100},"onAppear":{"type":"scrollTo","target":"s","key":"$key"}}"""
            val header = """{"type":"text","id":"h","sticky":true,"props":{"text":"見出し🍰","height":40,"width":"fill","background":"#FFFFFF"}}"""
            return JsonUIDocument.parse("""{"body":{"type":"scroll","id":"s","props":{"width":"fill","height":"fill"},"children":[$first,$header$rows]}}""")
        }
        render(screen("r12"))
        rule.waitForIdle()
        assertEquals(0f, top("見出し🍰"), 0.5f)
        assertEquals(40f, top("行 が12"), 0.5f)
    }

    /**
     * 同じ向きの scroll の中（高さに上限が無い）では、sticky を書いても LazyColumn を入れ子にせず、今までどおりに並べる
     * （Compose は上限の無い向きの Lazy の並びで例外を投げる。壊れても落ちない）。
     */
    @Test
    fun aStickyChildInsideAnotherScrollIsLaidOutPlainly() {
        val document = JsonUIDocument.parse(
            """{"body":{"type":"scroll","props":{"width":"fill","height":"fill"},"children":[
              {"type":"scroll","children":[
                {"type":"text","props":{"text":"前","height":100}},
                {"type":"text","sticky":true,"props":{"text":"見出し","height":40}},
                {"type":"text","props":{"text":"後","height":60}}
              ]}
            ]}}""",
        )
        render(document)
        assertEquals(100f, top("見出し"), 0.5f)
        assertEquals(140f, top("後"), 0.5f)
    }
}
