package io.github.flockstead.jsonui.core.data

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIError
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.document.JsonUIDataSource
import io.github.flockstead.jsonui.core.setting
import io.github.flockstead.jsonui.core.valueAt

/**
 * データソース 1 つの読み込みの状態と、その移り変わり。
 *
 * 出来事（表示された・消えた・`reload`・`loadMore`・`reloadOn` の変化・取得が流した値・取得の終わり）を受け取って、状態を進め、
 * 取得の開始・取り消しの指示を返すだけの型です。取得そのものは [JsonUIDataSources] が行います。
 * 決まりは `docs/spec/schema-v1.md` の 11 節と、共有の表 `schema/samples/data/` にあります。メインスレッドから呼んでください。
 */
public class JsonUIDataSourceState(source: JsonUIDataSource) {
    /** 読み込みの状態。`data.<名前>.status` に出す文字列と同じ。 */
    public enum class Status(public val rawValue: String) {
        IDLE("idle"),
        LOADING("loading"),
        SUCCESS("success"),
        ERROR("error"),
    }

    /** 取得の指示。 */
    public sealed interface Effect {
        /** 番号 [id] の取得を始める（`request` はこの時点の State で評価する）。 */
        public data class Fetch(val id: Long) : Effect

        /** 番号 [id] の取得を取り消す。 */
        public data class Cancel(val id: Long) : Effect
    }

    public val load: JsonUIDataSource.Load = source.load

    /** 続きのページを足す取り方（11.2 節）。`null` なら [loadMore] は何もしない。 */
    public val paging: JsonUIDataSource.Paging? = source.paging

    /** 表示中に取得し直す間隔（秒。11.3 節）。`null` なら取得し直さない（式で書いたときも `null`）。 */
    public val refreshInterval: Double? = source.refreshInterval

    /**
     * いま使う間隔。数で書いたなら [refreshInterval]、式で書いたなら [JsonUIDataSources] が評価するたびに書き換える
     * （評価するまでは `null`）。
     */
    internal var currentRefreshInterval: Double? = source.refreshInterval

    /** 購読で届いた値を差し替えるか足すか（仕様 11.4 節）。 */
    private val mode: JsonUIDataSource.Mode = source.mode
    private val limit: Int = source.limit
    private val initial: JsonValue = source.initial ?: JsonValue.Null

    /** [mode] が足すとき、値を足し始めた購読の番号（新しい取得の最初の値は [initial] から足す）。 */
    private var appendingId: Long? = null

    /**
     * 最後に届いた値を足せなかった理由（型が合わない・`null`）。[JsonUIDataSources] が報告に使い、次の値で消える。
     */
    internal var appendProblem: String? = null
        private set

    public var status: Status = Status.IDLE
        private set

    /** 最後に取得できた値（取得前は `initial`）。取得し直す間も残す。 */
    public var value: JsonValue = source.initial ?: JsonValue.Null
        private set

    /** 最後の失敗。成功するまで残す。 */
    public var error: JsonUIError? = null
        private set

    /** 表示されている（[start] から [stop] まで）。 */
    private var active = false

    /** 今の取得の番号。値を流している間（購読中）も、終わるまで持つ。 */
    private var inFlight: Long? = null

    /** 値を流している途中の購読を [stop] で止めた。次の [start] で購読し直す。 */
    private var interrupted = false
    private var lastId = 0L

    /** 続きのページの取得の番号。 */
    private var moreInFlight: Long? = null

    /** 続きのページの最後の失敗。次の [loadMore]・1 ページ目の取得まで残す。 */
    public var moreError: JsonUIError? = null
        private set(value) {
            field = value
            pageInvalid = false
        }

    /**
     * [moreError] が、届いたページの形の誤り（項目が配列でない）によるもの。[JsonUIDataSources] が報告に使う
     * （アプリの失敗の文言と取り違えないよう、文字列では見分けない）。
     */
    internal var pageInvalid: Boolean = false
        private set

