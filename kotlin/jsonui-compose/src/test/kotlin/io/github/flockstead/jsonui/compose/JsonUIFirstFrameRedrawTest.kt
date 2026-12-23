package io.github.flockstead.jsonui.compose

import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.data.JsonUIDataScope
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.document.JsonUIStateReads
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 購読を張るとき（最初のフレームの直後・隠れていた画面が出たとき）は、描いたときの値（[JsonUIScreenModel.markDrawn]）から
 * 変わった所だけを描き直す。何も変わっていなければ、画面をまるごと組み立て直さない（大きな画面を開いた直後に 2 回目の長いフレームを出さない）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIFirstFrameRedrawTest {
    private val document = JsonUIDocument.parse(
        """{"state":{"a":"か","b":1},"body":{"type":"text","props":{"text":"${'$'}{state.a}${'$'}{env.now}"}}}""",
    )

    private fun reads(json: String, of: (JsonUINode) -> JsonUIStateReads = { it.stateReads }): JsonUIStateReads =
        of(JsonUIDocument.parse("""{"body":$json}""").body)

    /** [prepare] で描いた後・購読の前を作り、購読を張ってから [check] する。 */
    private fun observed(prepare: (JsonUIScreenModel) -> Unit, check: suspend (JsonUIScreenModel) -> Unit) = runBlocking {
        val job = Job()
        val scope = CoroutineScope(coroutineContext + job)
        val model = JsonUIScreenModel(document, JsonValue.Object(emptyMap()), scope)
        prepare(model)
        scope.launch { model.observe() }
        yield()
        try {
            check(model)
        } finally {
            job.cancel()
        }
    }

    @Test
    fun nothingChangedSinceDrawnRedrawsNothing() = observed({ it.markDrawn() }) { model ->
        val all = model.stateRevisions.read(JsonUIStateReads.EVERYTHING)
        delay(100)
        assertEquals(0, model.revision)
        assertEquals(0, model.nowRevision)
        assertEquals(all, model.stateRevisions.read(JsonUIStateReads.EVERYTHING))
    }

    /** 描いた後に書いた `state` のキーは、そのキーを読むノードだけを描き直す（画面ごとではない）。 */
    @Test
    fun stateWrittenBeforeObservingMovesOnlyThatKey() {
        val readsA = reads("""{"type":"text","props":{"text":"${'$'}{state.a}"}}""")
        val readsB = reads("""{"type":"text","props":{"text":"${'$'}{state.b}"}}""")
        var a = 0
        var b = 0
        observed({ model ->
            model.markDrawn()
            a = model.stateRevisions.read(readsA)
            b = model.stateRevisions.read(readsB)
            model.store.set(JsonValue.Str("が❤️"), JsonPath.of("state", "a"))
        }) { model ->
            waitUntil { model.stateRevisions.read(readsA) == a + 1 }
            assertEquals(b, model.stateRevisions.read(readsB))
            assertEquals(0, model.revision)
        }
    }

    /** `env` の `now` だけが進んでいたら、`env.now` を読むノードだけを描き直す。 */
    @Test
    fun nowAdvancedBeforeObservingMovesOnlyNow() = observed({ model ->
        model.markDrawn()
        // 時刻はミリ秒なので、同じミリ秒で書かないよう少し待つ。
        Thread.sleep(5)
        model.updateEnv(JsonValue.Object(emptyMap()))
    }) { model ->
        waitUntil { model.nowRevision == 1 }
        assertEquals(0, model.revision)
    }

    /**
     * 描いた後にノードの `data`（nodeData）に取得前の値を書いたら、その名前を読むノードだけを描き直す（画面ごとではない）。
     * 購読の後に初めて出たノード・回転の後と同じ判定。
     */
    @Test
    fun nodeDataWrittenBeforeObservingMovesOnlyThatName() {
        val readsDetail = JsonUIDocument.parse("""{"body":{"type":"text","props":{"text":"${'$'}{data['詳細'].value}"}}}""").body.dataReads
        val readsFeed = JsonUIDocument.parse("""{"body":{"type":"text","props":{"text":"${'$'}{data.feed}"}}}""").body.dataReads
        val node = JsonUIDocument.parse("""{"body":{"type":"column","data":{"詳細":{"request":{"path":"d"},"initial":"か\u3099"}}}}""")
        var detail = 0
        var feed = 0
        observed({ model ->
            model.markDrawn()
            detail = model.dataRevisions.read(readsDetail)
            feed = model.dataRevisions.read(readsFeed)
            model.prepareNodeData("o", node.body.data, JsonUIDataScope(), emptyMap(), "body.data")
        }) { model ->
            waitUntil { model.dataRevisions.read(readsDetail) == detail + 1 }
            delay(50)
            assertEquals(feed, model.dataRevisions.read(readsFeed))
            assertEquals(0, model.revision)
        }
    }

    /** `env` の `now` 以外の値が変わっていたら、変わったキーを読むノードの合図だけを進める（仕様 2.2 節。画面ごとには描き直さない）。 */
    @Test
    fun envChangedBeforeObservingMovesOnlyThatKey() {
        val readsLocale = reads("""{"type":"text","props":{"text":"${'$'}{env.locale}・❤️"}}""") { it.envReads }
        val readsOther = reads("""{"type":"text","props":{"text":"${'$'}{env.other}"}}""") { it.envReads }
        var locale = 0
        var other = 0
        observed({ model ->
            model.markDrawn()
            locale = model.envRevisions.read(readsLocale)
            other = model.envRevisions.read(readsOther)
            model.updateEnv(JsonValue.Object(mapOf("locale" to JsonValue.Str("ja"))))
        }) { model ->
            waitUntil { model.envRevisions.read(readsLocale) == locale + 1 }
            delay(100)
            assertEquals(other, model.envRevisions.read(readsOther))
            assertEquals(0, model.revision)
        }
    }

    /** `state` と `env` の `now` が両方変わっていたら、両方の合図を進める（画面ごとではない）。 */
    @Test
    fun nowAndStateChangedBeforeObservingMoveBoth() {
        val readsA = reads("""{"type":"text","props":{"text":"${'$'}{state.a}"}}""")
        var a = 0
        observed({ model ->
            model.markDrawn()
            a = model.stateRevisions.read(readsA)
            Thread.sleep(5)
            model.updateEnv(JsonValue.Object(emptyMap()))
            model.store.set(JsonValue.Str("が❤️"), JsonPath.of("state", "a"))
        }) { model ->
            waitUntil { model.nowRevision == 1 && model.stateRevisions.read(readsA) == a + 1 }
            assertEquals(0, model.revision)
        }
    }

    /** `state` がオブジェクトでなくなっていたら（どのキーが変わったか言えない）、画面ごと描き直す。 */
    @Test
    fun stateReplacedByNonObjectRedrawsTheScreen() = observed({ model ->
        model.markDrawn()
        model.store.set(JsonValue.Number(1.0), JsonPath.of("state"))
    }) { model ->
        waitUntil { model.revision == 1 }
    }

    /**
     * 出ている間に変わった値が、隠れている間（購読を止めている間）に元に戻ったら、出直したときにそのキーを描き直す
     * （画面は変わった値を描いているので、最初に描いた値と比べると「変わっていない」と取り違える）。
     */
    @Test
    fun revertedWhileHiddenRedrawsThatKey() = runBlocking {
        val readsA = reads("""{"type":"text","props":{"text":"${'$'}{state.a}"}}""")
        val job = Job()
        val scope = CoroutineScope(coroutineContext + job)
        val model = JsonUIScreenModel(document, JsonValue.Object(emptyMap()), scope)
        try {
            model.markDrawn()
            val a = model.stateRevisions.read(readsA)
            var watching = scope.launch { model.observe() }
            yield()
            model.store.set(JsonValue.Str("が❤️"), JsonPath.of("state", "a"))
            waitUntil { model.stateRevisions.read(readsA) == a + 1 }
            watching.cancelAndJoin()
            model.store.set(JsonValue.Str("か"), JsonPath.of("state", "a"))
            watching = scope.launch { model.observe() }
            yield()
            waitUntil { model.stateRevisions.read(readsA) == a + 2 }
            assertEquals(0, model.revision)
            watching.cancelAndJoin()
        } finally {
            job.cancel()
        }
    }

    /** 描く前に購読を張ったら（描いたときの値が無い）、念のため画面ごと描き直す。 */
    @Test
    fun observingBeforeDrawingRedrawsTheScreen() = observed({ }) { model ->
        waitUntil { model.revision == 1 }
    }

    /** 条件が満たされるまで待つ。2 秒で時間切れにする（待ち続けるテストは壊れた実装で止まるだけになる）。 */
    private suspend fun waitUntil(condition: () -> Boolean) {
        withTimeout(2_000) {
            while (!condition()) delay(10)
        }
    }
}
