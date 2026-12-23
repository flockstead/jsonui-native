package io.github.flockstead.jsonui.compose

import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color
import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIActionHandler
import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.action.JsonUIActionRunner
import io.github.flockstead.jsonui.core.action.JsonUIEndReachedGate
import io.github.flockstead.jsonui.core.component.JsonUIAlignment
import io.github.flockstead.jsonui.core.component.JsonUIStackAlignment
import io.github.flockstead.jsonui.core.document.JsonUIAction
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUIStateReads
import io.github.flockstead.jsonui.core.style.JsonUIColor
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Compose のレンダラのモデルのテスト（JVM で回る）。描いた結果の見た目は比べず、
 * 写し方の対応・イベントの実行・報告のまとめ方を確かめる（SwiftUI の `JsonUIRendererTests` と同じ項目）。
 */
class JsonUIScreenModelTest {
    private val empty = JsonValue.Object(emptyMap())

    @Test
    fun alignments() {
        assertEquals(Alignment.Start, JsonUIAlignment.START.horizontal)
        assertEquals(Alignment.End, JsonUIAlignment.END.horizontal)
        assertEquals(Alignment.Top, JsonUIAlignment.START.vertical)
        assertEquals(Alignment.Bottom, JsonUIAlignment.END.vertical)
        assertEquals(Alignment.BottomEnd, JsonUIStackAlignment.BOTTOM_END.alignment)
        assertEquals(Alignment.TopStart, JsonUIStackAlignment.TOP_START.alignment)
    }

    @Test
    fun colorsAreSrgbWithAlpha() {
        assertEquals(Color(0x11, 0x22, 0x33, 0x44), JsonUIColor(0x11, 0x22, 0x33, 0x44).compose)
    }

    /** イベントの実行がモデルを通って Store を書き換え、書いたキーを読むノードの合図だけが進むこと（画面全体の revision は進めない。仕様 2.2 節）。 */
    @Test
    fun triggerRunsActionsAndMovesStateRevision() = screen(
        """{"state":{"count":1},"body":{"type":"button","onTap":{"type":"setState","path":"count","value":"${'$'}{state.count + 1}"}}}""",
    ) { document, model ->
        val start = model.revision
        val tick = model.stateRevisions.read(JsonUIStateReads.EVERYTHING)
        model.trigger(document.body.events.getValue("onTap"), "body.onTap", "body#onTap", emptyMap(), runner(model, document))
        waitUntil { model.store.value(count) == JsonValue.Number(2.0) && model.stateRevisions.read(JsonUIStateReads.EVERYTHING) > tick }
        assertEquals(start, model.revision)
    }

    /**
     * 列が state に書いたことが、書いた列のキーとパスで入力欄の見分け（activity）に伝わること（仕様 13.1 節）。
     * 欄の onChange の書き込みは「ほか」ではなく、ボタンの列が bind に書いたら「ほか」になる。
     */
    @Test
    fun chainsAreRecordedForInputOrigin() = screen(
        """{"state":{"draft":"a","n":0},"body":{"type":"button","onTap":{"type":"setState","path":"draft","value":""},
          "onChange":{"type":"setState","path":"n","value":1}}}""",
    ) { document, model ->
        val runner = runner(model, document)
        val mark = model.activity.mark
        model.trigger(document.body.events.getValue("onChange"), "body.onChange", "body#onChange", emptyMap(), runner)
        waitUntil { model.store.value(JsonPath.of("state", "n")) == JsonValue.Number(1.0) }
        assertEquals(mark + 1, model.activity.mark)
        assertEquals(false, model.activity.outside(mark, "body#onTap", JsonPath.of("state", "draft")))
        assertTrue(model.activity.outside(mark, "body#onTap", JsonPath.of("state", "n")))
        model.trigger(document.body.events.getValue("onTap"), "body.onTap", "body#onTap", emptyMap(), runner)
        waitUntil { model.store.value(JsonPath.of("state", "draft")) == JsonValue.Str("") }
        assertTrue(model.activity.outside(mark, "body#onChange", JsonPath.of("state", "draft")))
    }

