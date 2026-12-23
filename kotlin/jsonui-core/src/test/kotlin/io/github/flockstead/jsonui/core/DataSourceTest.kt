package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.action.JsonUIActionRunner
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.action.JsonUIError
import io.github.flockstead.jsonui.core.action.JsonUIRunOutcome
import io.github.flockstead.jsonui.core.data.JsonUIDataSourceState
import io.github.flockstead.jsonui.core.data.JsonUIDataSources
import io.github.flockstead.jsonui.core.document.JsonUIActionList
import io.github.flockstead.jsonui.core.document.JsonUIDataSource
import io.github.flockstead.jsonui.core.expression.JsonUIStrings
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.yield
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.test.fail

class DataSourceStateTest {
    @Test
    fun dataSourceTables() {
        val files = Samples.files("data")
        assertTrue(files.isNotEmpty(), "data tables are missing")
        for (file in files) {
            val cases = Samples.load(file)["cases"]?.arrayValue.orEmpty()
            assertTrue(cases.isNotEmpty(), "${file.name}: no cases")
            for (c in cases) {
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val declaration = c["source"]?.objectValue.orEmpty() + ("request" to JsonValue.Str("unused"))
                val issues = mutableListOf<JsonUIIssue>()
                val source = assertNotNull(JsonUIDataSource.parse(JsonValue.Object(declaration), "data.s", issues), name)
                assertEquals(emptyList(), issues, name)
                val state = JsonUIDataSourceState(source)
                assertTrue(state.published.strictlyEquals(c["initial"] ?: JsonValue.Null), "$name: initial ${state.published}")
                c["steps"]?.arrayValue.orEmpty().forEachIndexed { i, step ->
                    val label = "$name step $i"
                    val event = step["event"] ?: JsonValue.Null
                    val effects = when (event.stringValue) {
                        "start" -> state.start()
                        "startChanged" -> state.start(changedWhileStopped = true)
                        "stop" -> state.stop()
                        "reload" -> state.reload()
                        "changed" -> state.changed()
                        "loadMore" -> state.loadMore()
                        "refresh" -> state.refresh()
                        else -> event["succeeded"]?.numberValue?.let { state.succeeded(it.toLong(), event["value"] ?: JsonValue.Null) }
                            ?: event["received"]?.numberValue?.let { state.received(it.toLong(), event["value"] ?: JsonValue.Null) }
                            ?: event["finished"]?.numberValue?.let { state.finished(it.toLong()) }
                            ?: event["failed"]?.numberValue?.let {
                                val error = JsonUIError(event["message"]?.stringValue ?: "", event["data"] ?: JsonValue.Null)
                                state.failed(it.toLong(), error)
                            }
                            ?: fail("$label: unknown event $event")
                    }
                    val expected = step["effects"]?.arrayValue.orEmpty().map { it.stringValue ?: fail(label) }
                    assertEquals(expected, effects.map(::describe), label)
                    val published = step["published"] ?: JsonValue.Null
                    assertTrue(state.published.strictlyEquals(published), "$label: ${state.published}, expected $published")
                    // refreshDelay: 取得し直すまで待つ秒数（refresh.json）。
                    step["refreshDelay"]?.let { delay ->
                        val actual = state.refreshDelay?.let { JsonValue.Number(it) } ?: JsonValue.Null
                        assertTrue(actual.strictlyEquals(delay), "$label: refreshDelay $actual, expected $delay")
                    }
                    // page: この段で始めた取得に渡す page（paging.json）。
                    step["page"]?.let { page ->
                        val id = effects.filterIsInstance<JsonUIDataSourceState.Effect.Fetch>().lastOrNull()?.id
                            ?: fail("$label: page needs a fetch")
                        assertTrue(state.page(id).strictlyEquals(page), "$label: page ${state.page(id)}, expected $page")
                    }
                }
            }
        }
    }

