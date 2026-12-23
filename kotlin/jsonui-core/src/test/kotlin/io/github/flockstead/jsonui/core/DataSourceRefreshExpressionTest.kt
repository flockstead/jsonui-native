package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.data.JsonUIDataSources
import io.github.flockstead.jsonui.core.data.JsonUIRefreshClock
import io.github.flockstead.jsonui.core.document.JsonUIDataSource
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import java.util.Collections
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 手で進める時計（[DataSourceRefreshTest] のものと同じ）。 */
private class ExpressionRefreshClock : JsonUIRefreshClock {
    val sleeps: MutableList<Double> = Collections.synchronizedList(mutableListOf())
    private var pending: CompletableDeferred<Unit>? = null

    override fun now(): Double = 0.0

    override suspend fun sleep(seconds: Double) {
        sleeps += seconds
        val wait = CompletableDeferred<Unit>()
        pending = wait
        wait.await()
    }

    fun fire() {
        pending?.complete(Unit)
        pending = null
    }
}

/** 何回目の取得かを返す Fetcher。 */
private class CountingFetcher : JsonUIDataFetcher {
    val requests: MutableList<JsonValue> = Collections.synchronizedList(mutableListOf())

    override suspend fun fetch(request: JsonValue): JsonValue {
        requests += request
        return JsonValue.Number(requests.size.toDouble())
    }
}

/**
 * 式で書いた `refreshInterval`（仕様 11.3 節）。評価した値から間隔を決めるのは `schema/samples/refresh/interval.json`、
 * いつ評価するか（取得が終わるたびと時が来たとき）はここ。Swift 側（`DataSourceRefreshExpressionTests`）と同じ流れ。
 */
class DataSourceRefreshExpressionTest {
    @Test
    fun intervalTable() {
        val cases = Samples.load(java.io.File(Samples.root, "refresh/interval.json"))["cases"]?.arrayValue.orEmpty()
        assertTrue(cases.isNotEmpty(), "refresh/interval.json: no cases")
        for (c in cases) {
            val value = c["value"] ?: fail("refresh/interval.json: value is required: $c")
            val issues = mutableListOf<JsonUIIssue>()
            val actual = JsonUIDataSource.resolveRefreshInterval(value, "data.a.refreshInterval", issues)
            val expected = c["interval"] ?: fail("refresh/interval.json: interval is required: $c")
            assertTrue(
                (actual?.let { JsonValue.Number(it) } ?: JsonValue.Null).strictlyEquals(expected),
                "$value: interval $actual, expected $expected",
            )
            val expectedIssues = (c["issues"]?.arrayValue ?: fail("refresh/interval.json: issues is required: $c")).map { it.stringValue }
            assertEquals(expectedIssues, issues.map { it.key }, "$value: issues")
        }
    }

    private fun runTest(body: suspend CoroutineScope.() -> Unit) = runBlocking { withTimeout(10_000) { body() } }

    private suspend fun waitUntil(condition: () -> Boolean) {
        withTimeout(5_000) { while (!condition()) delay(1) }
    }

    private fun CoroutineScope.sources(
        interval: String,
        store: JsonUIStore,
        fetcher: JsonUIDataFetcher,
        clock: ExpressionRefreshClock,
        issues: MutableList<JsonUIIssue>,
    ): JsonUIDataSources {
        val parsed = mutableListOf<JsonUIIssue>()
        val declaration = JsonValue.Object(
            mapOf("s" to JsonValue.Object(mapOf("request" to JsonValue.Str("r"), "refreshInterval" to JsonValue.Str(interval)))),
        )
        val table = JsonUIDataSource.parseTable(declaration, "data", parsed)
        assertEquals(emptyList(), parsed)
        val report: JsonUIIssueReporter = { synchronized(issues) { issues += it } }
        return JsonUIDataSources(store, table, fetcher, this, report = report).also { it.refreshClock = clock }
    }

    /** 待っている間に state が止める条件になったら、時が来ても読まずに待ちをやめる。 */
    @Test
    fun stopsWhenStateTurnsTheIntervalOff() = runTest {
        val store = JsonUIStore(state = JsonValue.Object(mapOf("done" to JsonValue.Bool(false))))
        val clock = ExpressionRefreshClock()
        val fetcher = CountingFetcher()
        val issues = mutableListOf<JsonUIIssue>()
        val data = sources("\${state.done ? null : 30}", store, fetcher, clock, issues)
        data.start()
        waitUntil { clock.sleeps.size == 1 }
        assertEquals(listOf(30.0), clock.sleeps)
        store.set(JsonValue.Bool(true), JsonPath.of("state", "done"))
        clock.fire()
        waitUntil { data.refreshWaitingCount == 0 }
        // 読み直していれば、時が来た所で loading になっている。
        assertEquals(JsonValue.Str("success"), store.value(JsonPath.of("data", "s", "status")))
        assertEquals(1, fetcher.requests.size)
        assertEquals(listOf(30.0), clock.sleeps)
        assertEquals(emptyList(), issues)
        data.stop()
    }

    /** 取得した値で間隔を決め直す（2 回目の値で止める）。 */
    @Test
    fun reevaluatesWithTheFetchedValue() = runTest {
        val store = JsonUIStore()
        val clock = ExpressionRefreshClock()
        val fetcher = CountingFetcher()
        val issues = mutableListOf<JsonUIIssue>()
        val data = sources("\${data.s.value >= 2 ? 0 : 30}", store, fetcher, clock, issues)
        data.start()
        waitUntil { clock.sleeps.size == 1 }
        clock.fire()
        waitUntil { fetcher.requests.size == 2 && store.value(JsonPath.of("data", "s", "value")) == JsonValue.Number(2.0) }
        waitUntil { data.refreshWaitingCount == 0 }
        assertEquals(listOf(30.0), clock.sleeps)
        assertEquals(emptyList(), issues)
        data.stop()
    }

    /** 数でも null でもない値は報告して止め、範囲の外の数は収めて報告する。 */
    @Test
    fun reportsValuesThatAreNotSeconds() = runTest {
        val store = JsonUIStore(state = JsonValue.Object(mapOf("s" to JsonValue.Str("六十秒⏱️"))))
        val clock = ExpressionRefreshClock()
        val issues = mutableListOf<JsonUIIssue>()
        val data = sources("\${state.s}", store, CountingFetcher(), clock, issues)
        data.start()
        waitUntil { synchronized(issues) { issues.isNotEmpty() } }
        assertEquals(listOf("invalidDataSource@data.s.refreshInterval"), synchronized(issues) { issues.map { it.key } })
        assertEquals(0, data.refreshWaitingCount)
        data.stop()

        val short = mutableListOf<JsonUIIssue>()
        val clock2 = ExpressionRefreshClock()
        val data2 = sources("\${1}", JsonUIStore(), CountingFetcher(), clock2, short)
        data2.start()
        waitUntil { clock2.sleeps.size == 1 }
        assertEquals(listOf(5.0), clock2.sleeps)
        assertEquals(listOf("invalidDataSource@data.s.refreshInterval"), synchronized(short) { short.map { it.key } })
        data2.stop()
    }
}
