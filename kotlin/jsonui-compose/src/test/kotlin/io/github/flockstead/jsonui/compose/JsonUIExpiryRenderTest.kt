package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createComposeRule
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 締め切りのイベント（`expiresAt` と `onExpire`。仕様 1.1 節）を、描いている画面で実行する（SwiftUI の `JsonUIExpiryRenderTests` と同じ項目）。
 * 判定の表は共有の `events/expire.json`（コアのテスト）。ここは、描いたノードが出たとき・締め切りの値が変わったときに判定し、
 * 印をノード（一覧の項目）ごとに覚えることを確かめる。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIExpiryRenderTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun firesOncePerDeadlineWhileShown() {
        val document = JsonUIDocument.parse(
            """
            {"state":{"until":null,"count":0,"hits":0,"other":0,"show":true,"sheet":false,"p":0},"body":{"type":"column","children":[
              {"type":"text","visible":"${'$'}{state.show}","expiresAt":"${'$'}{state.until}",
               "onExpire":{"type":"setState","path":"count","value":"${'$'}{state.count + 1}"},"props":{"text":"締め切り・❤️"}},
              {"type":"mystery","expiresAt":0,"onExpire":{"type":"setState","path":"count","value":"${'$'}{state.count + 100}"}},
              {"type":"list","props":{"items":[{"id":"が","t":1000},{"id":"か\u3099","t":1000},{"id":"❤️","t":9000}],"key":"id","height":80},
               "template":{"type":"text","expiresAt":"${'$'}{item.t}","onExpire":{"type":"setState","path":"hits","value":"${'$'}{state.hits + 1}"},
                "props":{"text":"${'$'}{item.id}"}}},
              {"type":"panel","props":{"bind":"sheet"},"expiresAt":7000,"onExpire":{"type":"setState","path":"p","value":"${'$'}{state.p + 1}"},
               "children":[{"type":"text","props":{"text":"シート 📋"}}]},
              {"type":"probe","props":{"label":"${'$'}{state.count}/${'$'}{state.hits}/${'$'}{state.p}"}},
              {"type":"trigger",
               "onA":{"type":"setState","path":"until","value":4000},
               "onB":{"type":"setState","path":"other","value":1},
               "onHide":{"type":"setState","path":"show","value":false},
               "onShow":{"type":"setState","path":"show","value":true},
               "onC":{"type":"setState","path":"until","value":6000},
               "onD":{"type":"setState","path":"until","value":"1970-01-01T09:00:05+09:00"},
               "onOpen":{"type":"setState","path":"sheet","value":true},
               "onClose":{"type":"setState","path":"sheet","value":false}}
            ]}}
            """.trimIndent(),
        )
        val seen = mutableListOf<String>()
        var trigger: JsonUICustomNode? = null
        val probe: JsonUIComponentBuilder = { node -> node.props.string("label")?.let { seen += it } }
        val capture: JsonUIComponentBuilder = { node -> trigger = node }
        // env.now はアプリが入れた値（5 秒）で止め、最後に進める。
        var env by mutableStateOf(now(5000.0))
        rule.setContent {
            JsonUIConfiguration(components = JsonUIComponents(mapOf("probe" to probe, "trigger" to capture))) {
                JsonUIView(document, env = env)
            }
        }

        // 締め切りが無い（null）ノードは走らない。過ぎた項目（1 秒。NFC の「が」と NFD の「か + U+3099」は別の項目）だけが 1 回ずつ走り、まだの項目（9 秒）・登録の無い type は走らない。
        settle(seen, "0/2/0")
        // 締め切りを過ぎた値にすると走る。
        fire { trigger }("onA")
        settle(seen, "1/2/0")
        // 締め切りに関係のない描き直しでは、同じ締め切りでもう走らない。
        fire { trigger }("onB")
        settle(seen, "1/2/0")
        // 隠して出し直しても（出たときの判定）、同じ締め切りでもう走らない（印は画面が持つ）。
        fire { trigger }("onHide")
        rule.waitForIdle()
        fire { trigger }("onShow")
        settle(seen, "1/2/0")
        // まだの締め切りでは走らない。ちょうど env.now と同じ時刻（日時の文字列）に変えても、さっき走ったときと同じ env.now の間は走らない。
        fire { trigger }("onC")
        settle(seen, "1/2/0")
        fire { trigger }("onD")
        settle(seen, "1/2/0")
        // env.now が進むと、待っていた締め切り（5 秒）と、達した項目（9 秒）が 1 回ずつ走る（済んだ項目はもう走らない）。さらに進めても増えない。
        rule.runOnIdle { env = now(9000.0) }
        settle(seen, "2/3/0")
        rule.runOnIdle { env = now(60000.0) }
        settle(seen, "2/3/0")
        // パネルの締め切り（7 秒）は過ぎているが、閉じている間は走らない。開いたら 1 回走り、閉じて開き直してももう走らない。
        fire { trigger }("onOpen")
        settle(seen, "2/3/1")
        fire { trigger }("onClose")
        rule.waitForIdle()
        fire { trigger }("onOpen")
        settle(seen, "2/3/1")
    }

    private fun now(millis: Double) = JsonValue.Object(mapOf("now" to JsonValue.Number(millis)))

    private fun fire(node: () -> JsonUICustomNode?): (String) -> Unit = { event ->
        rule.runOnIdle { node()?.fire(event) ?: throw AssertionError("trigger was not drawn") }
    }

    /**
     * 最後に描いた見出しが [expected] になり、落ち着いても変わらない（余分に走らない）ことを確かめる。
     * 落ち着くまで待ってから見る（`waitUntil` は描き直しを進めずに見るだけなので、[waitForIdle] を挟む）。2 秒で時間切れにする。
     */
    private fun settle(seen: List<String>, expected: String) {
        val deadline = System.nanoTime() + 2_000_000_000L
        rule.waitForIdle()
        while (seen.lastOrNull() != expected) {
            if (System.nanoTime() > deadline) throw AssertionError("timed out waiting for $expected; seen $seen")
            rule.mainClock.advanceTimeBy(16)
            rule.waitForIdle()
        }
        rule.mainClock.advanceTimeBy(200)
        rule.waitForIdle()
        assertEquals(expected, seen.last())
    }
}
