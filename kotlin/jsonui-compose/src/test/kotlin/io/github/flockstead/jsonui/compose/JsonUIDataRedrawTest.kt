package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.clickable
import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 画面の `data` が変わったときは、変わったデータソースの名前を読むノードだけを描き直す（仕様 2.2 節。SwiftUI の
 * `JsonUIDataRedrawTests` の `testReloadRedrawsOnlyReaders` と同じ項目）。モデルの合図の進み方は [JsonUIDataRevisionTest]。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIDataRedrawTest {
    @get:Rule
    val rule = createComposeRule()

    /**
     * 1 つのデータソースを読み直すと、それを読む部品と、その名前を `source` に書いた `async` だけが描き直し、ほかのデータソースを
     * 読む部品・何も読まない部品は描き直さない。ノードの `data` の中で画面の `data` を読む部品は、ノードの値を残したまま新しい値で描く。
     */
    @Test
    fun reloadRedrawsOnlyReaders() {
        val document = JsonUIDocument.parse(
            """
            {"data":{"feed":{"request":{"path":"feed"}},"other":{"request":{"path":"other"}}},
             "body":{"type":"column","children":[
              {"type":"probe","props":{"label":"feed: ${'$'}{data.feed.value}"}},
              {"type":"counter"},
              {"type":"probe","props":{"label":"other: ${'$'}{data.other.value}"}},
              {"type":"async","source":"feed","loading":{"type":"probe","props":{"label":"読み込み中"}},
               "content":{"type":"probe","props":{"label":"中身"}}},
              {"type":"column","data":{"detail":{"request":{"path":"detail"}}},"children":[
               {"type":"probe","props":{"label":"中: ${'$'}{data.feed.value} / ${'$'}{data.detail.value}"}}]},
              {"type":"trigger","onTap":[{"type":"reload","source":"feed"}]}
            ]}}
            """.trimIndent(),
        )
        val seen = mutableListOf<String>()
        var draws = 0
        val counts = HashMap<String, Int>()
        val issues = mutableListOf<JsonUIIssue>()
        // request.path ごとに数え、`<path> <回数>❤️` を返す。
        val fetcher = JsonUIDataFetcher { request ->
            val path = request["path"]?.stringValue ?: "?"
            val n = synchronized(counts) {
                val next = (counts[path] ?: 0) + 1
                counts[path] = next
                next
            }
            JsonValue.Str("$path $n❤️")
        }
        val probe: JsonUIComponentBuilder = { node -> node.props.string("label")?.let { seen += it } }
        val counter: JsonUIComponentBuilder = {
            draws += 1
            BasicText("数える")
        }
        // 押すと onTap を実行する部品（JsonUIDataTest のボタンと同じく、押す操作から実行する）。
        val tapper: JsonUIComponentBuilder = { node -> BasicText("読み直す", Modifier.clickable { node.fire("onTap") }) }
        rule.setContent {
            JsonUIConfiguration(
                dataFetcher = fetcher,
                issueReporter = { issues += it },
                components = JsonUIComponents(mapOf("probe" to probe, "counter" to counter, "trigger" to tapper)),
            ) { JsonUIView(document) }
        }
        // 毎回 waitForIdle で溜まった処理（取得・アクションの列）を流してから見る。rule.waitUntil は条件が描画を読まないと
        // メインの Looper を回さないので、押した reload の列が走らない。時間切れのときは、描いた文字と取得の回数を出す。
        fun waitFor(condition: () -> Boolean) {
            val deadline = System.currentTimeMillis() + 2_000
            while (true) {
                rule.waitForIdle()
                if (condition()) return
                if (System.currentTimeMillis() > deadline) {
                    throw AssertionError("seen=$seen counts=${synchronized(counts) { counts.toMap() }} issues=${issues.map { it.key }}")
                }
                Thread.sleep(10)
            }
        }
        waitFor { "feed: feed 1❤️" in seen && "other: other 1❤️" in seen && "中身" in seen && "中: feed 1❤️ / detail 1❤️" in seen }
        rule.waitForIdle()
        val before = draws
        val othersBefore = seen.count { it.startsWith("other: ") }

        rule.onNodeWithText("読み直す").performClick()
        // ノードの data の中の部品も、画面の feed を今の値で、ノードの detail はそのまま読む。
        waitFor { "feed: feed 2❤️" in seen && "中: feed 2❤️ / detail 1❤️" in seen }
        rule.waitForIdle()
        assertEquals(before, draws)
        assertEquals(othersBefore, seen.count { it.startsWith("other: ") })
    }

    /**
     * ノードの `data` を読み直すと、その名前を読む部品だけが描き直し、同じノードの中の何も読まない部品・画面の `data` を読む部品・
     * 外の部品は描き直さない（前は画面ごと描き直していた。SwiftUI の `testNodeDataReloadRedrawsOnlyReaders` と同じ項目）。
     */
    @Test
    fun nodeDataReloadRedrawsOnlyReaders() {
        val document = JsonUIDocument.parse(
            """
            {"data":{"feed":{"request":{"path":"feed"}}},
             "body":{"type":"column","children":[
              {"type":"probe","props":{"label":"feed: ${'$'}{data.feed.value}"}},
              {"type":"counter"},
              {"type":"column","data":{"detail":{"request":{"path":"detail"}},"メモ":{"request":{"path":"memo"}}},"children":[
               {"type":"probe","props":{"label":"中: ${'$'}{data.detail.value}"}},
               {"type":"probe","props":{"label":"メモ: ${'$'}{data['メモ'].value}"}},
               {"type":"async","source":"detail","loading":{"type":"probe","props":{"label":"読み込み中"}},
                "content":{"type":"probe","props":{"label":"中身"}}},
               {"type":"counter"},
               {"type":"trigger","onTap":[{"type":"reload","source":"detail"}]}]}
            ]}}
            """.trimIndent(),
        )
        val seen = mutableListOf<String>()
        var draws = 0
        val counts = HashMap<String, Int>()
        val fetcher = JsonUIDataFetcher { request ->
            val path = request["path"]?.stringValue ?: "?"
            val n = synchronized(counts) {
                val next = (counts[path] ?: 0) + 1
                counts[path] = next
                next
            }
            JsonValue.Str("$path $n❤️")
        }
        val probe: JsonUIComponentBuilder = { node -> node.props.string("label")?.let { seen += it } }
        val counter: JsonUIComponentBuilder = {
            draws += 1
            BasicText("数える")
        }
        val tapper: JsonUIComponentBuilder = { node -> BasicText("読み直す", Modifier.clickable { node.fire("onTap") }) }
        rule.setContent {
            JsonUIConfiguration(
                dataFetcher = fetcher,
                components = JsonUIComponents(mapOf("probe" to probe, "counter" to counter, "trigger" to tapper)),
            ) { JsonUIView(document) }
        }
        fun waitFor(condition: () -> Boolean) {
            val deadline = System.currentTimeMillis() + 2_000
            while (true) {
                rule.waitForIdle()
                if (condition()) return
                if (System.currentTimeMillis() > deadline) {
                    throw AssertionError("seen=$seen counts=${synchronized(counts) { counts.toMap() }}")
                }
                Thread.sleep(10)
            }
        }
        waitFor { "feed: feed 1❤️" in seen && "中: detail 1❤️" in seen && "メモ: memo 1❤️" in seen && "中身" in seen }
        rule.waitForIdle()
        val before = draws
        val feedsBefore = seen.count { it.startsWith("feed: ") }
        val memosBefore = seen.count { it.startsWith("メモ: ") }

        rule.onNodeWithText("読み直す").performClick()
        waitFor { "中: detail 2❤️" in seen }
        rule.waitForIdle()
        assertEquals(before, draws)
        assertEquals(feedsBefore, seen.count { it.startsWith("feed: ") })
        assertEquals(memosBefore, seen.count { it.startsWith("メモ: ") })
    }

    /**
     * 購読の後に初めて出るノード（`visible` で後から出す）の `data` も、取得前の値で描き、取得した値に描き直す
     * （画面ごとの描き直しに頼らない。SwiftUI の `testNodeDataShownLaterIsDrawn` と同じ項目）。
     */
    @Test
    fun nodeDataShownLaterIsDrawn() {
        val document = JsonUIDocument.parse(
            """
            {"state":{"shown":false},
             "body":{"type":"column","children":[
              {"type":"column","visible":"${'$'}{state.shown}","data":{"detail":{"request":{"path":"detail"},"initial":"待ち"}},"children":[
               {"type":"probe","props":{"label":"中: ${'$'}{data.detail.value ?? data.detail}"}}]},
              {"type":"trigger","onTap":[{"type":"setState","path":"shown","value":true}]}
            ]}}
            """.trimIndent(),
        )
        val seen = mutableListOf<String>()
        val counts = HashMap<String, Int>()
        val fetcher = JsonUIDataFetcher { request ->
            val path = request["path"]?.stringValue ?: "?"
            val n = synchronized(counts) {
                val next = (counts[path] ?: 0) + 1
                counts[path] = next
                next
            }
            JsonValue.Str("$path $n❤️")
        }
        val probe: JsonUIComponentBuilder = { node -> node.props.string("label")?.let { seen += it } }
        val tapper: JsonUIComponentBuilder = { node -> BasicText("出す", Modifier.clickable { node.fire("onTap") }) }
        rule.setContent {
            JsonUIConfiguration(
                dataFetcher = fetcher,
                components = JsonUIComponents(mapOf("probe" to probe, "trigger" to tapper)),
            ) { JsonUIView(document) }
        }
        fun waitFor(condition: () -> Boolean) {
            val deadline = System.currentTimeMillis() + 2_000
            while (true) {
                rule.waitForIdle()
                if (condition()) return
                if (System.currentTimeMillis() > deadline) {
                    throw AssertionError("seen=$seen counts=${synchronized(counts) { counts.toMap() }}")
                }
                Thread.sleep(10)
            }
        }
        rule.waitForIdle()
        assertEquals(false, seen.any { it.startsWith("中: ") })
        rule.onNodeWithText("出す").performClick()
        waitFor { "中: detail 1❤️" in seen }
    }
}