    /** 同じイベントが実行中に来たら、既定（drop）では 2 回目を捨てる。 */
    @Test
    fun dropWhileRunning() = screen(
        """{"state":{"n":0},"body":{"type":"button","onTap":[
          {"type":"setState","path":"n","value":"${'$'}{state.n + 1}"},
          {"type":"custom","name":"wait"}
        ]}}""",
    ) { document, model ->
        val release = CompletableDeferred<Unit>()
        var calls = 0
        val handler = object : JsonUIActionHandler {
            override suspend fun handle(action: JsonUIAction): JsonUIActionResult {
                calls++
                release.await()
                return JsonUIActionResult.Handled()
            }
        }
        val runner = JsonUIActionRunner(model.store, handler = handler)
        val list = document.body.events.getValue("onTap")
        model.trigger(list, "body.onTap", "body#onTap", emptyMap(), runner)
        waitUntil { calls == 1 }
        model.trigger(list, "body.onTap", "body#onTap", emptyMap(), runner)
        release.complete(Unit)
        waitUntil { model.runningCount == 0 }
        // 捨てた 2 回目が後から走らないこと。
        delay(100)
        assertEquals(1, calls)
        assertEquals(JsonValue.Number(1.0), model.store.value(n))
        // 終わった後は、また押せる（ゲートに終わったことを伝えている）。
        model.trigger(list, "body.onTap", "body#onTap", emptyMap(), runner)
        waitUntil { model.store.value(n) == JsonValue.Number(2.0) && model.runningCount == 0 }
    }

    /** replace では、実行中の列を取り消して新しい列だけを最後まで実行する。 */
    @Test
    fun replaceCancelsRunning() = screen(
        """{"state":{"n":0},"body":{"type":"button","onTap":{"concurrency":"replace","do":[
          {"type":"custom","name":"wait"},
          {"type":"setState","path":"n","value":"${'$'}{state.n + 1}"}
        ]}}}""",
    ) { document, model ->
        val gates = ArrayDeque<CompletableDeferred<Unit>>()
        val handler = object : JsonUIActionHandler {
            override suspend fun handle(action: JsonUIAction): JsonUIActionResult {
                val gate = CompletableDeferred<Unit>()
                gates.addLast(gate)
                gate.await()
                return JsonUIActionResult.Handled()
            }
        }
        val runner = JsonUIActionRunner(model.store, handler = handler)
        val list = document.body.events.getValue("onTap")
        model.trigger(list, "body.onTap", "body#onTap", emptyMap(), runner)
        waitUntil { gates.size == 1 }
        model.trigger(list, "body.onTap", "body#onTap", emptyMap(), runner)
        waitUntil { gates.size == 2 }
        gates.forEach { it.complete(Unit) }
        waitUntil { model.runningCount == 0 }
        delay(50)
        // 取り消した 1 本目は書かない。
        assertEquals(JsonValue.Number(1.0), model.store.value(n))
    }

    /** 画面を捨てたら（dispose）、実行中の列は Store に書かない。 */
    @Test
    fun disposeCancelsRunning() = screen(
        """{"state":{"n":0},"body":{"type":"button","onTap":[
          {"type":"custom","name":"wait"},
          {"type":"setState","path":"n","value":1}
        ]}}""",
    ) { document, model ->
        val release = CompletableDeferred<Unit>()
        var calls = 0
        val handler = object : JsonUIActionHandler {
            override suspend fun handle(action: JsonUIAction): JsonUIActionResult {
                calls++
                release.await()
                return JsonUIActionResult.Handled()
            }
        }
        model.trigger(document.body.events.getValue("onTap"), "body.onTap", "body#onTap", emptyMap(), JsonUIActionRunner(model.store, handler = handler))
        waitUntil { calls == 1 }
        model.dispose()
        release.complete(Unit)
        delay(100)
        assertEquals(JsonValue.Number(0.0), model.store.value(n))
        assertEquals(0, model.runningCount)
    }

    /** onDisappear の列は、画面を捨てても（閉じても）最後まで走る（仕様 1.1 節。閉じた画面の計測を送るため）。 */
    @Test
    fun onDisappearOutlivesDispose() = screen(
        """{"state":{"n":0},"body":{"type":"text","onDisappear":[
          {"type":"custom","name":"wait"},
          {"type":"track","name":"閉じた ❤️"},
          {"type":"setState","path":"n","value":1}
        ]}}""",
    ) { document, model ->
        val release = CompletableDeferred<Unit>()
        val calls = mutableListOf<String>()
        val handler = object : JsonUIActionHandler {
            override suspend fun handle(action: JsonUIAction): JsonUIActionResult {
                calls += action.typeName
                if (action is JsonUIAction.Custom) release.await()
                return JsonUIActionResult.Handled()
            }
        }
        val runner = JsonUIActionRunner(model.store, handler = handler)
        model.trigger(document.body.events.getValue("onDisappear"), "body.onDisappear", "body#onDisappear", emptyMap(), runner)
        waitUntil { calls.size == 1 }
        model.dispose()
        release.complete(Unit)
        waitUntil { model.store.value(n) == JsonValue.Number(1.0) }
        assertEquals(listOf("custom", "track"), calls)
    }

