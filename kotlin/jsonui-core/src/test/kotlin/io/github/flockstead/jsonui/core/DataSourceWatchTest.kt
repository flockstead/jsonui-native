package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.action.JsonUIError
import io.github.flockstead.jsonui.core.data.JsonUIDataSources
import io.github.flockstead.jsonui.core.document.JsonUIDataSource
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.Test
import kotlin.test.assertEquals

/** 値の列を返す Fetcher（購読型の取得。設計書 7.6 節）。 */
private class WatchFetcher(private val make: () -> Flow<JsonValue>) : JsonUIDataFetcher {
    // データソースが values を通っていることを確かめるため、fetch は使われたら失敗する。
    override suspend fun fetch(request: JsonValue): JsonValue = throw AssertionError("fetch must not be called")

    override fun values(request: JsonValue): Flow<JsonValue> = make()
}

class DataSourceWatchTest {
    private fun CoroutineScope.sources(
        json: String,
        store: JsonUIStore,
        fetcher: JsonUIDataFetcher,
        report: JsonUIIssueReporter? = null,
    ): JsonUIDataSources {
        val issues = mutableListOf<JsonUIIssue>()
        val table = JsonUIDataSource.parseTable(JsonValue.parse(json), "data", issues)
        assertEquals(emptyList(), issues)
        return JsonUIDataSources(store, table, fetcher, this, report = report)
    }

    private suspend fun waitUntil(condition: () -> Boolean) {
        withTimeout(5_000) { while (!condition()) delay(1) }
    }

    private suspend fun waitFor(store: JsonUIStore, path: JsonPath, expected: JsonValue) {
        withTimeout(5_000) { store.values(path).first { it.strictlyEquals(expected) } }
    }

    /** 時間切れ付きで回す。取得・購読はこのブロックの中で動くので、時間切れで止まり、待ち続けずに赤くなる。 */
    private fun runTest(body: suspend CoroutineScope.() -> Unit) = runBlocking { withTimeout(10_000) { body() } }

    private val value = JsonPath.of("data", "s", "value")
    private val status = JsonPath.of("data", "s", "status")

    /** キャッシュが変わるたびに value が変わり、消えたら購読を外し、もう一度表示されたら購読し直す。 */
    @Test
    fun watchFollowsTheCacheAndResubscribes() = runTest {
        val cache = MutableStateFlow<JsonValue>(JsonValue.Str("カート🛒 1"))
        val store = JsonUIStore()
        val data = sources("""{"s": {"request": "cart"}}""", store, WatchFetcher { cache })
        data.start()
        waitFor(store, value, JsonValue.Str("カート🛒 1"))
        assertEquals(1, cache.subscriptionCount.value)
        cache.value = JsonValue.Str("カート🛒 2")
        waitFor(store, value, JsonValue.Str("カート🛒 2"))
        assertEquals(JsonValue.Str("success"), store.value(status))
        data.stop()
        waitUntil { cache.subscriptionCount.value == 0 }
        cache.value = JsonValue.Str("カート🛒 3")
        delay(20)
        assertEquals(JsonValue.Str("カート🛒 2"), store.value(value))
        assertEquals(JsonValue.Str("success"), store.value(status))
        data.start()
        waitFor(store, value, JsonValue.Str("カート🛒 3"))
        assertEquals(1, cache.subscriptionCount.value)
        data.stop()
        waitUntil { cache.subscriptionCount.value == 0 }
    }

    /** reload アクションは最初の値で返り、購読はそのまま続く。 */
    @Test
    fun reloadReturnsOnTheFirstValue() = runTest {
        val cache = MutableStateFlow<JsonValue>(JsonValue.Number(1.0))
        val store = JsonUIStore()
        val data = sources("""{"s": {"request": "r", "load": "manual"}}""", store, WatchFetcher { cache })
        data.start()
        assertEquals(JsonUIActionResult.Handled(JsonValue.Number(1.0)), withTimeout(5_000) { data.reload("s") })
        cache.value = JsonValue.Number(2.0)
        waitFor(store, value, JsonValue.Number(2.0))
        assertEquals(0, data.waitingCount)
        data.stop()
    }

    /** 値を 1 つも流さずに終えたら no value の失敗にして報告する。 */
    @Test
    fun emptyStreamIsNoValue() = runTest {
        val store = JsonUIStore()
        val issues = mutableListOf<JsonUIIssue>()
        val data = sources("""{"s": {"request": "r", "initial": "前"}}""", store, WatchFetcher { emptyFlow() }) { issues += it }
        data.start()
        waitFor(store, status, JsonValue.Str("error"))
        assertEquals(JsonValue.parse("""{"status": "error", "value": "前", "error": {"message": "no value", "data": null}}"""), store.value(JsonPath.of("data", "s")))
        assertEquals(listOf("dataSourceFailed@data.s"), issues.map { "${it.code.rawValue}@${it.location}" })
        data.stop()
    }

