package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.data.SduiDataSources
import io.github.flockstead.sdui.core.data.SduiRefreshClock
import io.github.flockstead.sdui.core.document.SduiDataSource
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import java.util.Collections
import kotlin.test.Test
import kotlin.test.assertEquals

/** 手で進める時計。`sleep` は待つ秒数を覚えて、[fire] されるまで止まる。 */
private class ManualRefreshClock : SduiRefreshClock {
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
private class RefreshFetcher(private val failAt: Set<Int>) : SduiDataFetcher {
    val requests: MutableList<JsonValue> = Collections.synchronizedList(mutableListOf())

    override suspend fun fetch(request: JsonValue): JsonValue {
        requests += request
        val n = requests.size
        if (n in failAt) throw SduiError("offline")
        return JsonValue.Number(n.toDouble())
    }
}

/**
 * [SduiDataSources] の `refreshInterval`（仕様 11.3 節）の配管。待つ秒数そのものは `schema/samples/data/refresh.json`。
 * Swift 側（`DataSourceRefreshTests`）と同じ流れを確かめる。
 */
class DataSourceRefreshTest {
    private fun CoroutineScope.sources(fetcher: SduiDataFetcher, store: SduiStore, clock: ManualRefreshClock): SduiDataSources {
        val issues = mutableListOf<SduiIssue>()
        val table = SduiDataSource.parseTable(JsonValue.parse("""{"s": {"request": "r", "refreshInterval": 30}}"""), "data", issues)
        assertEquals(emptyList(), issues)
        return SduiDataSources(store, table, fetcher, this).also { it.refreshClock = clock }
    }

    private fun runTest(body: suspend CoroutineScope.() -> Unit) = runBlocking { withTimeout(10_000) { body() } }

    private suspend fun waitUntil(condition: () -> Boolean) {
        withTimeout(5_000) { while (!condition()) delay(1) }
    }

    private fun status(store: SduiStore) = store.value(JsonPath.of("data", "s", "status"))

    /** 終わってから 30 秒待って読み直す。続けて失敗したら 60 秒、成功したら 30 秒に戻る。 */
    @Test
    fun refreshesAfterTheIntervalAndBacksOffOnFailure() = runTest {
        val store = SduiStore()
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
        val store = SduiStore()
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

    /** 前面にいない間は取得し直さない。戻ったら、前の取得が終わった時から測った残りを待つ。`reload` は止めず、その終わりから測る。 */
    @Test
    fun pausedSourcesDoNotRefreshUntilResumed() = runTest {
        val store = SduiStore()
        val clock = ManualRefreshClock()
        val fetcher = RefreshFetcher(failAt = emptySet())
        val data = sources(fetcher, store, clock)
        data.start()
        waitUntil { clock.sleeps.size == 1 }
        clock.time = 10.0
        data.refreshPaused = true
        assertEquals(0, data.refreshWaitingCount)
        data.refreshPaused = false
        waitUntil { clock.sleeps.size == 2 }
        assertEquals(20.0, clock.sleeps[1])
        data.refreshPaused = true
        clock.time = 40.0
        data.reload("s")
        assertEquals(2, fetcher.requests.size)
        assertEquals(0, data.refreshWaitingCount)
        clock.time = 100.0
        data.refreshPaused = false
        waitUntil { clock.sleeps.size == 3 }
        assertEquals(0.0, clock.sleeps[2])
        clock.fire()
        waitUntil { fetcher.requests.size == 3 }
        data.stop()
        // 消えている間に前面に戻っても待たない。
        data.refreshPaused = true
        data.refreshPaused = false
        assertEquals(0, data.refreshWaitingCount)
    }

    /** `reload` で読み直したら、その終わりから測り直す（前の待ちは捨てる）。 */
    @Test
    fun reloadRestartsTheWait() = runTest {
        val store = SduiStore()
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