    /** debounceMs 付きの onEndReached を、前の列の実行中に期限で捨てたら、その列が終わったときに読み直す（#607。仕様 14.1 節）。 */
    @Test
    fun debouncedEndReachedDroppedAtTheDeadlineIsRetried() = screen(
        """{"state":{"n":0},"body":{"type":"list","onEndReached":{"do":[
          {"type":"custom","name":"wait"},
          {"type":"setState","path":"n","value":"${'$'}{state.n + 1}"}
        ],"debounceMs":50}}}""",
    ) { document, model ->
        val waits = mutableListOf<CompletableDeferred<Unit>>()
        val handler = object : JsonUIActionHandler {
            override suspend fun handle(action: JsonUIAction): JsonUIActionResult {
                val wait = CompletableDeferred<Unit>()
                waits += wait
                wait.await()
                return JsonUIActionResult.Handled()
            }
        }
        val runner = JsonUIActionRunner(model.store, handler = handler)
        val list = document.body.events.getValue("onEndReached")
        fun appeared(index: Int, count: Int) =
            model.itemAppeared(
                index, count, 5, JsonUIEndReachedGate.Edge.END, list, "body.onEndReached", "body#onEndReached", emptyMap(), runner,
            )
        appeared(0, 3)
        waitUntil { waits.size == 1 }
        // 1 回目の列が走っている間に続きが届き、末尾の範囲がまだ見えている。期限で捨てられる。
        appeared(3, 6)
        delay(150)
        assertEquals(1, waits.size)
        waits[0].complete(Unit)
        waitUntil { waits.size == 2 }
        waits[1].complete(Unit)
        waitUntil { model.store.value(n) == JsonValue.Number(2.0) && model.runningCount == 0 }
    }

    /** debounceMs の間に続けて来たイベントは、最後の 1 回だけを実行する（タイマーの経路）。 */
    @Test
    fun debounceRunsOnceAfterQuietPeriod() = screen(DEBOUNCED) { document, model ->
        val list = document.body.events.getValue("onTap")
        repeat(3) { model.trigger(list, "body.onTap", "body#onTap", emptyMap(), runner(model, document)) }
        assertEquals(JsonValue.Number(0.0), model.store.value(n))
        waitUntil { model.store.value(n) == JsonValue.Number(1.0) && model.runningCount == 0 }
        delay(150)
        assertEquals(JsonValue.Number(1.0), model.store.value(n))
    }

    /** テンプレートの項目ごとにゲートを持つ（項目 0 に打った直後に項目 1 に打っても、両方が走る）。 */
    @Test
    fun templateItemsHaveSeparateGates() = screen(DEBOUNCED) { document, model ->
        val list = document.body.events.getValue("onTap")
        for (key in listOf("k:a", "k:b")) {
            model.trigger(list, "body.template.onTap", gateKey("body.template", listOf(key), "onTap"), emptyMap(), runner(model, document))
        }
        waitUntil { model.store.value(n) == JsonValue.Number(2.0) }
    }

