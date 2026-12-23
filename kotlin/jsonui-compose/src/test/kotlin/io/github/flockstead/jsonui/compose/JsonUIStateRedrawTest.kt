package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUIStateReads
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `state` が変わったときは、変わったキーを読むノードだけを描き直す（仕様 2.2 節。SwiftUI の `JsonUIStateRedrawTests` と同じ項目）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIStateRedrawTest {
    @get:Rule
    val rule = createComposeRule()

    private fun reads(json: String): JsonUIStateReads = JsonUIDocument.parse("""{"body":$json}""").body.stateReads

    /** キーが変わると、そのキーを読む範囲の合図だけが進み、[JsonUIScreenModel.revision] は進まない。`state` を値で置き換えると画面ごと。 */
    @Test
    fun stateMovesOnlyTheReadersRevision() = runBlocking {
        val job = Job()
        val scope = CoroutineScope(coroutineContext + job)
        val document = JsonUIDocument.parse("""{"state":{"a":"か","b":1},"body":{"type":"text","props":{"text":"${'$'}{state.a}"}}}""")
        val model = JsonUIScreenModel(document, JsonValue.Object(emptyMap()), scope)
        scope.launch { model.observe() }
        yield()
        try {
            waitUntil { model.revision > 0 }
            val revision = model.revision
            val readsA = reads("""{"type":"text","props":{"text":"${'$'}{state.a}"}}""")
            val readsB = reads("""{"type":"text","props":{"text":"${'$'}{state['b']}"}}""")
            val a = model.stateRevisions.read(readsA)
            val b = model.stateRevisions.read(readsB)
            val all = model.stateRevisions.read(JsonUIStateReads.EVERYTHING)
            model.store.set(JsonValue.Str("が❤️"), JsonPath.of("state", "a"))
            waitUntil { model.stateRevisions.read(readsA) == a + 1 }
            assertEquals(b, model.stateRevisions.read(readsB))
            assertEquals(all + 1, model.stateRevisions.read(JsonUIStateReads.EVERYTHING))
            // 同じ値を書いても進めない。
            model.store.set(JsonValue.Number(1.0), JsonPath.of("state", "b"))
            delay(100)
            assertEquals(b, model.stateRevisions.read(readsB))
            assertEquals(revision, model.revision)
            // state を値で置き換えた: 画面ごと描き直す。
            model.store.set(JsonValue.Number(5.0), JsonPath.of("state"))
            waitUntil { model.revision == revision + 1 }
        } finally {
            job.cancel()
        }
    }

    /**
     * 絞り込みのように 1 つのキーを書くと、そのキーを読む部品は新しい値で描き直し、読まない部品は描き直さない。
     * 子の `visible` が読むキーは、並べる親も描き直す（ここでは `row` で包み、`column` の子は描き直さない）。入力の `bind` も読む。
     */
    @Test
    fun setStateRedrawsOnlyReaders() {
        val document = JsonUIDocument.parse(
            """
            {"state":{"cat":"all","name":"そら"},"body":{"type":"column","children":[
              {"type":"probe","props":{"label":"${'$'}{state.cat}"}},
              {"type":"row","children":[{"type":"text","visible":"${'$'}{state.cat == 'all'}","props":{"text":"すべて表示中"}}]},
              {"type":"counter"},
              {"type":"text","props":{"text":"名前: ${'$'}{state.name}"}},
              {"type":"trigger","onTap":[{"type":"setState","path":"cat","value":"が❤️"}],
               "onLongPress":[{"type":"setState","path":"name","value":"ほし🌟"}]}
            ]}}
            """.trimIndent(),
        )
        val seen = mutableListOf<String>()
        var draws = 0
        var trigger: JsonUICustomNode? = null
        val probe: JsonUIComponentBuilder = { node -> node.props.string("label")?.let { seen += it } }
        val counter: JsonUIComponentBuilder = {
            draws += 1
            BasicText("数える")
        }
        val capture: JsonUIComponentBuilder = { node -> trigger = node }
        rule.setContent {
            JsonUIConfiguration(
                components = JsonUIComponents(mapOf("probe" to probe, "counter" to counter, "trigger" to capture)),
            ) { JsonUIView(document) }
        }
        rule.waitForIdle()
        val before = draws
        assertEquals("all", seen.last())
        rule.onNodeWithText("すべて表示中").assertExists()

        rule.runOnIdle { trigger?.fire("onTap") ?: throw AssertionError("trigger was not drawn") }
        rule.waitForIdle()
        assertEquals("が❤️", seen.last())
        rule.onNodeWithText("すべて表示中").assertDoesNotExist()
        rule.onNodeWithText("名前: そら").assertExists()

        rule.runOnIdle { trigger?.fire("onLongPress") }
        rule.waitForIdle()
        rule.onNodeWithText("名前: ほし🌟").assertExists()
        assertEquals(before, draws)
    }

    /**
     * 親が子の `visible` で読むキーが変わって親が描き直しても、そのキーを読まない子孫は描き直さない（スクロールのたびに `lp` を書く
     * 見出しの画面で、画面の中身ごと描き直さない）。読む子（部品の `args`・一覧のテンプレート・`transition` の子・入力の `bind`）は新しい値で描く。
     */
    @Test
    fun parentRedrawLeavesNonReadersAlone() {
        val document = JsonUIDocument.parse(
            """
            {"state":{"lp":"all","form":"そら"},
             "components":{"badge":{"args":{"n":""},"body":{"type":"text","props":{"text":"部品: ${'$'}{args.n}"}}}},
             "body":{"type":"column","children":[
              {"type":"text","visible":"${'$'}{state.lp != 'hide'}","props":{"text":"見出し"}},
              {"type":"text","visible":"${'$'}{state.lp == 'all'}","transition":"fade","props":{"text":"出入り"}},
              {"type":"row","children":[{"type":"column","children":[{"type":"counter"}]}]},
              {"type":"@component/badge","args":{"n":"${'$'}{state.lp}"}},
              {"type":"list","props":{"items":[1]},"template":{"type":"text","props":{"text":"項目${'$'}{item}・${'$'}{state.lp}"}}},
              {"type":"textField","props":{"bind":"form"}},
              {"type":"trigger","onTap":[{"type":"setState","path":"lp","value":"が❤️"}],
               "onLongPress":[{"type":"setState","path":"form","value":"ほし🌟"}]}
            ]}}
            """.trimIndent(),
        )
        var draws = 0
        var trigger: JsonUICustomNode? = null
        val counter: JsonUIComponentBuilder = {
            draws += 1
            BasicText("数える")
        }
        val capture: JsonUIComponentBuilder = { node -> trigger = node }
        rule.setContent {
            JsonUIConfiguration(
                components = JsonUIComponents(mapOf("counter" to counter, "trigger" to capture)),
            ) { JsonUIView(document) }
        }
        rule.waitForIdle()
        val before = draws
        rule.onNodeWithText("出入り").assertExists()
        rule.onNodeWithText("部品: all").assertExists()

        rule.runOnIdle { trigger?.fire("onTap") ?: throw AssertionError("trigger was not drawn") }
        rule.waitForIdle()
        rule.onNodeWithText("見出し").assertExists()
        rule.onNodeWithText("出入り").assertDoesNotExist()
        rule.onNodeWithText("部品: が❤️").assertExists()
        rule.onNodeWithText("項目1・が❤️").assertExists()

        rule.runOnIdle { trigger?.fire("onLongPress") }
        rule.waitForIdle()
        rule.onNodeWithText("ほし🌟").assertExists()
        assertEquals(before, draws)
    }

    /** 条件が満たされるまで待つ。2 秒で時間切れにする（待ち続けるテストは壊れた実装で止まるだけになる）。 */
    private suspend fun waitUntil(condition: () -> Boolean) {
        withTimeout(2_000) {
            while (!condition()) delay(10)
        }
    }
}
