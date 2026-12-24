package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiActionRunner
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.action.SduiEventGate
import io.github.flockstead.sdui.core.action.SduiFocusRegistry
import io.github.flockstead.sdui.core.action.SduiRefreshRule
import io.github.flockstead.sdui.core.action.SduiRunOutcome
import io.github.flockstead.sdui.core.action.SduiScrollRequest
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiAlertStyle
import io.github.flockstead.sdui.core.document.SduiConcurrency
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiNavigationTransition
import io.github.flockstead.sdui.core.document.SduiPresentation
import io.github.flockstead.sdui.core.document.SduiScrollAlign
import io.github.flockstead.sdui.core.expression.SduiStrings
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlin.test.fail

/** 表の `handler` のとおりに返すハンドラ。 */
private class ScriptedHandler(
    private val calls: MutableList<String>,
    private val responses: Map<String, JsonValue>,
) : SduiActionHandler {
    override suspend fun handle(action: SduiAction): SduiActionResult {
        calls += "${action.typeName} ${describe(action).canonicalJson}"
        val key = if (action is SduiAction.Custom) "custom:${action.name}" else action.typeName
        return result(responses[key])
    }

    /** 評価し終えたアクションの中身（表の calls の形）。 */
    fun describe(action: SduiAction): JsonValue = when (action) {
        // detents は sheet のときだけ、transition は標準でないときだけ、onResult は空でないときだけ（列の長さ）書く（ほかの行の calls の形を変えない）。
        is SduiAction.Navigate -> obj(
            *listOfNotNull(
                "route" to action.route,
                "params" to action.params,
                "presentation" to JsonValue.Str(action.presentation.rawValue),
                (action.presentation as? SduiPresentation.Sheet)?.let { "detents" to JsonValue.Array(it.sheet.detents.map { JsonValue.Str(it.rawValue) }) },
                action.presentation.transition.takeIf { it != SduiNavigationTransition.STANDARD }?.let { "transition" to JsonValue.Str(it.rawValue) },
                action.onResult.takeIf { !it.isEmpty }?.let { "onResult" to JsonValue.Number(it.steps.size.toDouble()) },
            ).toTypedArray(),
        )
        is SduiAction.OpenURL -> obj("url" to action.url)
        // result は書いたときだけ書く。
        is SduiAction.Back -> action.result?.let { obj("result" to it) } ?: obj()
        is SduiAction.Track -> obj("name" to action.name, "params" to action.params)
        is SduiAction.Custom -> obj("name" to JsonValue.Str(action.name), "params" to action.params)
        // style は actionSheet のときだけ書く（ほかの行の calls の形を変えない）。
        is SduiAction.Alert -> JsonValue.Object(
            listOfNotNull(
                "title" to action.title,
                "message" to action.message,
                "buttons" to JsonValue.Array(action.buttons.map { obj("label" to it.label, "role" to JsonValue.Str(it.role.rawValue)) }),
                ("style" to JsonValue.Str(action.style.rawValue)).takeIf { action.style != SduiAlertStyle.ALERT },
            ).toMap(),
        )
        is SduiAction.Toast -> obj("message" to action.message)
        is SduiAction.Share -> obj("text" to action.text, "url" to action.url)
        is SduiAction.Copy -> obj("text" to action.text)
        is SduiAction.Haptic -> obj("style" to JsonValue.Str(action.style.rawValue))
        SduiAction.OpenSettings, SduiAction.RequestReview -> obj()
        is SduiAction.Unknown -> action.params
        else -> JsonValue.Null
    }
}

/** 表の calls に書く `scrollTo` の中身（`to` は top・bottom、キーは `key`、真ん中に合わせるなら `align`）。 */
private fun scrollDescription(request: SduiScrollRequest): JsonValue {
    val fields = mutableMapOf<String, JsonValue>("target" to JsonValue.Str(request.target), "animated" to JsonValue.Bool(request.animated))
    when (val p = request.position) {
        SduiScrollRequest.Position.Top -> fields["to"] = JsonValue.Str("top")
        SduiScrollRequest.Position.Bottom -> fields["to"] = JsonValue.Str("bottom")
        is SduiScrollRequest.Position.Key -> {
            fields["key"] = JsonValue.Str(p.key)
            if (p.align == SduiScrollAlign.CENTER) fields["align"] = JsonValue.Str("center")
        }
    }
    return JsonValue.Object(fields)
}