    /** 値を流したあとの失敗は error にし、最後の値を残す。 */
    @Test
    fun failureAfterValuesKeepsTheLastValue() = runTest {
        val store = JsonUIStore()
        val fetcher = WatchFetcher {
            flow {
                emit(JsonValue.Number(1.0))
                throw JsonUIError("切断", JsonValue.Number(503.0))
            }
        }
        val data = sources("""{"s": {"request": "r"}}""", store, fetcher)
        data.start()
        waitFor(store, status, JsonValue.Str("error"))
        assertEquals(
            JsonValue.parse("""{"status": "error", "value": 1, "error": {"message": "切断", "data": 503}}"""),
            store.value(JsonPath.of("data", "s")),
        )
        data.stop()
    }

    /** reload・reloadOn の変化で購読を置き換えると、古い購読は外れて 1 つだけ残る。 */
    @Test
    fun refetchReplacesTheSubscription() = runTest {
        val cache = MutableStateFlow<JsonValue>(JsonValue.Number(0.0))
        val store = JsonUIStore(state = JsonValue.parse("""{"q": "あ"}"""))
        val fetcher = WatchFetcher { cache }
        val data = sources("""{"s": {"request": "${'$'}{state.q}", "reloadOn": ["state.q"]}}""", store, fetcher)
        data.start()
        waitFor(store, value, JsonValue.Number(0.0))
        store.set(JsonValue.Str("か\u3099"), JsonPath.of("state", "q"))
        cache.value = JsonValue.Number(1.0)
        waitFor(store, value, JsonValue.Number(1.0))
        waitUntil { cache.subscriptionCount.value == 1 }
        assertEquals(JsonUIActionResult.Handled(JsonValue.Number(1.0)), withTimeout(5_000) { data.reload("s") })
        waitUntil { cache.subscriptionCount.value == 1 }
        delay(20)
        assertEquals(1, cache.subscriptionCount.value)
        data.stop()
        waitUntil { cache.subscriptionCount.value == 0 }
    }

    /** 画面に出ていない間の reload は、最初の値を受け取ったら購読を外し、表示されたら購読し直す。 */
    @Test
    fun reloadWhileStoppedDoesNotStaySubscribed() = runTest {
        val cache = MutableStateFlow<JsonValue>(JsonValue.Number(1.0))
        val store = JsonUIStore()
        val data = sources("""{"s": {"request": "r"}}""", store, WatchFetcher { cache })
        data.start()
        waitFor(store, value, JsonValue.Number(1.0))
        data.stop()
        waitUntil { cache.subscriptionCount.value == 0 }
        cache.value = JsonValue.Number(2.0)
        assertEquals(JsonUIActionResult.Handled(JsonValue.Number(2.0)), withTimeout(5_000) { data.reload("s") })
        waitUntil { cache.subscriptionCount.value == 0 }
        data.start()
        waitUntil { cache.subscriptionCount.value == 1 }
        data.stop()
    }

    /** アプリの Flow が投げた CancellationException は、取り消しではなく失敗として扱う。 */
    @Test
    fun appCancellationIsAFailure() = runTest {
        val store = JsonUIStore()
        val issues = mutableListOf<JsonUIIssue>()
        val fetcher = WatchFetcher {
            flow {
                emit(JsonValue.Number(1.0))
                throw CancellationException("x")
            }
        }
        val data = sources("""{"s": {"request": "r"}}""", store, fetcher) { issues += it }
        data.start()
        waitFor(store, status, JsonValue.Str("error"))
        assertEquals(
            JsonValue.parse("""{"status": "error", "value": 1, "error": {"message": "request failed", "data": null}}"""),
            store.value(JsonPath.of("data", "s")),
        )
        assertEquals(listOf("dataSourceFailed@data.s"), issues.map { "${it.code.rawValue}@${it.location}" })
        data.stop()
    }

    /** flowOn で別のスレッドから流した値も届き、stop で購読が外れる。 */
    @Test
    fun flowOnValuesArrive() = runTest {
        val cache = MutableStateFlow<JsonValue>(JsonValue.Number(1.0))
        val store = JsonUIStore()
        val fetcher = WatchFetcher { cache.map { JsonValue.Object(mapOf("n" to it)) }.flowOn(Dispatchers.Default) }
        val data = sources("""{"s": {"request": "r"}}""", store, fetcher)
        data.start()
        waitFor(store, value, JsonValue.parse("""{"n": 1}"""))
        cache.value = JsonValue.Number(2.0)
        waitFor(store, value, JsonValue.parse("""{"n": 2}"""))
        data.stop()
        waitUntil { cache.subscriptionCount.value == 0 }
    }
}
