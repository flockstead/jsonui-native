package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.action.JsonUIError
import io.github.flockstead.jsonui.core.component.JsonUIAsyncPhase
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUIMemoryScreenCache
import io.github.flockstead.jsonui.core.document.JsonUIScreenCache
import io.github.flockstead.jsonui.core.document.JsonUIScreenCacheEntry
import io.github.flockstead.jsonui.core.document.JsonUIScreenLoadState.Phase
import io.github.flockstead.jsonui.core.document.JsonUIScreenLoadState.Source
import io.github.flockstead.jsonui.core.document.JsonUIScreenLoader
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** 呼ばれるたびに待ち、テストが [resume] で結果を渡すまで返さない Fetcher。取り消されたら数える。 */
private class ControlledFetcher(
    /** 取り消しを無視して、[resume] まで待つ（取り消しを見ない Fetcher の実装の代わり）。 */
    private val ignoresCancellation: Boolean = false,
) : JsonUIDataFetcher {
    private val waiting = ArrayDeque<CompletableDeferred<Result<JsonValue>>>()
    var callCount = 0
    var cancelCount = 0
    val pendingCount: Int get() = waiting.size

    override suspend fun fetch(request: JsonValue): JsonValue {
        callCount += 1
        val deferred = CompletableDeferred<Result<JsonValue>>()
        waiting.addLast(deferred)
        try {
            if (ignoresCancellation) {
                // 取り消されても待ち続け、渡された結果をそのまま返す。
                val result = withContext(NonCancellable) { deferred.await() }
                if (!currentCoroutineContext().isActive) cancelCount += 1
                return result.getOrThrow()
            }
            return deferred.await().getOrThrow()
        } catch (e: CancellationException) {
            cancelCount += 1
            throw e
        } finally {
            waiting.remove(deferred)
        }
    }

    /** いちばん古い待ちに結果を渡す。 */
    fun resume(result: Result<JsonValue>) {
        waiting.firstOrNull()?.complete(result)
    }
}

/** 読むたびに待ち、テストが [resume] で結果を渡すまで返さないキャッシュ。 */
private class ControlledScreenCache : JsonUIScreenCache {
    private val waiting = ArrayDeque<CompletableDeferred<JsonUIScreenCacheEntry?>>()
    var readCount = 0
    val writes = mutableListOf<JsonValue>()
    val pendingCount: Int get() = waiting.size

    override suspend fun read(request: JsonValue): JsonUIScreenCacheEntry? {
        readCount += 1
        val deferred = CompletableDeferred<JsonUIScreenCacheEntry?>()
        waiting.addLast(deferred)
        try {
            return deferred.await()
        } finally {
            waiting.remove(deferred)
        }
    }

    override suspend fun write(request: JsonValue, document: JsonValue) {
        writes += document
    }

    fun resume(entry: JsonUIScreenCacheEntry?) {
        waiting.firstOrNull()?.complete(entry)
    }
}

/** 読むと無し。書くたびに待ち、テストが [release] するまで書き終えないキャッシュ（遅いディスクの代わり）。 */
private class GatedWriteCache : JsonUIScreenCache {
    private val gates = ArrayDeque<CompletableDeferred<Unit>>()
    val started = mutableListOf<JsonValue>()
    val finished = mutableListOf<JsonValue>()
    private var writing = 0
    var maxWriting = 0

    /** [releaseAll] の後は待たずに書く（赤のときに、後から始まった書き込みでテストが止まらないように）。 */
    private var open = false

    override suspend fun read(request: JsonValue): JsonUIScreenCacheEntry? = null

    override suspend fun write(request: JsonValue, document: JsonValue) {
        started += document
        if (open) {
            finished += document
            return
        }
        writing += 1
        maxWriting = maxOf(maxWriting, writing)
        val gate = CompletableDeferred<Unit>()
        gates.addLast(gate)
        try {
            gate.await()
        } finally {
            gates.remove(gate)
            writing -= 1
        }
        finished += document
    }

    /** いちばん古い書き込みを終わらせる。 */
    fun release() {
        gates.firstOrNull()?.complete(Unit)
    }

    fun releaseAll() {
        open = true
        gates.toList().forEach { it.complete(Unit) }
    }
}

/** 読み書きで投げるキャッシュ。 */
private class ThrowingScreenCache : JsonUIScreenCache {
    override suspend fun read(request: JsonValue): JsonUIScreenCacheEntry? = throw IllegalStateException("disk")