    /** 足した項目が 10000 個（`list` の上限）に達したら続きを読まない。9999・10000・10001 の境界（表に置くと大きすぎるため、ここで見る）。 */
    @Test
    fun pagingStopsAtTheItemLimit() {
        fun state(): JsonUIDataSourceState {
            val declaration = JsonValue.parse("""{"request": "x", "paging": {"items": ""}}""")
            return JsonUIDataSourceState(assertNotNull(JsonUIDataSource.parse(declaration, "data.s", mutableListOf())))
        }
        for ((first, page, more) in listOf(Triple(9998, 1, true), Triple(9999, 1, false), Triple(9999, 2, false), Triple(5000, 0, false))) {
            val s = state()
            s.start()
            s.succeeded(1, JsonValue.Array(List(first) { JsonValue.Number(0.0) }))
            assertTrue(s.hasMore)
            assertEquals(1, s.loadMore().size)
            s.succeeded(2, JsonValue.Array(List(page) { JsonValue.Number(1.0) }))
            assertEquals(more, s.hasMore, "$first + $page")
            assertEquals(!more, s.loadMore().isEmpty(), "$first + $page")
        }
        val s = state()
        s.start()
        s.succeeded(1, JsonValue.Array(List(10000) { JsonValue.Number(0.0) }))
        assertEquals(false, s.hasMore)
        assertEquals(emptyList(), s.loadMore())
    }

    private fun describe(effect: JsonUIDataSourceState.Effect): String = when (effect) {
        is JsonUIDataSourceState.Effect.Fetch -> "fetch ${effect.id}"
        is JsonUIDataSourceState.Effect.Cancel -> "cancel ${effect.id}"
    }
}

/** リクエストをそのまま `{"echo": request}` で返す Fetcher。 */
private val echoFetcher = JsonUIDataFetcher { request -> JsonValue.Object(mapOf("echo" to request)) }

class DataSourcesTest {
    /**
     * 画面を捨てた後に来た `reload` アクションは、待ち続けずに失敗で返り、後ろの finally も走る（仕様 11 節）。
     * `loadMore` は、表示されていない画面では読まずに今の値で返る（Swift と同じ）。
     */
    @Test
    fun reloadAfterTheScreenIsDisposedDoesNotWaitForever() = runBlocking {
        for (step in listOf("""{"type": "reload", "source": "s"}""", """{"type": "loadMore", "source": "s"}""")) {
            val store = JsonUIStore()
            val screen = CoroutineScope(coroutineContext + Job())
            val data = JsonUIDataSources(
                store,
                JsonUIDataSource.parseTable(
                    JsonValue.parse("""{"s": {"request": "r", "paging": {"items": "items", "cursor": "next", "hasMore": "more"}}}"""),
                    "data",
                    mutableListOf(),
                ),
                echoFetcher,
                screen,
            )
            data.start()
            data.stop()
            screen.cancel()
            val list = JsonUIActionList.parse(
                JsonValue.parse("""{"do": [$step], "finally": [{"type": "track", "name": "閉じた ❤️"}]}"""),
                "body.onDisappear",
                mutableListOf(),
            )
            val calls = mutableListOf<String>()
            val runner = JsonUIActionRunner(
                store,
                handler = {
                    calls += it.typeName
                    JsonUIActionResult.Handled()
                },
                reload = { data.reload(it) },
                loadMore = { data.loadMore(it) },
            )
            val outcome = withTimeoutOrNull(2_000) { runner.run(list, "body.onDisappear") }
            assertNotNull(outcome, "$step after the screen was disposed never returned (calls: $calls)")
            val expected = if (step.contains("reload")) JsonUIRunOutcome.FAILED else JsonUIRunOutcome.COMPLETED
            assertEquals(expected, outcome, step)
            assertEquals(listOf("track"), calls, step)
            assertEquals(0, data.waitingCount, step)
        }
    }

    private fun CoroutineScope.sources(
        json: String,
        store: JsonUIStore,
        fetcher: JsonUIDataFetcher?,
        report: JsonUIIssueReporter? = null,
    ): JsonUIDataSources {
        val issues = mutableListOf<JsonUIIssue>()
        val table = JsonUIDataSource.parseTable(JsonValue.parse(json), "data", issues)
        assertEquals(emptyList(), issues)
        return JsonUIDataSources(store, table, fetcher, this, report = report)
    }