    /** 1 ページ目から数えて、読んだページの数（1 ページ目の成功で 1）。 */
    private var pages = 0

    /** 最後に読んだページの項目が空だった（`hasMore` のパスが無いときの終わりの印）。 */
    private var lastPageEmpty = false

    /** 続けて失敗した 1 ページ目の取得の数（成功・値を受け取ったら 0）。間隔を延ばすのに使う。 */
    internal var failures: Int = 0
        private set

    /** 1 ページ目の取得が終わった（成功・失敗・流し終えた）回数。[JsonUIDataSources] が、間隔を測り始める時を知るのに使う。 */
    internal var settledCount: Int = 0
        private set

    /**
     * 今、取得し直すのを待っているなら、前の取得が終わってから待つ秒数。待っていなければ `null`。
     *
     * `refreshInterval` があり、表示中で、一度は読み終えていて（`success` か `error`）、ほかの取得（1 ページ目・続き・
     * 値を流している途中の購読）が無いときだけ待つ。
     */
    public val refreshDelay: Double?
        get() {
            val interval = currentRefreshInterval ?: return null
            if (!active || inFlight != null || moreInFlight != null) return null
            if (status != Status.SUCCESS && status != Status.ERROR) return null
            return backoffDelay(interval, failures)
        }

    /** 続きのページを取得している。 */
    public val loadingMore: Boolean get() = moreInFlight != null

    /** 番号 [id] が続きのページの取得か（1 回きりの `fetch` で読み、`page` を渡す）。 */
    public fun isLoadingMore(id: Long): Boolean = id == moreInFlight

    /** 続きのページがある（[loadMore] で読む）。1 ページ目を読むまでは `false`。 */
    public val hasMore: Boolean
        get() {
            val p = paging ?: return false
            if (pages <= 0) return false
            val items = (value.valueAt(p.items) as? JsonValue.Array)?.items ?: return false
            if (items.size >= MAX_PAGED_ITEMS) return false
            val more = p.hasMore ?: return !lastPageEmpty
            return value.valueAt(more) == JsonValue.Bool(true)
        }

    /**
     * 番号 [id] の取得の `request` に渡す `page`（`{"index", "cursor"}`）。
     *
     * 続きのページの取得なら、`index` は読んだページの数（0 から数えた次のページの番号）、`cursor` は今の値の
     * `paging.cursor` のパスの値。1 ページ目の取得なら `{"index": 0, "cursor": null}`。
     */
    public fun page(id: Long): JsonValue {
        if (id != moreInFlight) return JsonValue.Object(mapOf("index" to JsonValue.Number(0.0), "cursor" to JsonValue.Null))
        val cursor = paging?.cursor?.let { value.valueAt(it) } ?: JsonValue.Null
        return JsonValue.Object(mapOf("index" to JsonValue.Number(pages.toDouble()), "cursor" to cursor))
    }

    /** `data.<名前>` に出す値（`{"status", "value", "error"}`。`paging` があれば `loadingMore`・`hasMore`・`moreError` も）。 */
    public val published: JsonValue
        get() {
            fun errorValue(e: JsonUIError?): JsonValue =
                e?.let { JsonValue.Object(mapOf("message" to JsonValue.Str(it.message), "data" to it.data)) } ?: JsonValue.Null
            val base = mapOf("status" to JsonValue.Str(status.rawValue), "value" to value, "error" to errorValue(error))
            if (paging == null) return JsonValue.Object(base)
            return JsonValue.Object(
                base + mapOf(
                    "loadingMore" to JsonValue.Bool(loadingMore),
                    "hasMore" to JsonValue.Bool(hasMore),
                    "moreError" to errorValue(moreError),
                ),
            )
        }

    /** 表示された。`onAppear` で、まだ読んでいない・読み込みが途中で止まった・購読が途中で止まったなら読む。 */
    public fun start(): List<Effect> = start(changedWhileStopped = false)