/** 表の返事（`{handled: 値}` / `{failed: 文言, data: 値}` / それ以外）を結果にする。 */
private fun result(response: JsonValue?): SduiActionResult {
    if (response == null) return SduiActionResult.NotHandled
    response["handled"]?.let { return SduiActionResult.Handled(it) }
    response["failed"]?.stringValue?.let { return SduiActionResult.Failed(SduiError(it, response["data"] ?: JsonValue.Null)) }
    return SduiActionResult.NotHandled
}

private fun obj(vararg pairs: Pair<String, JsonValue>): JsonValue = JsonValue.Object(mapOf(*pairs))

/** 表の `fetch` の返事を順に返す Fetcher。 */
private class ScriptedFetcher(
    private val calls: MutableList<String>,
    responses: List<JsonValue>,
) : SduiDataFetcher {
    private val queue = ArrayDeque(responses)

    override suspend fun fetch(request: JsonValue): JsonValue {
        calls += "fetch ${request.canonicalJson}"
        val response = queue.removeFirstOrNull() ?: throw SduiError("no more responses")
        response["ok"]?.let { return it }
        response["throw"]?.stringValue?.let { throw IllegalStateException(it) }
        throw SduiError(response["fail"]?.stringValue ?: "", response["data"] ?: JsonValue.Null)
    }
}

/** 表の `data`（画面の data）と `layers`（外側から順のノードの data）を Store に入れ、いちばん内側から見える範囲を返す。 */
private fun dataScope(case: JsonValue, store: SduiStore): SduiDataScope {
    case["data"]?.objectValue.orEmpty().forEach { (key, value) -> store.setData(value, key) }
    return case["layers"]?.arrayValue.orEmpty().foldIndexed(SduiDataScope()) { i, scope, layer ->
        val values = layer.objectValue.orEmpty()
        values.forEach { (key, value) -> store.setData(value, key, "layer$i") }
        scope.entering("layer$i", values.keys)
    }
}