    /** 時間切れ付きで回す。取得・購読はこのブロックの中で動くので、時間切れで止まり、待ち続けずに赤くなる。 */
    private fun runTest(body: suspend CoroutineScope.() -> Unit) = runBlocking { withTimeout(10_000) { body() } }

    /** 条件が成り立つまで待つ（時間切れなら失敗）。 */
    private suspend fun waitUntil(condition: () -> Boolean) {
        withTimeout(5_000) { while (!condition()) delay(1) }
    }

    private suspend fun waitFor(store: JsonUIStore, path: JsonPath, expected: JsonValue) {
        withTimeout(5_000) { store.values(path).first { it.strictlyEquals(expected) } }
    }

    @Test
    fun startLoadsAndReloadOnFetchesAgain() = runTest {
        val store = JsonUIStore(state = JsonValue.parse("""{"id": 1}"""))
        val data = sources("""{"item": {"request": {"id": "${'$'}{state.id}"}, "reloadOn": ["state.id"], "initial": "まだ"}}""", store, echoFetcher)
        assertEquals(JsonValue.parse("""{"status": "idle", "value": "まだ", "error": null}"""), store.value(JsonPath.of("data", "item")))
        data.start()
        assertEquals(JsonValue.Str("loading"), store.value(JsonPath.of("data", "item", "status")))
        waitFor(store, JsonPath.of("data", "item", "value"), JsonValue.parse("""{"echo": {"id": 1}}"""))
        store.set(JsonValue.Number(2.0), JsonPath.of("state", "id"))
        waitFor(store, JsonPath.of("data", "item", "value"), JsonValue.parse("""{"echo": {"id": 2}}"""))
        assertEquals(JsonValue.Str("success"), store.value(JsonPath.of("data", "item", "status")))
        data.stop()
    }

    /** `request` の中の `t()` は、渡した文言の表で評価する（16 節）。 */
    @Test
    fun requestSeesTheStrings() = runTest {
        val store = JsonUIStore()
        val issues = mutableListOf<JsonUIIssue>()
        val table = JsonUIDataSource.parseTable(
            JsonValue.parse("""{"item": {"request": {"q": "${'$'}{t('search.default', 3)}"}}}"""),
            "data",
            issues,
        )
        val strings = JsonUIStrings(mapOf("search.default" to "おすすめ {0} 件"))
        val data = JsonUIDataSources(store, table, echoFetcher, this, report = { issues += it }, strings = strings)
        data.start()
        waitFor(store, JsonPath.of("data", "item", "value"), JsonValue.parse("""{"echo": {"q": "おすすめ 3 件"}}"""))
        assertEquals(emptyList(), issues)
        data.stop()
    }

    /** reload アクションは取得の完了を待つので、続くアクションが新しい値を読める。 */
    @Test
    fun reloadActionWaitsForTheResult() = runTest {
        val store = JsonUIStore(state = JsonValue.parse("""{"q": "りんご"}"""))
        val data = sources("""{"s": {"request": "${'$'}{state.q}", "load": "manual"}}""", store, echoFetcher)
        data.start()
        val list = JsonUIActionList.parse(
            JsonValue.parse(
                """[{"type": "reload", "source": "s"}, {"type": "setState", "path": "seen", "value": "${'$'}{data.s.value.echo}"},
                   {"type": "reload", "source": "missing"}]""",
            ),
            "run",
            mutableListOf(),
        )
        val issues = mutableListOf<JsonUIIssue>()
        val runner = JsonUIActionRunner(store, report = { issues += it }, reload = { data.reload(it) })
        assertEquals(JsonUIRunOutcome.COMPLETED, withTimeout(5_000) { runner.run(list, "run") })
        assertEquals(JsonValue.Str("りんご"), store.value(JsonPath.of("state", "seen")))
        assertEquals(listOf("actionNotHandled@run.2"), issues.map { "${it.code.rawValue}@${it.location}" })
        data.stop()
    }