    override suspend fun write(request: JsonValue, document: JsonValue): Unit = throw IllegalStateException("disk")
}

class ScreenLoaderTest {
    private val request = JsonValue.parse("""{"screen": "ホーム"}""")

    /** 日本語・結合文字（か + U+3099）・異体字セレクタ付きの絵文字を含むドキュメント。 */
    private val network = JsonValue.parse("""{"body": {"type": "text", "props": {"text": "取得 が ❤️"}}}""")
    private val cached = JsonValue.parse("""{"body": {"type": "text", "props": {"text": "キャッシュ"}}}""")
    private val bundled = JsonValue.parse("""{"body": {"type": "text", "props": {"text": "同梱"}}}""")
    private val clock = 1_000_000_000L

    private val issues = mutableListOf<JsonUIIssue>()
    private val keys: List<String> get() = issues.map { "${it.code.rawValue}@${it.location}" }

    private fun text(loader: JsonUIScreenLoader): String? = loader.snapshot.value.document?.body?.props?.get("text")?.stringValue

    /** 時間切れ付きで回す。取得はこのブロックの中で動くので、時間切れで止まり、待ち続けずに赤くなる。 */
    private fun runTest(body: suspend CoroutineScope.() -> Unit) = runBlocking { withTimeout(10_000) { body() } }

    /** 条件が成り立つまで待つ（時間切れなら失敗）。 */
    private suspend fun waitUntil(condition: () -> Boolean) {
        withTimeout(5_000) { while (!condition()) delay(1) }
    }

    @Test
    fun fetchesWithoutCacheAndWritesIt() = runTest {
        val fetcher = ControlledFetcher()
        val cache = JsonUIMemoryScreenCache { clock }
        val loader = JsonUIScreenLoader(request, fetcher, this, cache, now = { clock })
        loader.start()
        assertEquals(Phase.LOADING, loader.snapshot.value.phase)
        waitUntil { fetcher.pendingCount == 1 }
        assertTrue(loader.snapshot.value.refreshing)
        fetcher.resume(Result.success(network))
        waitUntil { loader.snapshot.value.phase == Phase.READY }
        assertEquals(Source.NETWORK, loader.snapshot.value.source)
        assertEquals("取得 が ❤️", text(loader))
        assertFalse(loader.snapshot.value.refreshing)
        assertNull(loader.snapshot.value.error)
        assertEquals(1, loader.snapshot.value.documentRevision)
        withTimeout(5_000) { while (cache.read(request)?.document != network) delay(1) }
    }

    @Test
    fun freshCacheIsShownWithoutFetching() = runTest {
        val fetcher = ControlledFetcher()
        val cache = JsonUIMemoryScreenCache { clock - 59_000 }
        cache.write(request, cached)
        val loader = JsonUIScreenLoader(request, fetcher, this, cache, maxAge = 60.0, now = { clock })
        loader.start()
        waitUntil { loader.snapshot.value.phase == Phase.READY }
        assertEquals(Source.CACHE, loader.snapshot.value.source)
        assertEquals("キャッシュ", text(loader))
        assertFalse(loader.snapshot.value.refreshing)
        yield()
        assertEquals(0, fetcher.callCount)
    }

    @Test
    fun staleCacheIsShownThenRefreshed() = runTest {
        val fetcher = ControlledFetcher()
        // ちょうど maxAge 経ったものは古い。
        val cache = JsonUIMemoryScreenCache { clock - 60_000 }
        cache.write(request, cached)
        val loader = JsonUIScreenLoader(request, fetcher, this, cache, maxAge = 60.0, now = { clock })
        loader.start()
        waitUntil { fetcher.pendingCount == 1 }
        assertEquals(Phase.READY, loader.snapshot.value.phase)
        assertEquals(Source.CACHE, loader.snapshot.value.source)
        assertTrue(loader.snapshot.value.refreshing)
        fetcher.resume(Result.success(network))
        waitUntil { loader.snapshot.value.source == Source.NETWORK }
        assertEquals("取得 が ❤️", text(loader))
    }

    @Test
    fun brokenCacheIsReportedAndFetched() = runTest {
        val fetcher = ControlledFetcher()
        val cache = JsonUIMemoryScreenCache { clock }
        cache.write(request, JsonValue.parse("""["not", "an", "object"]"""))
        val loader = JsonUIScreenLoader(request, fetcher, this, cache, maxAge = 60.0, report = { issues += it }, now = { clock })
        loader.start()
        waitUntil { fetcher.pendingCount == 1 }
        assertEquals(Phase.LOADING, loader.snapshot.value.phase)
        assertEquals(listOf("screenLoadFailed@screen.cache"), keys)
        loader.stop()
    }