class ActionTableTest {
    @Test
    fun actionTables() = runBlocking {
        val files = Samples.files("actions")
        assertTrue(files.isNotEmpty(), "action tables are missing")
        var total = 0
        for (file in files) {
            val table = Samples.load(file)
            val cases = table["cases"]?.arrayValue.orEmpty()
            assertTrue(cases.isNotEmpty(), "${file.name}: no cases")
            for (c in cases) {
                total++
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val parseIssues = mutableListOf<SduiIssue>()
                val list = SduiActionList.parse(c["run"], "run", parseIssues)
                val actions = c["actions"]?.objectValue.orEmpty().mapValues { (key, value) ->
                    SduiActionList.parse(value, "actions.$key", parseIssues)
                }
                assertEquals(c["parseIssues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }, parseIssues.map { it.key }, name)

                val calls = mutableListOf<String>()
                val issues = mutableListOf<SduiIssue>()
                val store = SduiStore(state = c["state"] ?: JsonValue.Object(emptyMap()))
                val runner = SduiActionRunner(
                    store = store,
                    actions = actions,
                    handler = ScriptedHandler(calls, c["handler"]?.objectValue.orEmpty()),
                    fetcher = c["fetch"]?.let { ScriptedFetcher(calls, it.arrayValue.orEmpty()) },
                    functions = testFunctions,
                    report = { issues += it },
                    reload = c["reload"]?.let { response ->
                        { source ->
                            calls += "reload ${obj("source" to JsonValue.Str(source)).canonicalJson}"
                            result(response)
                        }
                    },
                    loadMore = c["loadMore"]?.let { response ->
                        { source ->
                            calls += "loadMore ${obj("source" to JsonValue.Str(source)).canonicalJson}"
                            result(response)
                        }
                    },
                    scroll = c["scroll"]?.let { response ->
                        { request ->
                            calls += "scrollTo ${scrollDescription(request).canonicalJson}"
                            result(response)
                        }
                    },
                    swipe = c["swipe"]?.let { response ->
                        { target, direction ->
                            calls += "swipeCard ${obj("target" to JsonValue.Str(target), "direction" to JsonValue.Str(direction.rawValue)).canonicalJson}"
                            result(response)
                        }
                    },
                    focus = c["focus"]?.let { focus ->
                        val accept = focus["accept"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }
                        val accepts: suspend (String?) -> Boolean = { id ->
                            calls += "focus ${obj("id" to (id?.let { JsonValue.Str(it) } ?: JsonValue.Null)).canonicalJson}"
                            id == null || id in accept
                        }
                        accepts
                    },
                    strings = SduiStrings(c["strings"]?.objectValue.orEmpty().mapValues { (k, v) -> v.stringValue ?: fail("$name: strings.$k") }),
                ).scoped(dataScope(c, store))
                val outcome = withTimeout(5_000) { runner.run(list, "run", c["locals"]?.objectValue.orEmpty()) }

                val expect = c["expect"] ?: JsonValue.Null
                assertEquals(expect["outcome"]?.stringValue, outcome.name.lowercase(), name)
                val state = store.value(JsonPath.of("state"))
                val expectedState = expect["state"] ?: JsonValue.Object(emptyMap())
                assertTrue(state.strictlyEquals(expectedState), "$name: state $state, expected $expectedState")
                assertEquals(expect["calls"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }, calls, name)
                assertEquals(
                    expect["issues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }.sorted(),
                    issues.map { "${it.code.rawValue}@${it.location}" }.sorted(),
                    name,
                )
            }
        }
        assertTrue(total >= 30)
    }
}

class ActionRunnerTest {
    /** アプリの返事を待つ間に取り消されたら、取り消しを握りつぶして NotHandled が返っても報告しない（Swift と同じ）。 */
    @Test
    fun cancelWhileWaitingDoesNotReportNotHandled() = runBlocking {
        val steps = mapOf(
            "alert" to """{"type": "alert", "title": "よろしいですか ❤️", "buttons": [{"label": "OK"}]}""",
            "reload" to """{"type": "reload", "source": "s"}""",
            "loadMore" to """{"type": "loadMore", "source": "s"}""",
            "scrollTo" to """{"type": "scrollTo", "target": "feed", "to": "top"}""",
        )
        val reported = mutableMapOf<String, List<String>>()
        for ((name, step) in steps) {
            val list = SduiActionList.parse(JsonValue.parse("[$step]"), "run", mutableListOf())
            val issues = mutableListOf<SduiIssue>()
            val started = CompletableDeferred<Unit>()
            suspend fun swallow(): SduiActionResult {
                started.complete(Unit)
                try {
                    awaitCancellation()
                } catch (_: CancellationException) {
                }
                return SduiActionResult.NotHandled
            }
            val runner = SduiActionRunner(
                SduiStore(),
                handler = { swallow() },
                reload = { swallow() },
                loadMore = { swallow() },
                scroll = { swallow() },
                report = { issues += it },
            )
            val job = async { runner.run(list, "run") }
            withTimeout(5_000) { started.await() }
            job.cancel()
            withTimeout(5_000) { job.join() }
            reported[name] = issues.map { it.key }
        }
        assertEquals(steps.keys.associateWith { emptyList<String>() }, reported)
    }

    /** 取り消されたら、続くアクションも finally も実行しない。 */
    @Test
    fun cancelledRunStopsWithoutFinally() = runBlocking {
        val list = SduiActionList.parse(
            JsonValue.parse(
                """{"do": [{"type": "back"}, {"type": "setState", "path": "after", "value": true}],
                   "finally": [{"type": "setState", "path": "cleaned", "value": true}]}""",
            ),
            "run",
            mutableListOf(),
        )
        val store = SduiStore()
        val started = CompletableDeferred<Unit>()
        val runner = SduiActionRunner(
            store,
            handler = {
                started.complete(Unit)
                awaitCancellation()
            },
        )
        val job = async { runner.run(list, "run") }
        withTimeout(5_000) { started.await() }
        job.cancel()
        assertFailsWith<CancellationException> { job.await() }
        assertEquals(JsonValue.Object(emptyMap()), store.value(JsonPath.of("state")))
    }

    /** request の応答を待つ間に取り消されたら、onFailure も finally も実行しない。 */
    @Test
    fun cancelDuringRequestSkipsOnFailureAndFinally() = runBlocking {
        val list = SduiActionList.parse(
            JsonValue.parse(
                """{"do": [{"type": "request", "request": "r", "onFailure": [{"type": "setState", "path": "failed", "value": true}]}],
                   "finally": [{"type": "setState", "path": "cleaned", "value": true}]}""",
            ),
            "run",
            mutableListOf(),
        )
        val store = SduiStore()
        val issues = mutableListOf<SduiIssue>()
        val started = CompletableDeferred<Unit>()
        val runner = SduiActionRunner(
            store,
            fetcher = {
                started.complete(Unit)
                awaitCancellation()
            },
            report = { issues += it },
        )
        val job = async { runner.run(list, "run") }
        withTimeout(5_000) { started.await() }
        job.cancel()
        assertFailsWith<CancellationException> { job.await() }
        assertEquals(JsonValue.Object(emptyMap()), store.value(JsonPath.of("state")))
        assertEquals(emptyList(), issues)
    }

    /** 取り消されていないのに Fetcher から届いた CancellationException（withTimeout など）は、ふつうの失敗として扱う。 */
    @Test
    fun timeoutInsideFetcherIsAFailure() = runBlocking {
        val list = SduiActionList.parse(
            JsonValue.parse(
                """{"do": [{"type": "request", "request": "r", "onFailure": [{"type": "setState", "path": "failed", "value": true}]}],
                   "finally": [{"type": "setState", "path": "cleaned", "value": true}]}""",
            ),
            "run",
            mutableListOf(),
        )
        val store = SduiStore()
        val issues = mutableListOf<SduiIssue>()
        val runner = SduiActionRunner(
            store,
            fetcher = { withTimeout(1) { awaitCancellation() } },
            report = { issues += it },
        )
        assertEquals(SduiRunOutcome.FAILED, withTimeout(5_000) { runner.run(list, "run") })
        assertEquals(JsonValue.Bool(true), store.value(JsonPath.of("state", "failed")))
        assertEquals(JsonValue.Bool(true), store.value(JsonPath.of("state", "cleaned")))
        assertEquals(listOf("actionFailed@run.do.0"), issues.map { "${it.code.rawValue}@${it.location}" })
    }

    /** reload の取り直しが例外を投げても落とさず、失敗として報告する。 */
    @Test
    fun throwingReloadFailsTheList() = runBlocking {
        val list = SduiActionList.parse(
            JsonValue.parse("""[{"type": "reload", "source": "s"}, {"type": "setState", "path": "after", "value": true}]"""),
            "run",
            mutableListOf(),
        )
        val store = SduiStore()
        val issues = mutableListOf<SduiIssue>()
        val runner = SduiActionRunner(store, reload = { throw IllegalStateException("boom") }, report = { issues += it })
        assertEquals(SduiRunOutcome.FAILED, withTimeout(5_000) { runner.run(list, "run") })
        assertEquals(listOf("actionFailed@run.0"), issues.map { "${it.code.rawValue}@${it.location}" })
        assertEquals(JsonValue.Null, store.value(JsonPath.of("state", "after")))
    }

    /** SduiError は message と data で比べる（Swift と同じ）。 */
    @Test
    fun errorsCompareByValue() {
        assertEquals(SduiActionResult.Failed(SduiError("x")), SduiActionResult.Failed(SduiError("x")))
        assertTrue(SduiError("x", JsonValue.Number(1.0)) != SduiError("x"))
    }

    /** ハンドラが例外を投げても落とさず、失敗として報告する。 */
    @Test
    fun throwingHandlerFailsTheList() = runBlocking {
        val list = SduiActionList.parse(
            JsonValue.parse("""[{"type": "back"}, {"type": "setState", "path": "after", "value": true}]"""),
            "run",
            mutableListOf(),
        )
        val store = SduiStore()
        val issues = mutableListOf<SduiIssue>()
        val runner = SduiActionRunner(store, handler = { throw IllegalStateException("boom") }, report = { issues += it })
        assertEquals(SduiRunOutcome.FAILED, withTimeout(5_000) { runner.run(list, "run") })
        assertEquals(listOf("actionFailed@run.0"), issues.map { "${it.code.rawValue}@${it.location}" })
        assertEquals(JsonValue.Null, store.value(JsonPath.of("state", "after")))
    }

    /** alert の返事を待つ間に取り消されたら、返事を見ない。範囲外の番号が返っても報告せず、onTap も finally も実行しない。 */
    @Test
    fun cancelDuringAlertSkipsButtonAndFinally() = runBlocking {
        val list = SduiActionList.parse(
            JsonValue.parse(
                """{"do": {"type": "alert", "title": "OK?",
                     "buttons": [{"label": "OK", "onTap": {"type": "setState", "path": "tapped", "value": true}}]},
                   "finally": {"type": "setState", "path": "cleaned", "value": true}}""",
            ),
            "run",
            mutableListOf(),
        )
        val store = SduiStore()
        val issues = mutableListOf<SduiIssue>()
        val started = CompletableDeferred<Unit>()
        val runner = SduiActionRunner(
            store,
            handler = {
                started.complete(Unit)
                // 取り消しを握りつぶして、範囲外の番号を返す。
                try {
                    awaitCancellation()
                } catch (_: CancellationException) {
                }
                SduiActionResult.Handled(JsonValue.Number(99.0))
            },
            report = { issues += it },
        )
        val job = async { runner.run(list, "run") }
        withTimeout(5_000) { started.await() }
        job.cancel()
        withTimeout(5_000) { job.join() }
        assertTrue(job.isCancelled)
        assertEquals(JsonValue.Object(emptyMap()), store.value(JsonPath.of("state")))
        assertEquals(emptyList(), issues)
    }

    /** alert のハンドラが例外を投げたら、ボタンを実行せずに失敗として報告する。 */
    @Test
    fun throwingAlertHandlerFailsWithoutRunningAButton() = runBlocking {
        val list = SduiActionList.parse(
            JsonValue.parse(
                """[{"type": "alert", "title": "OK?", "buttons": [{"label": "OK", "onTap": {"type": "setState", "path": "tapped", "value": true}}]},
                    {"type": "setState", "path": "after", "value": true}]""",
            ),
            "run",
            mutableListOf(),
        )
        val store = SduiStore()
        val issues = mutableListOf<SduiIssue>()
        val runner = SduiActionRunner(store, handler = { throw IllegalStateException("boom") }, report = { issues += it })
        assertEquals(SduiRunOutcome.FAILED, withTimeout(5_000) { runner.run(list, "run") })
        assertEquals(listOf("actionFailed@run.0"), issues.map { "${it.code.rawValue}@${it.location}" })
        assertEquals(JsonValue.Object(emptyMap()), store.value(JsonPath.of("state")))
    }

    /** custom の返事を待つ間に取り消されたら、onSuccess・onFailure・finally を実行せず、報告もしない。 */
    @Test
    fun cancelDuringCustomSkipsCallbacksAndFinally() = runBlocking {
        for (reply in listOf(SduiActionResult.Handled(JsonValue.Number(1.0)), SduiActionResult.Failed(SduiError("x")), SduiActionResult.NotHandled)) {
            val list = SduiActionList.parse(
                JsonValue.parse(
                    """{"do": {"type": "custom", "name": "pick",
                         "onSuccess": {"type": "setState", "path": "ok", "value": true},
                         "onFailure": {"type": "setState", "path": "ng", "value": true}},
                       "finally": {"type": "setState", "path": "cleaned", "value": true}}""",
                ),
                "run",
                mutableListOf(),
            )
            val store = SduiStore()
            val issues = mutableListOf<SduiIssue>()
            val started = CompletableDeferred<Unit>()
            val runner = SduiActionRunner(
                store,
                handler = {
                    started.complete(Unit)
                    // 取り消しを握りつぶして返事を返す。
                    try {
                        awaitCancellation()
                    } catch (_: CancellationException) {
                    }
                    reply
                },
                report = { issues += it },
            )
            val job = async { runner.run(list, "run") }
            withTimeout(5_000) { started.await() }
            job.cancel()
            withTimeout(5_000) { job.join() }
            assertTrue(job.isCancelled, "$reply")
            assertEquals(JsonValue.Object(emptyMap()), store.value(JsonPath.of("state")), "$reply")
            assertEquals(emptyList(), issues, "$reply")
        }
    }

    /** custom のハンドラが例外を投げたら、onFailure を実行せずに失敗として報告する。 */
    @Test
    fun throwingCustomHandlerFailsWithoutOnFailure() = runBlocking {
        val list = SduiActionList.parse(
            JsonValue.parse(
                """[{"type": "custom", "name": "pay", "onFailure": {"type": "setState", "path": "ng", "value": true}},
                    {"type": "setState", "path": "after", "value": true}]""",
            ),
            "run",
            mutableListOf(),
        )
        val store = SduiStore()
        val issues = mutableListOf<SduiIssue>()
        val runner = SduiActionRunner(store, handler = { throw IllegalStateException("boom") }, report = { issues += it })
        assertEquals(SduiRunOutcome.FAILED, withTimeout(5_000) { runner.run(list, "run") })
        assertEquals(listOf("actionFailed@run.0"), issues.map { "${it.code.rawValue}@${it.location}" })
        assertEquals(JsonValue.Object(emptyMap()), store.value(JsonPath.of("state")))
    }
}

class EventGateTest {
    @Test
    fun eventGateTables() {
        // events/ のほかの表（activity.json・expire.json・expire-model-random.json）は、それぞれのテストが読む。表が増えたら、読むテストを決めてここに足す。
        val all = Samples.files("events")
        assertEquals(setOf("activity.json", "expire.json", "expire-model-random.json", "gate.json", "gate-model-random.json"), all.map { it.name }.toSet())
        // gate-model-random.json は Lean の模型（formal/events）が期待値を決めた表（同じ形）。
        val files = all.filter { it.name == "gate.json" || it.name == "gate-model-random.json" }
        assertTrue(files.isNotEmpty(), "event tables are missing")
        for (file in files) {
            val cases = Samples.load(file)["cases"]?.arrayValue.orEmpty()
            assertTrue(cases.isNotEmpty(), "${file.name}: no cases")
            for (c in cases) {
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val raw = c["concurrency"]?.stringValue ?: "drop"
                val concurrency = SduiConcurrency.entries.firstOrNull { it.rawValue == raw } ?: fail("$name: concurrency $raw")
                val gate = SduiEventGate(concurrency, c["debounceMs"]?.let { integer(it, name).toInt() })
                val busy = mutableListOf<Boolean>()
                val dropped = mutableListOf<Boolean>()
                val actual = c["events"]?.arrayValue.orEmpty().map { event ->
                    val effects = event["trigger"]?.let { gate.trigger(integer(it, name)) }
                        ?: event["tick"]?.let { gate.tick(integer(it, name)) }
                        ?: event["finished"]?.let { gate.finished(integer(it, name)) }
                        ?: fail("$name: unknown event $event")
                    busy.add(gate.isBusy)
                    dropped.add(gate.droppedLast)
                    effects.map(::describe)
                }
                val expected = c["expect"]?.arrayValue.orEmpty().map { e ->
                    e.arrayValue.orEmpty().map { it.stringValue ?: fail("$name: expect must be strings") }
                }
                assertEquals(expected, actual, name)
                val expectedBusy = c["busy"]?.arrayValue.orEmpty().map { it.boolValue ?: fail("$name: busy must be booleans") }
                assertEquals(expectedBusy, busy, "$name: busy")
                val expectedDropped = c["dropped"]?.arrayValue.orEmpty().map { it.boolValue ?: fail("$name: dropped must be booleans") }
                assertEquals(expectedDropped, dropped, "$name: dropped")
            }
        }
    }

    /** 引っ張って更新を受けるか（仕様 14.1 節）。空の列・書いていないときは引っ張れず、横は無視する。 */
    @Test
    fun refreshRule() {
        val events = SduiDocument.parse(
            """{"body":{"type":"list","onRefresh":{"type":"reload","source":"feed"},"onTap":[]}}""",
        ).body.events
        val list = events.getValue("onRefresh")
        val empty = events.getValue("onTap")
        assertEquals(SduiRefreshRule.ENABLED, SduiRefreshRule.of(mapOf("onRefresh" to list), SduiAxis.VERTICAL))
        assertEquals(SduiRefreshRule.IGNORED_HORIZONTAL, SduiRefreshRule.of(mapOf("onRefresh" to list), SduiAxis.HORIZONTAL))
        assertEquals(SduiRefreshRule.NONE, SduiRefreshRule.of(mapOf("onRefresh" to empty), SduiAxis.VERTICAL))
        assertEquals(SduiRefreshRule.NONE, SduiRefreshRule.of(mapOf("onRefresh" to empty), SduiAxis.HORIZONTAL))
        assertEquals(SduiRefreshRule.NONE, SduiRefreshRule.of(emptyMap(), SduiAxis.VERTICAL))
        assertEquals(SduiRefreshRule.NONE, SduiRefreshRule.of(mapOf("onTap" to list), SduiAxis.VERTICAL))
        // 名前は大文字小文字を区別する。
        assertEquals(SduiRefreshRule.NONE, SduiRefreshRule.of(mapOf("onrefresh" to list), SduiAxis.VERTICAL))
    }

    /** 時刻が溢れても落ちない（最大値に丸める）。 */
    @Test
    fun deadlineOverflowIsClamped() {
        val gate = SduiEventGate(debounceMs = 10)
        assertEquals(listOf(SduiEventGate.Effect.Schedule(Long.MAX_VALUE)), gate.trigger(Long.MAX_VALUE - 1))
        assertEquals(listOf(SduiEventGate.Effect.Start(1)), gate.tick(Long.MAX_VALUE))
    }

    /** 表の整数（小数・範囲外はテストの失敗にする）。 */
    private fun integer(value: JsonValue, name: String): Long {
        val n = value.numberValue ?: fail("$name: $value is not a number")
        if (n % 1.0 != 0.0 || kotlin.math.abs(n) >= 1e15) fail("$name: $value is not an integer")
        return n.toLong()
    }

    private fun describe(effect: SduiEventGate.Effect): String = when (effect) {
        is SduiEventGate.Effect.Start -> "start ${effect.id}"
        is SduiEventGate.Effect.Cancel -> "cancel ${effect.id}"
        is SduiEventGate.Effect.Schedule -> "schedule ${effect.at}"
    }
}

class FocusRegistryTest {
    /** 共有の表 `schema/samples/focus/registry.json`。 */
    @Test
    fun focusRegistryTable() {
        val file = Samples.files("focus").first { it.name == "registry.json" }
        val cases = Samples.load(file)["cases"]?.arrayValue.orEmpty()
        assertTrue(cases.isNotEmpty())
        for (c in cases) {
            val name = c["name"]?.stringValue
            val registry = SduiFocusRegistry()
            for (step in c["steps"]?.arrayValue.orEmpty()) {
                val register = step["register"]?.stringValue
                val unregister = step["unregister"]?.numberValue
                val target = step["target"]?.stringValue
                when {
                    register != null -> assertEquals(step["expect"]?.numberValue, registry.register(register).toDouble(), name)
                    unregister != null -> registry.unregister(unregister.toInt())
                    target != null -> {
                        val actual = when (val t = registry.target(target)) {
                            is SduiFocusRegistry.Target.Field -> JsonValue.Object(mapOf("field" to JsonValue.Number(t.token.toDouble())))
                            SduiFocusRegistry.Target.None -> JsonValue.Str("none")
                            is SduiFocusRegistry.Target.Ambiguous -> JsonValue.Object(mapOf("ambiguous" to JsonValue.Number(t.count.toDouble())))
                        }
                        assertEquals(step["expect"], actual, "$name: $actual")
                    }
                    else -> fail("$name: unknown step $step")
                }
            }
        }
    }
}