    /** 取得中に止めたら取り消して idle に戻り、待っている reload は失敗で返る。 */
    @Test
    fun stopCancelsTheFetch() = runTest {
        val store = JsonUIStore()
        val data = sources("""{"s": {"request": "r"}}""", store, { awaitCancellation() })
        data.start()
        val pending = async { data.reload("s") }
        waitUntil { data.waitingCount == 1 }
        data.stop()
        assertEquals(JsonUIActionResult.Failed(JsonUIError("stopped")), withTimeout(5_000) { pending.await() })
        assertEquals(JsonValue.Str("idle"), store.value(JsonPath.of("data", "s", "status")))
    }

    /** `currentFetcher` は取得のたびに引く。無いときは `no fetcher` の失敗と報告、後から渡せば次の取得から読める（仕様 11 節）。 */
    @Test
    fun currentFetcherIsLookedUpForEachFetch() = runTest {
        val store = JsonUIStore()
        val issues = mutableListOf<JsonUIIssue>()
        val table = JsonUIDataSource.parseTable(JsonValue.parse("""{"s": {"request": "r"}}"""), "data", issues)
        var current: JsonUIDataFetcher? = null
        val data = JsonUIDataSources(store, table, currentFetcher = { current }, scope = this, report = { issues += it })
        data.start()
        waitFor(store, JsonPath.of("data", "s", "status"), JsonValue.Str("error"))
        assertEquals(JsonValue.Str("no fetcher"), store.value(JsonPath.of("data", "s", "error", "message")))
        assertEquals(listOf("dataSourceFailed@data.s"), issues.map { "${it.code.rawValue}@${it.location}" })

        current = echoFetcher
        assertEquals(JsonUIActionResult.Handled(JsonValue.parse("""{"echo": "r"}""")), withTimeout(5_000) { data.reload("s") })
        current = null
        assertEquals(JsonUIActionResult.Failed(JsonUIError("no fetcher")), withTimeout(5_000) { data.reload("s") })
        assertEquals(List(2) { "dataSourceFailed@data.s" }, issues.map { "${it.code.rawValue}@${it.location}" })
        data.stop()
    }

    /** Fetcher が無ければ報告して error にする。 */
    @Test
    fun noFetcherIsReported() = runTest {
        val store = JsonUIStore()
        val issues = mutableListOf<JsonUIIssue>()
        val data = sources("""{"s": {"request": "r"}}""", store, null) { issues += it }
        data.start()
        waitFor(store, JsonPath.of("data", "s", "status"), JsonValue.Str("error"))
        assertEquals(listOf("dataSourceFailed@data.s"), issues.map { "${it.code.rawValue}@${it.location}" })
        assertEquals(JsonValue.Str("no fetcher"), store.value(JsonPath.of("data", "s", "error", "message")))
    }

    /** JsonUIError でない失敗は、固定の文言にして報告する。 */
    @Test
    fun otherErrorIsReportedWithAFixedMessage() = runTest {
        val store = JsonUIStore()
        val issues = mutableListOf<JsonUIIssue>()
        val data = sources("""{"s": {"request": "r"}}""", store, { throw IllegalStateException("boom") }) { issues += it }
        data.start()
        waitFor(store, JsonPath.of("data", "s", "status"), JsonValue.Str("error"))
        assertEquals(JsonValue.parse("""{"message": "request failed", "data": null}"""), store.value(JsonPath.of("data", "s", "error")))
        assertEquals(listOf("dataSourceFailed@data.s"), issues.map { "${it.code.rawValue}@${it.location}" })
        data.stop()
    }