    @Test
    fun cacheErrorsAreReported() = runTest {
        val fetcher = ControlledFetcher()
        val loader = JsonUIScreenLoader(request, fetcher, this, ThrowingScreenCache(), report = { issues += it })
        loader.start()
        waitUntil { fetcher.pendingCount == 1 }
        fetcher.resume(Result.success(network))
        waitUntil { loader.snapshot.value.phase == Phase.READY }
        waitUntil { issues.size == 2 }
        assertEquals(listOf("screenLoadFailed@screen.cache", "screenLoadFailed@screen.cache"), keys)
    }

    @Test
    fun failureShowsFallback() = runTest {
        val fetcher = ControlledFetcher()
        val loader = JsonUIScreenLoader(request, fetcher, this, fallback = bundled, report = { issues += it })
        loader.start()
        waitUntil { fetcher.pendingCount == 1 }
        fetcher.resume(Result.failure(java.io.IOException("offline")))
        waitUntil { loader.snapshot.value.phase == Phase.READY }
        assertEquals(Source.FALLBACK, loader.snapshot.value.source)
        assertEquals("同梱", text(loader))
        assertEquals("request failed", loader.snapshot.value.error?.message)
        assertEquals(listOf("screenLoadFailed@screen"), keys)
    }

    @Test
    fun jsonUIErrorIsKeptAndNotReported() = runTest {
        val fetcher = ControlledFetcher()
        val loader = JsonUIScreenLoader(request, fetcher, this, report = { issues += it })
        loader.start()
        waitUntil { fetcher.pendingCount == 1 }
        fetcher.resume(Result.failure(JsonUIError("メンテナンス中", JsonValue.parse("""{"code": 503}"""))))
        waitUntil { loader.snapshot.value.phase == Phase.FAILED }
        assertNull(loader.snapshot.value.document)
        assertEquals("メンテナンス中", loader.snapshot.value.error?.message)
        assertEquals(JsonValue.parse("""{"code": 503}"""), loader.snapshot.value.error?.data)
        assertEquals(emptyList(), keys)
    }

    @Test
    fun invalidFetchedDocumentFailsWithoutCaching() = runTest {
        val fetcher = ControlledFetcher()
        val cache = ControlledScreenCache()
        val loader = JsonUIScreenLoader(request, fetcher, this, cache, report = { issues += it })
        loader.start()
        waitUntil { cache.pendingCount == 1 }
        cache.resume(null)
        waitUntil { fetcher.pendingCount == 1 }
        fetcher.resume(Result.success(JsonValue.Str("<html>")))
        waitUntil { loader.snapshot.value.phase == Phase.FAILED }
        assertEquals("invalid document", loader.snapshot.value.error?.message)
        assertEquals(listOf("screenLoadFailed@screen"), keys)
        assertEquals(emptyList(), cache.writes)
    }

    @Test
    fun invalidFallbackIsReportedAndIgnored() = runTest {
        val fetcher = ControlledFetcher()
        val loader = JsonUIScreenLoader(request, fetcher, this, fallback = JsonValue.parse("""{"body": 1}"""), report = { issues += it })
        assertEquals(listOf("screenLoadFailed@screen.fallback"), keys)
        loader.start()
        waitUntil { fetcher.pendingCount == 1 }
        fetcher.resume(Result.failure(JsonUIError("offline")))
        waitUntil { loader.snapshot.value.phase == Phase.FAILED }
    }

    @Test
    fun stopCancelsFetchAndStartFetchesAgain() = runTest {
        val fetcher = ControlledFetcher()
        val loader = JsonUIScreenLoader(request, fetcher, this)
        loader.start()
        waitUntil { fetcher.pendingCount == 1 }
        loader.stop()
        waitUntil { fetcher.cancelCount == 1 }
        assertEquals(0, loader.fetchingCount)
        assertFalse(loader.snapshot.value.refreshing)
        loader.start()
        waitUntil { fetcher.pendingCount == 1 && fetcher.callCount == 2 }
        fetcher.resume(Result.success(network))
        waitUntil { loader.snapshot.value.phase == Phase.READY }
    }