    /**
     * 表示された。[changedWhileStopped] は、消えている間（`stop` から今まで）に `reloadOn` のどれかが変わったか。
     * 変わっていて、自分では読み始めず、一度でも読み始めていたなら、1 回取得し直す（仕様 11 節。出直した後も前の
     * `request` の結果を出し続けない）。
     */
    public fun start(changedWhileStopped: Boolean): List<Effect> {
        active = true
        if (load == JsonUIDataSource.Load.ON_APPEAR && (status == Status.IDLE || interrupted)) return fetch()
        if (!changedWhileStopped || status == Status.IDLE) return emptyList()
        return fetch()
    }

    /**
     * 消えた。取得中なら取り消す。値をまだ受け取っていなければ `idle` に戻し、
     * 値を流している途中の購読なら、受け取った値を残して次の [start] で購読し直す。
     */
    public fun stop(): List<Effect> {
        active = false
        val effects = cancelMore()
        val id = inFlight ?: return effects
        inFlight = null
        if (status == Status.LOADING) status = Status.IDLE else interrupted = true
        effects += Effect.Cancel(id)
        return effects
    }

    /**
     * `loadMore` アクション・一覧の `onEndReached`。表示中で、1 ページ目を読み終えていて（`success`）、ほかの取得が
     * 無く、続きがあるときだけ、続きのページを取得する。それ以外は何もしない（同時に 2 回来ても 1 回だけ読む）。
     */
    public fun loadMore(): List<Effect> {
        if (paging == null || !active || status != Status.SUCCESS || inFlight != null || moreInFlight != null || !hasMore) {
            return emptyList()
        }
        lastId++
        moreInFlight = lastId
        moreError = null
        return listOf(Effect.Fetch(lastId))
    }

    /** 続きのページの取得を取り消す（1 ページ目から読み直すとき・消えたとき）。 */
    private fun cancelMore(): MutableList<Effect> {
        val id = moreInFlight ?: return mutableListOf()
        moreInFlight = null
        return mutableListOf(Effect.Cancel(id))
    }

    /**
     * 続きのページが届いた。項目の配列を今の値の後ろ（`paging.direction` が `prepend` なら前）につなぎ、
     * ほかの所（カーソル・`hasMore`）は新しいページのものにする。
     * どちらかの項目が配列でなければ、`invalid page` の失敗にして値を残す。
     */
    private fun appendPage(page: JsonValue) {
        moreInFlight = null
        val p = paging ?: return
        val old = (value.valueAt(p.items) as? JsonValue.Array)?.items
        val new = (page.valueAt(p.items) as? JsonValue.Array)?.items
        if (old == null || new == null) {
            moreError = JsonUIError(INVALID_PAGE_MESSAGE)
            pageInvalid = true
            return
        }
        // items のパスは page の中に配列としてあるので、書き込みは失敗しない（失敗したら invalid page にする）。
        val merged = if (p.direction == JsonUIDataSource.Paging.Direction.PREPEND) new + old else old + new
        value = runCatching { page.setting(JsonValue.Array(merged), p.items) }.getOrElse {
            moreError = JsonUIError(INVALID_PAGE_MESSAGE)
            pageInvalid = true
            return
        }
        pages++
        lastPageEmpty = new.isEmpty()
    }

    /** 1 ページ目（ページ送りでなければ、ただの値）を受け取った。 */
    private fun firstPage(value: JsonValue) {
        this.value = value
        error = null
        failures = 0
        val p = paging ?: return
        pages = 1
        lastPageEmpty = (value.valueAt(p.items) as? JsonValue.Array)?.items?.isEmpty() ?: true
    }

    /** `reload` アクション。取得中なら取り消して、取得し直す。 */
    public fun reload(): List<Effect> = fetch()

    /** `refreshInterval` の時が来た。取得し直すのを待っている（[refreshDelay] が `null` でない）ときだけ取得し直す。 */
    public fun refresh(): List<Effect> {
        if (refreshDelay == null) return emptyList()
        return fetch()
    }