    /** JsonUIError の失敗は error にそのまま出て、reload アクションは列を止める。 */
    @Test
    fun failedReloadStopsTheList() = runTest {
        val store = JsonUIStore()
        val fetcher = JsonUIDataFetcher { throw JsonUIError("圏外です📡", JsonValue.parse("""{"code": 503}""")) }
        val data = sources("""{"s": {"request": "r", "load": "manual"}}""", store, fetcher)
        data.start()
        val list = JsonUIActionList.parse(
            JsonValue.parse("""[{"type": "reload", "source": "s"}, {"type": "setState", "path": "seen", "value": true}]"""),
            "run",
            mutableListOf(),
        )
        val issues = mutableListOf<JsonUIIssue>()
        val runner = JsonUIActionRunner(store, report = { issues += it }, reload = { data.reload(it) })
        assertEquals(JsonUIRunOutcome.FAILED, withTimeout(5_000) { runner.run(list, "run") })
        assertEquals(JsonValue.Null, store.value(JsonPath.of("state", "seen")))
        assertEquals(
            JsonValue.parse("""{"message": "圏外です📡", "data": {"code": 503}}"""),
            store.value(JsonPath.of("data", "s", "error")),
        )
        assertEquals(emptyList(), issues)
        data.stop()
    }

    /** start を続けて 2 回呼んでも、購読は 1 つ。stop のあとの start で購読し直す。 */
    @Test
    fun startTwiceWatchesOnce() = runTest {
        val store = JsonUIStore(state = JsonValue.parse("""{"id": 1}"""))
        var count = 0
        val fetcher = JsonUIDataFetcher { request ->
            count += 1
            JsonValue.Object(mapOf("echo" to request))
        }
        val data = sources("""{"s": {"request": "${'$'}{state.id}", "reloadOn": ["state.id"]}}""", store, fetcher)
        data.start()
        data.start()
        assertEquals(1, data.watchingCount)
        waitFor(store, JsonPath.of("data", "s", "value"), JsonValue.parse("""{"echo": 1}"""))
        store.set(JsonValue.Number(2.0), JsonPath.of("state", "id"))
        waitFor(store, JsonPath.of("data", "s", "value"), JsonValue.parse("""{"echo": 2}"""))
        // 購読が 2 つあれば、2 つ目の changed がここまでに取得をもう 1 回始めている。
        repeat(20) { yield() }
        assertEquals(2, count)
        data.stop()
        assertEquals(0, data.watchingCount)
        data.start()
        assertEquals(1, data.watchingCount)
        data.stop()
    }

    /** start の直後の変化も取りこぼさない。 */
    @Test
    fun changeRightAfterStartIsSeen() = runTest {
        val store = JsonUIStore(state = JsonValue.parse("""{"id": 1}"""))
        val data = sources("""{"s": {"request": "${'$'}{state.id}", "reloadOn": ["state.id"]}}""", store, echoFetcher)
        data.start()
        store.set(JsonValue.Number(2.0), JsonPath.of("state", "id"))
        waitFor(store, JsonPath.of("data", "s", "value"), JsonValue.parse("""{"echo": 2}"""))
        data.stop()
    }

    /** 待っている reload を取り消すと、実行は取り消しで抜け、待ちは外れる。取得は続ける。 */
    @Test
    fun cancellingAWaitingReload() = runTest {
        val store = JsonUIStore()
        val data = sources("""{"s": {"request": "r", "load": "manual"}}""", store, { awaitCancellation() })
        data.start()
        val list = JsonUIActionList.parse(
            JsonValue.parse("""[{"type": "reload", "source": "s"}, {"type": "setState", "path": "seen", "value": true}]"""),
            "run",
            mutableListOf(),
        )
        val runner = JsonUIActionRunner(store, reload = { data.reload(it) })
        val job = launch { runner.run(list, "run") }
        waitUntil { data.waitingCount == 1 }
        job.cancel()
        withTimeout(5_000) { job.join() }
        assertTrue(job.isCancelled)
        assertEquals(0, data.waitingCount)
        assertEquals(JsonValue.Null, store.value(JsonPath.of("state", "seen")))
        assertEquals(JsonValue.Str("loading"), store.value(JsonPath.of("data", "s", "status")))
        data.stop()
    }
}
