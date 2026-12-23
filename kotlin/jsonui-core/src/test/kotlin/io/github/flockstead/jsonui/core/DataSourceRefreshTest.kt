package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.action.JsonUIError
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

/** 手で進める時計。`sleep` は待つ秒数を覚えて、[fire] されるまで止まる。 */
private class ManualRefreshClock : JsonUIRefreshClock {
    var time = 0.0
    val sleeps = mutableListOf<Double>()
    private var pending: CompletableDeferred<Unit>? = null

    override fun now(): Double = time

    override suspend fun sleep(seconds: Double) {
        sleeps += seconds
        val wait = CompletableDeferred<Unit>()
        pending = wait
        wait.await()
    }

    /** 最後に始めた待ちを終わらせる。 */
    fun fire() {
        pending?.complete(Unit)
        pending = null
    }
}

/** 決めた順に成功・失敗する Fetcher。 */
private class RefreshFetcher(private val failAt: Set<Int>) : JsonUIDataFetcher {
    val requests: MutableList<JsonValue> = Collections.synchronizedList(mutableListOf())

    override suspend fun fetch(request: JsonValue): JsonValue {
        requests += request
        val n = requests.size
        if (n in failAt) throw JsonUIError("offline")
        return JsonValue.Number(n.toDouble())
    }
}

/**
 * [JsonUIDataSources] の `refreshInterval`（仕様 11.3 節）の配管。待つ秒数そのものは `schema/samples/data/refresh.json`。
 * Swift 側（`DataSourceRefreshTests`）と同じ流れを確かめる。
 */
class DataSourceRefreshTest {
    private fun CoroutineScope.sources(fetcher: JsonUIDataFetcher, store: JsonUIStore, clock: ManualRefreshClock): JsonUIDataSources {
        val issues = mutableListOf<JsonUIIssue>()
        val table = JsonUIDataSource.parseTable(JsonValue.parse("""{"s": {"request": "r", "refreshInterval": 30}}"""), "data", issues)
        assertEquals(emptyList(), issues)
        return JsonUIDataSources(store, table, fetcher, this).also { it.refreshClock = clock }
    }

    private fun runTest(body: suspend CoroutineScope.() -> Unit) = runBlocking { withTimeout(10_000) { body() } }

    private suspend fun waitUntil(condition: () -> Boolean) {
        withTimeout(5_000) { while (!condition()) delay(1) }
    }

    private fun status(store: JsonUIStore) = store.value(JsonPath.of("data", "s", "status"))

    /** 終わってから 30 秒待って読み直す。続けて失敗したら 60 秒、成功したら 30 秒に戻る。 */
    @Test
    fun refreshesAfterTheIntervalAndBacksOffOnFailure() = runTest {
        val store = JsonUIStore()
        val clock = ManualRefreshClock()
        val fetcher = RefreshFetcher(failAt = setOf(2))
        val data = sources(fetcher, store, clock)
        data.start()
        waitUntil { clock.sleeps.size == 1 }
        assertEquals(JsonValue.Str("success"), status(store))
        assertEquals(listOf(30.0), clock.sleeps)
        assertEquals(1, data.refreshWaitingCount)
        clock.fire()
        waitUntil { clock.sleeps.size == 2 }
        assertEquals(JsonValue.Str("error"), status(store))
        assertEquals(listOf(30.0, 60.0), clock.sleeps)
        clock.fire()
        waitUntil { clock.sleeps.size == 3 }
        assertEquals(JsonValue.Number(3.0), store.value(JsonPath.of("data", "s", "value")))
        assertEquals(listOf(30.0, 60.0, 30.0), clock.sleeps)
        assertEquals(3, fetcher.requests.size)
        data.stop()
        assertEquals(0, data.refreshWaitingCount)
    }

    /** 隠れている間は待たない。表示し直したら、前の取得が終わった時から測った残りを待つ（もう時が来ていればすぐ読む）。 */
    @Test
    fun hiddenSourcesWaitOnlyForTheRestOfTheInterval() = runTest {
        val store = JsonUIStore()
        val clock = ManualRefreshClock()
        val fetcher = RefreshFetcher(failAt = emptySet())
        val data = sources(fetcher, store, clock)
        data.start()
        waitUntil { clock.sleeps.size == 1 }
        clock.time = 10.0
        data.stop()
        assertEquals(0, data.refreshWaitingCount)
        data.start()
        waitUntil { clock.sleeps.size == 2 }
        assertEquals(20.0, clock.sleeps[1])
        data.stop()
        clock.time = 100.0
        data.start()
        waitUntil { clock.sleeps.size == 3 }
        assertEquals(0.0, clock.sleeps[2])
        clock.fire()
        waitUntil { fetcher.requests.size == 2 && status(store) == JsonValue.Str("success") }
        // 読み直しが終わった時（100 秒）から測り直す。
        waitUntil { clock.sleeps.size == 4 }
        assertEquals(30.0, clock.sleeps[3])
        data.stop()
    }

    /** `reload` で読み直したら、その終わりから測り直す（前の待ちは捨てる）。 */
    @Test
    fun reloadRestartsTheWait() = runTest {
        val store = JsonUIStore()
        val clock = ManualRefreshClock()
        val fetcher = RefreshFetcher(failAt = emptySet())
        val data = sources(fetcher, store, clock)
        data.start()
        waitUntil { clock.sleeps.size == 1 }
        clock.time = 20.0
        data.reload("s")
        waitUntil { clock.sleeps.size == 2 }
        assertEquals(listOf(30.0, 30.0), clock.sleeps)
        assertEquals(1, data.refreshWaitingCount)
        data.stop()
    }
}
