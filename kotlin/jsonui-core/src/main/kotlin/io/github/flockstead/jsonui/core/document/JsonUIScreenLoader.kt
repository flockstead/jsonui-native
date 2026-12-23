package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.action.JsonUIError
import io.github.flockstead.jsonui.core.component.JsonUIAsyncPhase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * 画面のドキュメントを、キャッシュ・取得・フォールバックから読み、パースして出します（`docs/spec/screen-loading.md`）。
 *
 * 状態の移り変わりは [JsonUIScreenLoadState] が決め、この型はその指示どおりにキャッシュを読み書きし、取得を始める・取り消すだけです。
 * - [start]（画面が表示された）で、初めてならキャッシュを読み、要れば取得する。
 * - [stop]（画面が消えた）で、キャッシュの読み込みと取得を止める（次の [start] で続ける）。
 * - [refresh] で取得し直す（引っ張って更新など）。
 *
 * 今の状態は [snapshot] で読みます。キャッシュと取得の結果はパースしてから状態に渡し、パースできなかったものは報告
 * （`screenLoadFailed`）に流します。読み込み・取得・書き込みは [scope] の中で走らせます。メインスレッドで動く画面のスコープ
 * （`lifecycleScope` など。`Dispatchers.Main.immediate` のようにその場で走るものでもよい）を渡し、どの関数もメインスレッドから呼んでください。
 * 中の状態はロックで守っていないので、複数のスレッドで走るスコープ（`Dispatchers.Default` など）は渡さないでください。
 *
 * @param request fetcher に渡すリクエストで、キャッシュの鍵。
 * @param currentFetcher 取得のたびに呼んで、その時の fetcher を使う（レンダラが、アプリが今渡しているものを使うため）。
 *   `fetch` だけを使う（購読しない）。`null` を返したら、その取得は `no fetcher` の失敗と `screenLoadFailed` の報告になる。
 * @param cache キャッシュ。`null` なら読まず・書かない。
 * @param maxAge キャッシュを新しいとみなす秒数。`null` なら、キャッシュを出しても必ず取得し直す。
 * @param fallback 取得に失敗し、キャッシュも無いときに出すドキュメント（アプリに同梱したもの）。パースできなければ報告して無いものとする。
 * @param componentLibrary 画面をパースするときに使う部品の束（[JsonUIComponentLibrary]。仕様 1.6 節）。取得・キャッシュ・フォールバックの
 *   どの画面にも使う。パースした後の画面は束を差し替えても変わらないので、画面を読む前に束を用意する。
 * @param now キャッシュの経過を測る時計（エポックからのミリ秒。テストで差し替える）。
 */
