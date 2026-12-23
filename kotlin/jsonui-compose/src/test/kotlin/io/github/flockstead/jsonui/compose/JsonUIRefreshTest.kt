package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.concurrent.atomic.AtomicInteger

/** 引っ張って更新（`onRefresh`。仕様 14.1 節）。判定そのものはコアの `JsonUIRefreshRule` のテストで確かめる。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIRefreshTest {
    @get:Rule
    val rule = createComposeRule()

    /** 縦の list を先頭から大きく引いて離すと、列が 1 回だけ実行される。 */
    @Test
    fun pullingAVerticalListRunsTheList() {
        val document = JsonUIDocument.parse(
            """{"state":{"n":0},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
              {"type":"text","props":{"text":"n=${'$'}{state.n}"}},
              {"type":"list","props":{"items":["a","b","c"],"width":"fill","height":"fill"},
               "template":{"type":"text","props":{"text":"item ${'$'}{item}"}},
               "onRefresh":{"type":"setState","path":"n","value":"${'$'}{state.n + 1}"}}
            ]}}""",
        )
        rule.setContent { JsonUIView(document, Modifier.fillMaxSize()) }
        rule.onNodeWithText("n=0").assertExists()
        rule.onNodeWithText("item a").performTouchInput {
            swipe(start = Offset(centerX, top + 1f), end = Offset(centerX, top + 1500f), durationMillis = 400)
        }
        rule.waitUntil(timeoutMillis = 2_000) {
            rule.onAllNodesWithTextCount("n=1") == 1
        }
        rule.waitForIdle()
        rule.onNodeWithText("n=1").assertExists()
    }

    /**
     * 取得の間はインジケータを出し続け、終わったら消す。取得は 1 回だけで、列（中身）は引く前の位置に戻っている（#237）。
     * 取得はテストが止めておき、出ていることを見てから終わらせる。
     */
    @Test
    fun theIndicatorStaysWhileRunningThenGoesAwayAndTheListStaysPut() {
        val document = JsonUIDocument.parse(
            """{"state":{"n":0},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
              {"type":"text","props":{"text":"n=${'$'}{state.n}"}},
              {"type":"list","props":{"items":["a","b","c"],"width":"fill","height":"fill"},
               "template":{"type":"text","props":{"text":"item ${'$'}{item}"}},
               "onRefresh":[
                 {"type":"setState","path":"n","value":"${'$'}{state.n + 1}"},
                 {"type":"request","request":{"endpoint":"feed.reload"}}]}
            ]}}""",
        )
        val gate = CompletableDeferred<Unit>()
        val calls = AtomicInteger(0)
        val fetcher = JsonUIDataFetcher {
            calls.incrementAndGet()
            gate.await()
            JsonValue.Null
        }
        rule.setContent { JsonUIConfiguration(dataFetcher = fetcher) { JsonUIView(document, Modifier.fillMaxSize()) } }
        val before = rule.onNodeWithText("item a").getUnclippedBoundsInRoot()
        rule.onNodeWithText("item a").performTouchInput {
            swipe(start = Offset(centerX, top + 1f), end = Offset(centerX, top + 1500f), durationMillis = 400)
        }
        // 列が走り出した（n が増えた）ことと、取得まで届いたことを分けて見る。
        rule.waitUntil(timeoutMillis = 5_000) { rule.onAllNodesWithTextCount("n=1") == 1 }
        rule.waitUntil(timeoutMillis = 5_000) { calls.get() == 1 }
        // 取得が終わるまでは、インジケータが出たまま（回り続けるので waitForIdle は使わない）。
        rule.mainClock.advanceTimeBy(1_000)
        rule.onNodeWithTag(REFRESH_INDICATOR_TAG).assertExists()
        // 取得中も中身は動かさない（インジケータだけが上から下りる）。
        assertEquals(before, rule.onNodeWithText("item a").getUnclippedBoundsInRoot())

        gate.complete(Unit)
        rule.waitUntil(timeoutMillis = 5_000) { rule.onAllNodes(hasTestTag(REFRESH_INDICATOR_TAG)).fetchSemanticsNodes().isEmpty() }
        rule.waitForIdle()
        assertEquals(before, rule.onNodeWithText("item a").getUnclippedBoundsInRoot())
        assertEquals(1, calls.get())
    }

    /** 画面の本体が list だけでも、先頭の項目から引いて離すと列が走る。 */
    @Test
    fun pullingARootListRunsTheList() {
        val document = JsonUIDocument.parse(
            """{"state":{"n":0},"body":{"type":"list","props":{"items":["a","b","c"],"width":"fill","height":"fill"},
               "template":{"type":"text","props":{"text":"item ${'$'}{item} n=${'$'}{state.n}"}},
               "onRefresh":{"type":"setState","path":"n","value":"${'$'}{state.n + 1}"}}}""",
        )
        rule.setContent { JsonUIView(document, Modifier.fillMaxSize()) }
        rule.onNodeWithText("item a n=0").performTouchInput {
            swipe(start = Offset(centerX, centerY), end = Offset(centerX, centerY + 1500f), durationMillis = 400)
        }
        rule.waitUntil(timeoutMillis = 5_000) { rule.onAllNodesWithTextCount("item a n=1") == 1 }
    }

    /** 本体が list だけで、onRefresh が request 1 つ（配列でない）でも、取得が呼ばれ、報告は出ない。 */
    @Test
    fun pullingARootListWithASingleRequestFetches() {
        val document = JsonUIDocument.parse(
            """{"body":{"type":"list","props":{"items":["a","b","c"],"width":"fill","height":"fill"},
               "template":{"type":"text","props":{"text":"item ${'$'}{item}"}},
               "onRefresh":{"type":"request","request":{"endpoint":"feed.reload"}}}}""",
        )
        val calls = AtomicInteger(0)
        val issues = mutableListOf<String>()
        val fetcher = JsonUIDataFetcher {
            calls.incrementAndGet()
            JsonValue.Null
        }
        rule.setContent {
            JsonUIConfiguration(dataFetcher = fetcher, issueReporter = { issues += it.toString() }) { JsonUIView(document, Modifier.fillMaxSize()) }
        }
        rule.onNodeWithText("item a").performTouchInput {
            swipe(start = Offset(centerX, top + 1f), end = Offset(centerX, top + 1500f), durationMillis = 400)
        }
        // 条件にテストの変数だけを書くと、待つ間に描画のスレッドの仕事（列を走らせるコルーチン）が進まない。
        // runOnIdle で毎回そこまで進めてから見る。
        rule.waitUntil(timeoutMillis = 5_000) { rule.runOnIdle { calls.get() } == 1 }
        assertEquals(emptyList<String>(), issues)
    }

    /** 少しだけ引いて離したら、実行しない。 */
    @Test
    fun aShortPullDoesNothing() {
        val document = JsonUIDocument.parse(
            """{"state":{"n":0},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
              {"type":"text","props":{"text":"n=${'$'}{state.n}"}},
              {"type":"list","props":{"items":["a","b","c"],"width":"fill","height":"fill"},
               "template":{"type":"text","props":{"text":"item ${'$'}{item}"}},
               "onRefresh":{"type":"setState","path":"n","value":"${'$'}{state.n + 1}"}}
            ]}}""",
        )
        rule.setContent { JsonUIView(document, Modifier.fillMaxSize()) }
        rule.onNodeWithText("item a").performTouchInput {
            swipe(start = Offset(centerX, top + 1f), end = Offset(centerX, top + 20f), durationMillis = 200)
        }
        rule.waitForIdle()
        rule.onNodeWithText("n=0").assertExists()
    }

    /** 横の list に書いた onRefresh は無視し、描き直しても 1 回だけ報告する。 */
    @Test
    fun aHorizontalListReportsOnce() {
        val document = JsonUIDocument.parse(
            """{"body":{"type":"list","props":{"items":["a"],"axis":"horizontal"},
               "template":{"type":"text","props":{"text":"item ${'$'}{item}"}},
               "onRefresh":{"type":"setState","path":"n","value":1}}}""",
        )
        val issues = mutableListOf<String>()
        rule.setContent { JsonUIConfiguration(issueReporter = { issues += it.key }) { JsonUIView(document) } }
        rule.onNodeWithText("item a").assertExists()
        rule.waitForIdle()
        assertEquals(1, issues.count { it == "invalidNode@body.onRefresh" })
    }

    private fun ComposeContentTestRule.onAllNodesWithTextCount(text: String): Int = onAllNodes(hasText(text)).fetchSemanticsNodes().size
}