    /** 描画中の報告は、同じものを 1 回にまとめ、描画の外で流す（違う場所・違う説明は別に数える）。 */
    @Test
    fun reporterForwardsEachIssueOnceOutsideTheCall() = screen("""{"body":{"type":"text"}}""") { _, model ->
        val received = mutableListOf<JsonUIIssue>()
        val report = model.reporter { received += it }!!
        val a = JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, "body.props.color", "x")
        report(a)
        report(a)
        report(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, "body.props.width", "x"))
        report(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, "body.props.color", "y"))
        // 呼んだその場では流さない。
        assertTrue(received.isEmpty())
        waitUntil { received.size == 3 }
        delay(50)
        assertEquals(3, received.size)
    }

    /** 引っ張って更新は、列が終わるまで戻らない。2 回目（drop）は新しく始めず、同じ実行の終わりを待つ。 */
    @Test
    fun refreshWaitsUntilTheListFinishes() = screen(
        """{"state":{"n":0},"body":{"type":"list","onRefresh":[
          {"type":"setState","path":"n","value":"${'$'}{state.n + 1}"},
          {"type":"custom","name":"wait"}
        ]}}""",
    ) { document, model ->
        val release = CompletableDeferred<Unit>()
        var calls = 0
        val handler = object : JsonUIActionHandler {
            override suspend fun handle(action: JsonUIAction): JsonUIActionResult {
                calls++
                release.await()
                return JsonUIActionResult.Handled()
            }
        }
        val runner = JsonUIActionRunner(model.store, handler = handler)
        val list = document.body.events.getValue("onRefresh")
        var first = false
        var second = false
        val scope = CoroutineScope(currentCoroutineContext())
        val a = scope.launch {
            model.refresh(list, "body.onRefresh", "body#onRefresh", emptyMap(), runner)
            first = true
        }
        waitUntil { calls == 1 }
        val b = scope.launch {
            model.refresh(list, "body.onRefresh", "body#onRefresh", emptyMap(), runner)
            second = true
        }
        delay(150)
        assertTrue(!first && !second)
        release.complete(Unit)
        withTimeout(2_000) {
            a.join()
            b.join()
        }
        assertTrue(first && second)
        assertEquals(1, calls)
        assertEquals(JsonValue.Number(1.0), model.store.value(n))
    }

    /** debounce があれば、遅れて始まる実行が終わるまで待つ（待っている間もゲートは空いていない）。 */
    @Test
    fun refreshWithDebounceWaitsForTheDelayedRun() = screen(DEBOUNCED) { document, model ->
        val list = document.body.events.getValue("onTap")
        withTimeout(2_000) { model.refresh(list, "body.onTap", "body#onTap", emptyMap(), runner(model, document)) }
        assertEquals(JsonValue.Number(1.0), model.store.value(n))
    }

    /** 呼んだ側を取り消すと待つのをやめるが、列は続く。 */
    @Test
    fun cancellingRefreshKeepsTheListRunning() = screen(
        """{"state":{"n":0},"body":{"type":"list","onRefresh":[
          {"type":"custom","name":"wait"},
          {"type":"setState","path":"n","value":1}
        ]}}""",
    ) { document, model ->
        val release = CompletableDeferred<Unit>()
        var calls = 0
        val handler = object : JsonUIActionHandler {
            override suspend fun handle(action: JsonUIAction): JsonUIActionResult {
                calls++
                release.await()
                return JsonUIActionResult.Handled()
            }
        }
        val runner = JsonUIActionRunner(model.store, handler = handler)
        val list = document.body.events.getValue("onRefresh")
        val waiting = CoroutineScope(currentCoroutineContext()).launch {
            model.refresh(list, "body.onRefresh", "body#onRefresh", emptyMap(), runner)
        }
        waitUntil { calls == 1 }
        waiting.cancel()
        withTimeout(2_000) { waiting.join() }
        release.complete(Unit)
        waitUntil { model.store.value(n) == JsonValue.Number(1.0) }
    }

    @Test
    fun parseIssuesAreTakenOnce() = screen("""{"body":{"type":"text"}}""") { _, model ->
        assertTrue(model.takeParseIssues())
        assertTrue(!model.takeParseIssues())
    }

    private val count = JsonPath.of("state", "count")
    private val n = JsonPath.of("state", "n")

    private fun runner(model: JsonUIScreenModel, document: JsonUIDocument) =
        JsonUIActionRunner(model.store, document.actions)

    /** 画面を 1 つ作り、購読を張って [body] を回す。終わったら走っているものを全部取り消す。 */
    private fun screen(json: String, body: suspend (JsonUIDocument, JsonUIScreenModel) -> Unit) = runBlocking {
        val job = Job()
        val scope = CoroutineScope(coroutineContext + job)
        val document = JsonUIDocument.parse(json)
        val model = JsonUIScreenModel(document, empty, scope)
        scope.launch { model.observe() }
        yield()
        try {
            body(document, model)
        } finally {
            job.cancel()
        }
    }

    /** 条件が満たされるまで待つ。2 秒で時間切れにする（待ち続けるテストは壊れた実装で止まるだけになる）。 */
    private suspend fun waitUntil(condition: () -> Boolean) {
        withTimeout(2_000) {
            while (!condition()) delay(10)
        }
    }

    private companion object {
        const val DEBOUNCED =
            """{"state":{"n":0},"body":{"type":"button","onTap":{"do":{"type":"setState","path":"n","value":"${'$'}{state.n + 1}"},"debounceMs":50}}}"""
    }
}