public class JsonUIScreenLoader(
    private val request: JsonValue,
    private val currentFetcher: () -> JsonUIDataFetcher?,
    private val scope: CoroutineScope,
    private val cache: JsonUIScreenCache? = null,
    maxAge: Double? = null,
    fallback: JsonValue? = null,
    private val report: JsonUIIssueReporter? = null,
    private val componentLibrary: JsonUIComponentLibrary = JsonUIComponentLibrary.EMPTY,
    private val now: () -> Long = System::currentTimeMillis,
) {
    /** いつも [fetcher] を使う。ほかの引数は主のコンストラクタと同じ。 */
    public constructor(
        request: JsonValue,
        fetcher: JsonUIDataFetcher,
        scope: CoroutineScope,
        cache: JsonUIScreenCache? = null,
        maxAge: Double? = null,
        fallback: JsonValue? = null,
        report: JsonUIIssueReporter? = null,
        componentLibrary: JsonUIComponentLibrary = JsonUIComponentLibrary.EMPTY,
        now: () -> Long = System::currentTimeMillis,
    ) : this(request, { fetcher }, scope, cache, maxAge, fallback, report, componentLibrary, now)
    // ラムダで渡すときは `JsonUIDataFetcher { … }` と書く（そのままのラムダは主のコンストラクタの currentFetcher になる）。

    /**
     * 出しているものと段階。[document] は出しているドキュメント（パースしたもの）、[error] は最後の失敗（取得に成功するまで残す）、
     * [refreshing] は取得している（出すものがあっても）。[documentRevision] は出すドキュメントが差し替わるたびに 1 増える番号
     * （0 は出していない。ビューを作り直すかの判定に使う）。
     */
    public class Snapshot internal constructor(
        public val phase: JsonUIScreenLoadState.Phase,
        public val source: JsonUIScreenLoadState.Source?,
        public val document: JsonUIDocument?,
        public val error: JsonUIError?,
        public val refreshing: Boolean,
        public val documentRevision: Int,
    ) {
        /** 何を描くか（仕様 5 節）。ドキュメントがあれば `CONTENT`、無く `FAILED` なら `ERROR`、それ以外（`IDLE`・`LOADING`）は `LOADING`。 */
        public val asyncPhase: JsonUIAsyncPhase
            get() = when {
                document != null -> JsonUIAsyncPhase.CONTENT
                phase == JsonUIScreenLoadState.Phase.FAILED -> JsonUIAsyncPhase.ERROR
                else -> JsonUIAsyncPhase.LOADING
            }
    }

    private val parsedFallback: JsonUIDocument? = fallback?.let { parse(it, LOCATION_FALLBACK) }
    private val state = JsonUIScreenLoadState(maxAge, if (parsedFallback == null) null else fallback)

    /** `state.document` をパースしたもの。 */
    private var document: JsonUIDocument? = null
    private var documentRevision = 0
    private val fetches = mutableMapOf<Long, Job>()
    private var cacheRead: Pair<Long, Job>? = null
    private var lastCacheReadID = 0L

    /** 最後に始めたキャッシュへの書き込み。次の書き込みはこれが終わってから呼ぶ。 */
    private var lastWrite: Job? = null

    private val mutableSnapshot = MutableStateFlow(Snapshot(JsonUIScreenLoadState.Phase.IDLE, null, null, null, false, 0))

    /** 今の状態。変わるたびに新しい値になります。 */
    public val snapshot: StateFlow<Snapshot> = mutableSnapshot.asStateFlow()

    /** 走っている取得の数（テスト用）。 */
    internal val fetchingCount: Int get() = fetches.size

    /** 画面が表示された。 */
    public fun start() {
        advance { it.start() }
    }

    /** 画面が消えた。キャッシュの読み込みと取得を止める。 */
    public fun stop() {
        cacheRead?.second?.cancel()
        cacheRead = null
        advance { it.stop() }
    }

    /** 取得し直す。 */
    public fun refresh() {
        advance { it.refresh() }
    }

    /** 状態を進め、指示を実行し、出すものを更新する。[parsed] は、この出来事で渡したドキュメントをパースしたもの。 */
    private fun advance(parsed: JsonUIDocument? = null, transition: (JsonUIScreenLoadState) -> List<JsonUIScreenLoadState.Effect>) {
        val before = state.document
        val effects = transition(state)
        // 値の比べの決まり（strictlyEquals。数は値で比べる）で比べる。data class の `!=` は -0.0 と 0.0 を別とみなし、
        // `0` が `-0` に変わっただけでビューを作り直していた（Swift と同じ。#545）。
        val after = state.document
        val same = if (after == null || before == null) after == before else after.strictlyEquals(before)
        if (!same) {
            document = if (state.source == JsonUIScreenLoadState.Source.FALLBACK) parsedFallback else parsed
            documentRevision += 1
        }
        mutableSnapshot.value = Snapshot(state.phase, state.source, document, state.error, state.refreshing, documentRevision)
        for (effect in effects) {
            when (effect) {
                JsonUIScreenLoadState.Effect.ReadCache -> readCache()
                is JsonUIScreenLoadState.Effect.Fetch -> {
                    // 登録してから走らせる（その場で走るディスパッチャでは、launch の中で取得を終えることがある）。
                    val job = startFetch(effect.id)
                    fetches[effect.id] = job
                    job.start()
                }
                is JsonUIScreenLoadState.Effect.Cancel -> fetches.remove(effect.id)?.cancel()
                is JsonUIScreenLoadState.Effect.WriteCache -> writeCache(effect.document)
            }
        }
    }

    private fun readCache() {
        val id = ++lastCacheReadID
        // 登録してから走らせる（その場で走るディスパッチャでは、launch の中で読み終えることがある）。
        val job = scope.launch(start = CoroutineStart.LAZY) {
            val entry = try {
                cache?.read(request)
            } catch (e: Exception) {
                currentCoroutineContext().ensureActive()
                report?.invoke(JsonUIIssue(JsonUIIssue.Code.SCREEN_LOAD_FAILED, LOCATION_CACHE, "cache read failed: $e"))
                null
            }
            currentCoroutineContext().ensureActive()
            cacheDidLoad(entry, id)
        }
        cacheRead = id to job
        job.start()
    }

    private fun cacheDidLoad(entry: JsonUIScreenCacheEntry?, id: Long) {
        // stop() の後に届いた古い読み込みは無視する（次の start() で読み直す）。
        if (cacheRead?.first != id) return
        cacheRead = null
        val parsed = entry?.let { parse(it.document, LOCATION_CACHE) }
        if (entry == null || parsed == null) {
            advance { it.cacheLoaded(null) }
            return
        }
        val age = (now() - entry.storedAtMillis) / 1000.0
        advance(parsed) { it.cacheLoaded(JsonUIScreenLoadState.CacheEntry(entry.document, age)) }
    }

    private fun startFetch(id: Long): Job {
        val fetcher = currentFetcher()
        if (fetcher == null) {
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.SCREEN_LOAD_FAILED, LOCATION_FETCH, "no fetcher for screen"))
            return scope.launch(start = CoroutineStart.LAZY) {
                fetches.remove(id)
                advance { it.failed(id, JsonUIError("no fetcher")) }
            }
        }
        return fetchWith(fetcher, id)
    }

    private fun fetchWith(fetcher: JsonUIDataFetcher, id: Long): Job = scope.launch(start = CoroutineStart.LAZY) {
        val json = try {
            fetcher.fetch(request)
        } catch (e: Exception) {
            // 取り消し（stop・取得し直し）なら CancellationException で抜ける。
            currentCoroutineContext().ensureActive()
            val error = e as? JsonUIError ?: JsonUIError("request failed").also {
                // プラットフォームで文言が変わるので、JSON には固定の文言を出し、中身は報告に流す。
                report?.invoke(JsonUIIssue(JsonUIIssue.Code.SCREEN_LOAD_FAILED, LOCATION_FETCH, "fetch failed: $e"))
            }
            fetches.remove(id)
            advance { it.failed(id, error) }
            return@launch
        }
        currentCoroutineContext().ensureActive()
        fetches.remove(id)
        val parsed = parse(json, LOCATION_FETCH)
        if (parsed == null) {
            advance { it.failed(id, JsonUIError("invalid document")) }
        } else {
            advance(parsed) { it.succeeded(id, json) }
        }
    }

    private fun writeCache(json: JsonValue) {
        val cache = cache ?: return
        // 前の書き込みが終わってから呼ぶ（呼んだ順に 1 つずつ書く。遅れて終わった古い取得の結果で新しいものを上書きしない。
        // 多重のディスパッチャでは、別々に launch した書き込みが呼ばれる順は決まらない）。
        val previous = lastWrite
        // 画面が消えても書き終える（取り消さない）。ATOMIC なので、スコープが取り消された直後でも始める。
        lastWrite = scope.launch(start = CoroutineStart.ATOMIC) {
            withContext(NonCancellable) {
                previous?.join()
                try {
                    cache.write(request, json)
                } catch (e: Exception) {
                    report?.invoke(JsonUIIssue(JsonUIIssue.Code.SCREEN_LOAD_FAILED, LOCATION_CACHE, "cache write failed: $e"))
                }
            }
        }
    }

    private fun parse(json: JsonValue, location: String): JsonUIDocument? = try {
        JsonUIDocument.parse(json, componentLibrary)
    } catch (e: JsonUIDocumentException) {
        report?.invoke(JsonUIIssue(JsonUIIssue.Code.SCREEN_LOAD_FAILED, location, "invalid document: $e"))
        null
    }

    private companion object {
        /** 取得の失敗・取得したものがパースできない。 */
        const val LOCATION_FETCH = "screen"

        /** キャッシュの読み書きの失敗・キャッシュがパースできない。 */
        const val LOCATION_CACHE = "screen.cache"

        /** フォールバックがパースできない。 */
        const val LOCATION_FALLBACK = "screen.fallback"
    }
}