    /** `reloadOn` のどれかが変わった。表示中で、一度でも読み始めていれば取得し直す。 */
    public fun changed(): List<Effect> {
        if (!active || status == Status.IDLE) return emptyList()
        return fetch()
    }

    /** 番号 [id] の 1 回きりの取得が成功した。今の取得でなければ（取り消した古いもの）無視する。 */
    public fun succeeded(id: Long, value: JsonValue): List<Effect> {
        if (id == moreInFlight) {
            appendPage(value)
            return emptyList()
        }
        if (inFlight != id) return emptyList()
        inFlight = null
        status = Status.SUCCESS
        firstPage(value)
        settledCount++
        return emptyList()
    }

    /**
     * 番号 [id] の購読型の取得が値を 1 つ流した（何度も来る）。今の取得でなければ（取り消した古いもの）無視する。
     * 取得はまだ続いているものとして扱う。ただし表示されていない（[stop] の後の [reload]）なら、値を受け取って
     * 購読を取り消し、次の [start] で購読し直す（画面に出ていない間は購読しない）。
     */
    public fun received(id: Long, value: JsonValue): List<Effect> {
        appendProblem = null
        if (inFlight != id) return emptyList()
        status = Status.SUCCESS
        if (mode == JsonUIDataSource.Mode.APPEND) {
            val base = if (appendingId == id) this.value else initial
            appendingId = id
            val result = JsonUIStreamAppend.append(base, value, limit)
            appendProblem = result.problem
            firstPage(result.value)
        } else {
            firstPage(value)
        }
        if (active) return emptyList()
        inFlight = null
        interrupted = true
        return listOf(Effect.Cancel(id))
    }

    /**
     * 番号 [id] の取得が値を流し終えた。今の取得でなければ無視する。
     * 値を 1 つも流さずに終わったら、`no value` の失敗にする（値は前のものを残す）。
     */
    public fun finished(id: Long): List<Effect> {
        if (inFlight != id) return emptyList()
        inFlight = null
        settledCount++
        if (status == Status.LOADING) {
            status = Status.ERROR
            error = JsonUIError("no value")
            failures++
        }
        return emptyList()
    }

    /** 番号 [id] の取得が失敗した。今の取得でなければ無視する。値は前のものを残す。 */
    public fun failed(id: Long, error: JsonUIError): List<Effect> {
        if (id == moreInFlight) {
            moreInFlight = null
            moreError = error
            return emptyList()
        }
        if (inFlight != id) return emptyList()
        inFlight = null
        status = Status.ERROR
        this.error = error
        failures++
        settledCount++
        return emptyList()
    }

    private fun fetch(): List<Effect> {
        // 1 ページ目から読み直すので、続きのページの取得はやめる。
        val effects = cancelMore()
        moreError = null
        inFlight?.let { effects += Effect.Cancel(it) }
        lastId++
        inFlight = lastId
        interrupted = false
        status = Status.LOADING
        effects += Effect.Fetch(lastId)
        return effects
    }

    public companion object {
        /** 足していった項目の数の上限（`list` の項目の上限と同じ）。ここまで来たら続きは読まない。 */
        public const val MAX_PAGED_ITEMS: Int = JsonUIComponent.List.MAX_ITEMS

        /** 続きのページの項目が配列でなかったときの `moreError.message`。 */
        internal const val INVALID_PAGE_MESSAGE: String = "invalid page"

        /** 続けて失敗したときの間隔の倍率の上限（2^3 = 8 倍）。 */
        public const val MAX_REFRESH_BACKOFF_EXPONENT: Int = 3

        /** 取得し直すまでの間隔（秒）。`interval × 2^min(続けて失敗した数, 3)`。 */
        public fun backoffDelay(interval: Double, failures: Int): Double =
            interval * (1 shl failures.coerceIn(0, MAX_REFRESH_BACKOFF_EXPONENT)).toDouble()
    }
}