    @Test
    fun stopWhileReadingCacheReadsAgain() = runTest {
        val fetcher = ControlledFetcher()
        val cache = ControlledScreenCache()
        val loader = JsonUIScreenLoader(request, fetcher, this, cache, maxAge = 60.0, now = { clock })
        loader.start()
        waitUntil { cache.pendingCount == 1 }
        loader.stop()
        assertEquals(Phase.IDLE, loader.snapshot.value.phase)
        loader.start()
        waitUntil { cache.readCount == 2 && cache.pendingCount == 1 }
        cache.resume(JsonUIScreenCacheEntry(cached, clock))
        waitUntil { loader.snapshot.value.phase == Phase.READY }
        assertEquals("キャッシュ", text(loader))
        assertEquals(0, fetcher.callCount)
    }

    @Test
    fun refreshCancelsRunningFetch() = runTest {
        val fetcher = ControlledFetcher()
        val loader = JsonUIScreenLoader(request, fetcher, this)
        loader.start()
        waitUntil { fetcher.pendingCount == 1 }
        loader.refresh()
        waitUntil { fetcher.cancelCount == 1 && fetcher.callCount == 2 && fetcher.pendingCount == 1 }
        assertEquals(1, loader.fetchingCount)
        fetcher.resume(Result.success(network))
        waitUntil { loader.snapshot.value.phase == Phase.READY }
        assertEquals(0, loader.fetchingCount)
    }

    /**
     * キャッシュへの書き込みは、前の書き込みが終わってから呼んだ順に呼ぶ（同時に 2 つ書かない）。
     * 遅れて終わった古い取得の結果が、新しい結果を上書きしない（Lean の模型 formal/screen の「最後に書くのは一番新しい取得」）。
     */
    @Test
    fun cacheWritesRunOneAtATimeInOrder() = runTest {
        val fetcher = ControlledFetcher()
        val cache = GatedWriteCache()
        val second = JsonValue.parse("""{"body": {"type": "text", "props": {"text": "2 回目"}}}""")
        val loader = JsonUIScreenLoader(request, fetcher, this, cache, now = { clock })
        try {
            loader.start()
            waitUntil { fetcher.pendingCount == 1 }
            fetcher.resume(Result.success(network))
            waitUntil { cache.started.size == 1 }
            loader.refresh()
            waitUntil { fetcher.pendingCount == 1 && fetcher.callCount == 2 }
            fetcher.resume(Result.success(second))
            waitUntil { text(loader) == "2 回目" }
            repeat(20) { yield() }
            // 1 つ目が書き終わるまで、2 つ目は呼ばない。
            assertEquals(listOf(network), cache.started)
            cache.release()
            waitUntil { cache.started.size == 2 }
            cache.release()
            waitUntil { cache.finished.size == 2 }
            assertEquals(listOf(network, second), cache.finished)
            assertEquals(1, cache.maxWriting)
        } finally {
            cache.releaseAll()
        }
    }

    @Test
    fun snapshotFlowsCurrentThenChanges() = runTest {
        val fetcher = ControlledFetcher()
        val loader = JsonUIScreenLoader(request, fetcher, this)
        assertEquals(Phase.IDLE, withTimeout(2_000) { loader.snapshot.first() }.phase)
        val ready = async { withTimeout(5_000) { loader.snapshot.first { it.phase == Phase.READY } } }
        loader.start()
        waitUntil { fetcher.pendingCount == 1 }
        fetcher.resume(Result.success(network))
        assertEquals(Source.NETWORK, ready.await().source)
    }

    @Test
    fun cacheOneSecondPastMaxAgeIsStale() = runTest {
        val fetcher = ControlledFetcher()
        val cache = JsonUIMemoryScreenCache { clock - 61_000 }
        cache.write(request, cached)
        val loader = JsonUIScreenLoader(request, fetcher, this, cache, maxAge = 60.0, now = { clock })
        loader.start()
        waitUntil { fetcher.pendingCount == 1 }
        assertEquals(Source.CACHE, loader.snapshot.value.source)
        assertEquals(1, loader.snapshot.value.documentRevision)
        fetcher.resume(Result.success(network))
        waitUntil { loader.snapshot.value.source == Source.NETWORK }
        assertEquals(2, loader.snapshot.value.documentRevision)
    }

    /** Fetcher の中の時間切れ（CancellationException の仲間）は、取り消しではなく失敗として扱う。 */
    @Test
    fun timeoutInsideFetcherIsAFailure() = runTest {
        val fetcher = JsonUIDataFetcher { withTimeout(1) { delay(1_000) }; network }
        val loader = JsonUIScreenLoader(request, fetcher, this, report = { issues += it })
        loader.start()
        waitUntil { loader.snapshot.value.phase == Phase.FAILED }
        assertEquals("request failed", loader.snapshot.value.error?.message)
        assertEquals(listOf("screenLoadFailed@screen"), keys)
    }

    /** その場で走るディスパッチャ（Dispatchers.Main.immediate など）でも、キャッシュと取得の結果を取りこぼさず、取得を残さない。 */
    @Test
    fun immediateDispatcherDeliversResults() {
        val scope = CoroutineScope(Dispatchers.Unconfined)
        try {
            val cache = JsonUIMemoryScreenCache { clock }
            val loader = JsonUIScreenLoader(request, JsonUIDataFetcher { network }, scope, cache, now = { clock })
            loader.start()
            assertEquals(Phase.READY, loader.snapshot.value.phase)
            assertEquals(Source.NETWORK, loader.snapshot.value.source)
            assertEquals(0, loader.fetchingCount)
            loader.refresh()
            loader.refresh()
            assertEquals(0, loader.fetchingCount)
            assertEquals(Source.NETWORK, loader.snapshot.value.source)
            assertEquals(network, runBlocking { cache.read(request) }?.document)
        } finally {
            scope.cancel()
        }
    }

    /** 取り消しを見ない Fetcher が、取り消した後に成功を返しても出さず、キャッシュに書かない。 */
    @Test
    fun resultOfCancelledFetchIsIgnored() = runTest {
        val fetcher = ControlledFetcher(ignoresCancellation = true)
        val cache = ControlledScreenCache()
        val loader = JsonUIScreenLoader(request, fetcher, this, cache)
        loader.start()
        waitUntil { cache.pendingCount == 1 }
        cache.resume(null)
        waitUntil { fetcher.pendingCount == 1 }
        loader.refresh()
        waitUntil { fetcher.pendingCount == 2 }
        fetcher.resume(Result.success(network)) // 取り消した古い方
        waitUntil { fetcher.pendingCount == 1 && fetcher.cancelCount == 1 }
        fetcher.resume(Result.failure(JsonUIError("offline"))) // 新しい方
        waitUntil { loader.snapshot.value.phase == Phase.FAILED }
        assertNull(loader.snapshot.value.source)
        assertEquals(0, loader.snapshot.value.documentRevision)

        loader.refresh()
        waitUntil { fetcher.pendingCount == 1 }
        loader.stop()
        fetcher.resume(Result.success(network)) // stop() で取り消した方
        waitUntil { fetcher.cancelCount == 2 }
        yield()
        // 取得し直しの途中で止めたので loading のまま（次の start() で取得する）。
        assertEquals(Phase.LOADING, loader.snapshot.value.phase)
        assertNull(loader.snapshot.value.document)
        assertEquals(emptyList(), cache.writes)
    }

    /** `currentFetcher` は取得のたびに引く。無いときは `no fetcher` の失敗と報告、後から渡せば次の取得から読める。 */
    @Test
    fun currentFetcherIsLookedUpForEachFetch() = runTest {
        var current: JsonUIDataFetcher? = null
        val loader = JsonUIScreenLoader(request, { current }, this, fallback = bundled, report = { issues += it })
        loader.start()
        waitUntil { loader.snapshot.value.phase == Phase.READY }
        assertEquals(Source.FALLBACK, loader.snapshot.value.source)
        assertEquals("no fetcher", loader.snapshot.value.error?.message)
        assertEquals(listOf("screenLoadFailed@screen"), keys)
        current = JsonUIDataFetcher { network }
        loader.refresh()
        waitUntil { loader.snapshot.value.source == Source.NETWORK }
        assertNull(loader.snapshot.value.error)
    }

    /**
     * 取得し直したドキュメントが、出しているキャッシュと正準等価な文字だけ違っても、取得したものに差し替える
     * （互換漢字の U+FA19 →「神」U+795E、「か」+ U+3099 →「が」U+304C、KELVIN SIGN U+212A → `K`）。
     */
    @Test
    fun refetchedDocumentThatDiffersOnlyByCanonicallyEquivalentTextReplacesTheCachedOne() = runTest {
        val stale = JsonValue.parse("""{"body": {"type": "text", "props": {"text": "\uFA19田 か\u3099 5\u212A"}}}""")
        val fresh = JsonValue.parse("""{"body": {"type": "text", "props": {"text": "\u795E田 \u304C 5K"}}}""")
        val fetcher = ControlledFetcher()
        val cache = JsonUIMemoryScreenCache { clock - 60_000 }
        cache.write(request, stale)
        val loader = JsonUIScreenLoader(request, fetcher, this, cache, maxAge = 60.0, now = { clock })
        loader.start()
        waitUntil { fetcher.pendingCount == 1 }
        assertEquals(Source.CACHE, loader.snapshot.value.source)
        assertEquals("\uFA19田 か\u3099 5\u212A", text(loader))
        assertEquals(1, loader.snapshot.value.documentRevision)
        fetcher.resume(Result.success(fresh))
        waitUntil { loader.snapshot.value.source == Source.NETWORK }
        assertEquals("\u795E田 \u304C 5K", text(loader))
        assertEquals(2, loader.snapshot.value.documentRevision)
    }

    /**
     * 取得し直したドキュメントが、出しているものと `-0` と `0` だけ違うなら、同じドキュメントとして差し替えない
     * （値の比べ方は `strictlyEquals`。数は値で比べる。data class の `==` は `-0.0` と `0.0` を別とみなす）。
     */
    @Test
    fun refetchedDocumentThatDiffersOnlyByNegativeZeroIsNotReplaced() = runTest {
        val stale = JsonValue.parse("""{"body": {"type": "text", "props": {"text": "キャッシュ", "opacity": 0}}}""")
        val fresh = JsonValue.parse("""{"body": {"type": "text", "props": {"text": "キャッシュ", "opacity": -0}}}""")
        assertTrue(stale.strictlyEquals(fresh))
        val fetcher = ControlledFetcher()
        val cache = JsonUIMemoryScreenCache { clock - 60_000 }
        cache.write(request, stale)
        val loader = JsonUIScreenLoader(request, fetcher, this, cache, maxAge = 60.0, now = { clock })
        loader.start()
        waitUntil { fetcher.pendingCount == 1 }
        assertEquals(1, loader.snapshot.value.documentRevision)
        fetcher.resume(Result.success(fresh))
        waitUntil { loader.snapshot.value.source == Source.NETWORK }
        assertEquals(1, loader.snapshot.value.documentRevision)
    }

    /** メモリのキャッシュは、正準等価な文字だけ違うリクエスト（互換漢字の U+FA19 と、ふつうの「神」U+795E）を別の鍵として持つ。 */
    @Test
    fun memoryCacheKeepsCanonicallyEquivalentRequestsApart() = runTest {
        val compatibility = JsonValue.parse("""{"url": "/users/\uFA19田"}""")
        val unified = JsonValue.parse("""{"url": "/users/\u795E田"}""")
        val cache = JsonUIMemoryScreenCache { clock }
        cache.write(compatibility, cached)
        assertNull(cache.read(unified))
        // 新しいキャッシュ（maxAge の内）があれば取得しないので、別のリクエストのキャッシュを引くと、別の画面を出したままになる。
        val fetcher = ControlledFetcher()
        val loader = JsonUIScreenLoader(unified, fetcher, this, cache, maxAge = 60.0, now = { clock })
        loader.start()
        waitUntil { fetcher.pendingCount == 1 || loader.snapshot.value.phase == Phase.READY }
        assertNull(text(loader))
        assertEquals(1, fetcher.callCount)
        loader.stop()
    }

    /** 何を描くか: ドキュメントがあれば CONTENT、無く FAILED なら ERROR、それ以外は LOADING（仕様 5 節）。 */
    @Test
    fun asyncPhaseOfSnapshot() {
        val document = JsonUIDocument.parse(network)
        fun phase(phase: Phase, document: JsonUIDocument?) =
            JsonUIScreenLoader.Snapshot(phase, null, document, null, false, 0).asyncPhase
        assertEquals(JsonUIAsyncPhase.LOADING, phase(Phase.IDLE, null))
        assertEquals(JsonUIAsyncPhase.LOADING, phase(Phase.LOADING, null))
        assertEquals(JsonUIAsyncPhase.ERROR, phase(Phase.FAILED, null))
        assertEquals(JsonUIAsyncPhase.CONTENT, phase(Phase.READY, document))
        // ドキュメントがあれば段階によらず中身を出す。
        assertEquals(JsonUIAsyncPhase.CONTENT, phase(Phase.LOADING, document))
        assertEquals(JsonUIAsyncPhase.CONTENT, phase(Phase.FAILED, document))
    }
}
