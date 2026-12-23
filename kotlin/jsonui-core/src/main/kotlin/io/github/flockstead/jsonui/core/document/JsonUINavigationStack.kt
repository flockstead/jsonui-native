package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonValue

/**
 * ライブラリ標準の画面の履歴（仕様 1.5 節）。`navigate`・`back` で積む・戻る・モーダルで開く・閉じる・入れ替えるを、
 * 画面を描く配管（Compose の Navigation 3、SwiftUI の `NavigationStack` とシート）から切り離して決める。
 *
 * 履歴は画面の並び（[entries]）。[Entry.modal] の画面はモーダルの始まりで、そこから次のモーダルの始まりの前までが 1 枚のモーダル
 * （中で積んだ画面を含む）。項目の `id` は 0 から順に振り、消えた番号は使い直さない（同じ `route` を 2 回積んでも、
 * 画面の状態の入れ物を分けられる）。積める画面は [MAX_ENTRIES] まで（`onAppear` で `navigate` し続ける画面でも止まる）。
 *
 * 結果の受け渡し（`navigate` の `onResult` と `back` の `result`）も預かる。`onResult` を付けて開いた画面が `back` で値を返すと、
 * 開いた画面（戻った先）への [ResultDelivery] を [pendingResult] に置く。開いた側の画面が [takeResult] で受け取り、
 * `onResult` を実行する（開いた側の画面が描かれていない間も、値は消えない）。結果を待つ画面は、並びの中で開いた画面の
 * すぐ上にいる（並びは上からしか縮まない）ので、受け取る前に開いた画面だけが消えることは無い。
 * 結果を待つことと受け取る前の結果は [restore] で戻さない（プロセスの作り直し・保存からの読み戻しの後は、値を返しても
 * `onResult` は走らない）。
 * アクション列は保存できる形にしないので、保存するのは待っていた画面の `id`（[awaitingResults]）だけで、
 * `restore(entries, awaitingResults)` で戻すと、その画面が値を返したときに [losesResult] が `true` になる（捨てたことを報告する）。
 *
 * 値は変えられない。操作は変えた後の履歴を返し、変わらなければ `null` を返す（Swift の `mutating` の関数が `false` を返すのに当たる）。
 */
@ConsistentCopyVisibility
public data class JsonUINavigationStack private constructor(
    /** 画面の並び。最初の画面がいつもある（空にならない）。 */
    val entries: List<Entry>,
    /** 次に積む画面の番号。 */
    private val nextId: Long,
    /** 結果を待つ画面の `id` から、開いた側の `onResult`（空でないものだけ）。 */
    private val requests: Map<Long, JsonUIActionList> = emptyMap(),
    /**
     * 開いた側がまだ受け取っていない結果（いつも 1 つまで。新しい結果が前の結果を置き換える）。
     * 受け取る画面が履歴から消えたら捨てる。
     */
    val pendingResult: ResultDelivery? = null,
    /** 結果を待っていたが、保存からの読み戻しで `onResult` を失った画面の `id`。 */
    private val lostResults: Set<Long> = emptySet(),
) {
    /** 最初の画面だけの履歴。最初の画面の `id` は 0。 */
    public constructor(root: String, params: JsonValue = JsonValue.Null) : this(listOf(Entry(0, root, params, JsonUIPresentation.Root)), 1)

    /** 履歴の 1 項目。 */
    public data class Entry(
        /** 履歴の中で一意の番号。 */
        val id: Long,
        /** `navigate` の `route`。 */
        val route: String,
        /** `navigate` の `params`（無ければ `null`）。 */
        val params: JsonValue = JsonValue.Null,
        /** 開き方。履歴の最初の画面だけが [JsonUIPresentation.Root]。 */
        val presentation: JsonUIPresentation,
    ) {
        /** モーダルの始まりか（下から出るシートの始まりも含む）。 */
        val modal: Boolean get() = presentation is JsonUIPresentation.Modal || presentation is JsonUIPresentation.Sheet

        /** 下から出るシートの始まりなら、その出し方。ほかは `null`。 */
        val sheet: JsonUISheet? get() = (presentation as? JsonUIPresentation.Sheet)?.sheet

        /** 開いたときの移り方（`navigate` の `transition`）。戻るときはこの逆に動く。 */
        val transition: JsonUINavigationTransition get() = presentation.transition
    }

    /** 開いた画面が返した値を、開いた側の画面で受け取るもの。 */
    public data class ResultDelivery(
        /** 受け取る画面（`onResult` を付けて開いた画面）の `id`。 */
        val entryId: Long,
        /** 開いた側の `navigate` の `onResult`。 */
        val onResult: JsonUIActionList,
        /** `back` の `result` を評価した値。 */
        val result: JsonValue,
    )

    /** 画面の左上に出すボタン（仕様 1.4 節の `back: auto`）。 */
    public enum class Leading(public val rawValue: String) {
        /** 出さない（履歴の最初の画面）。 */
        NONE("none"),

        /** 戻る（モーダルの中を含め、積んだ画面の 2 枚目以降）。 */
        BACK("back"),

        /** 閉じる（モーダルの最初の画面）。 */
        CLOSE("close"),
    }

    /**
     * `navigate` を当てる。上限で積めないときは `null`。開いた画面が `back` で値を返したら、今の画面（いちばん上）で [onResult] を
     * 実行するよう預かる。[onResult] が空・[JsonUIPresentation.Root]（履歴を入れ替える）・開けなかったとき・[from]（`navigate` を
     * 送った画面の `id`）がいちばん上でないとき（送った画面の上に別の画面がもう開いている。結果を送った画面でない画面で走らせない）は
     * 預からない。
     */
    public fun navigate(
        route: String,
        params: JsonValue = JsonValue.Null,
        presentation: JsonUIPresentation = JsonUIPresentation.Push(),
        onResult: JsonUIActionList = JsonUIActionList.EMPTY,
        from: Long? = null,
    ): JsonUINavigationStack? {
        if (presentation == JsonUIPresentation.Root) return reset(route, params)
        val fromTop = from == null || from == entries.last().id
        val opened = append(route, params, presentation) ?: return null
        if (onResult.isEmpty || !fromTop) return opened
        return opened.copy(requests = opened.requests + (opened.entries.last().id to onResult))
    }

    /** 今の画面の上に積む（モーダルの中ならそのモーダルの中に）。上限なら `null`。 */
    public fun push(route: String, params: JsonValue = JsonValue.Null): JsonUINavigationStack? = append(route, params, JsonUIPresentation.Push())

    /** モーダルで開く。上限なら `null`。 */
    public fun present(route: String, params: JsonValue = JsonValue.Null): JsonUINavigationStack? = append(route, params, JsonUIPresentation.Modal())

    /** 下から出るシートで開く（モーダルの 1 つとして数え、閉じ方・左上のボタンはモーダルと同じ）。上限なら `null`。 */
    public fun present(route: String, params: JsonValue = JsonValue.Null, sheet: JsonUISheet): JsonUINavigationStack? =
        append(route, params, JsonUIPresentation.Sheet(sheet))

    /** 開いているモーダルをすべて閉じ、履歴を [route] の画面だけにする（いつも変わる）。 */
    public fun reset(route: String, params: JsonValue = JsonValue.Null): JsonUINavigationStack =
        JsonUINavigationStack(listOf(Entry(nextId, route, params, JsonUIPresentation.Root)), advanced())

    /**
     * 1 つ前の画面に戻る（モーダルの最初の画面ならそのモーダルを閉じる）。最初の画面だけなら `null`
     * （アプリが画面を閉じる・アプリを抜けるなどを決める）。[result] があれば（[JsonValue.Null] を含む）、閉じた画面を
     * `onResult` 付きで開いた画面に返す（[pendingResult] に置く）。`onResult` を付けずに開いた画面からの値は捨てる。
     */
    public fun back(result: JsonValue? = null): JsonUINavigationStack? = close(entries.last().id, result)

    /**
     * [id] の画面とその上を閉じる（その画面から送った `back`・←・×）。[result] があれば（[JsonValue.Null] を含む）、[id] の画面を
     * `onResult` 付きで開いた画面（すぐ下の画面）に返す（上に積んだ画面が待っていた結果は捨てる）。
     * [id] が無い・最初の画面なら `null`（何度呼んでも下の画面は閉じない）。
     */
    public fun close(id: Long, result: JsonValue? = null): JsonUINavigationStack? {
        val index = entries.indexOfFirst { it.id == id }
        if (index <= 0) return null
        val onResult = requests[id]
        val delivery = if (result != null && onResult != null) ResultDelivery(entries[index - 1].id, onResult, result) else pendingResult
        return copy(pendingResult = delivery).pruned(entries.subList(0, index).toList())
    }

    /** 開いた側が値を待っている画面の `id`（保存からの読み戻しで `onResult` を失ったものを含む）。保存するときに使う。 */
    public val awaitingResults: Set<Long> get() = requests.keys + lostResults

    /**
     * [id] の画面を開いた側が値を待っていたが、保存からの読み戻しで `onResult` を失ったか。
     * その画面が値を返すとき、ホストが捨てたことを報告するのに使う。
     */
    public fun losesResult(id: Long): Boolean = id in lostResults

    /** [id] の画面への受け取っていない結果と、それを消した履歴。無ければ `null`。 */
    public fun takeResult(id: Long): Pair<ResultDelivery, JsonUINavigationStack>? {
        val delivery = pendingResult?.takeIf { it.entryId == id } ?: return null
        return delivery to copy(pendingResult = null)
    }

    /** いちばん上のモーダルを、中で積んだ画面ごと閉じる。モーダルが無ければ `null`。 */
    public fun dismiss(): JsonUINavigationStack? {
        val start = entries.indexOfLast { it.modal }
        return if (start < 0) null else pruned(entries.subList(0, start).toList())
    }

    /** [id] の画面まで戻る（その画面より上を消す）。[id] が無い・いちばん上なら `null`。 */
    public fun popTo(id: Long): JsonUINavigationStack? {
        val index = entries.indexOfFirst { it.id == id }
        return if (index < 0 || index == entries.lastIndex) null else pruned(entries.subList(0, index + 1).toList())
    }

    /** 並びを [next] にし、履歴から消えた画面の、結果を待つことと受け取っていない結果を捨てたもの。 */
    private fun pruned(next: List<Entry>): JsonUINavigationStack {
        val ids = next.mapTo(HashSet()) { it.id }
        return copy(
            entries = next,
            requests = requests.filterKeys { it in ids },
            lostResults = lostResults.filterTo(HashSet()) { it in ids },
            pendingResult = pendingResult?.takeIf { it.entryId in ids },
        )
    }

    /** [index] 番目の画面の左上のボタン。範囲の外は [Leading.NONE]。 */
    public fun leading(index: Int): Leading = when {
        index !in entries.indices -> Leading.NONE
        entries[index].modal -> Leading.CLOSE
        index == 0 -> Leading.NONE
        else -> Leading.BACK
    }

    /**
     * シートごとの画面の並び。最初の並びは最初の画面から、2 つめ以降はシートの始まりから（シートでないモーダルは、
     * その前の並びに入る）。Android の標準の遷移が、シートの中から開いた画面をそのシートの中に出すのに使う。
     */
    val sheetLayers: List<List<Entry>>
        get() {
            val result = mutableListOf<MutableList<Entry>>()
            for (entry in entries) {
                if (entry.sheet != null || result.isEmpty()) result += mutableListOf(entry) else result.last() += entry
            }
            return result
        }

    /** モーダルごとの画面の並び。最初の並びは最初の画面から、2 つめ以降はモーダルの始まりから。 */
    val layers: List<List<Entry>>
        get() {
            val result = mutableListOf<MutableList<Entry>>()
            for (entry in entries) {
                if (entry.modal || result.isEmpty()) result += mutableListOf(entry) else result.last() += entry
            }
            return result
        }

    /** [presentation]（[JsonUIPresentation.Root] でないもの）の画面をいちばん上に足す。上限なら `null`。 */
    private fun append(route: String, params: JsonValue, presentation: JsonUIPresentation): JsonUINavigationStack? = if (entries.size >= MAX_ENTRIES) {
        null
    } else {
        copy(entries = entries + Entry(nextId, route, params, presentation), nextId = advanced())
    }

    /**
     * この履歴から [to] に移るときに動かす画面（仕様 1.3 節の `transition`）。いちばん上に新しい画面が開いたなら、その画面。
     * 画面が閉じたなら、閉じた画面のうちいちばん下のもの（モーダルを中で積んだ画面ごと閉じたら、モーダルの始まり。開いたときの逆に
     * 動かす）。いちばん上が残ったまま、下の画面だけが入れ替わった・変わらないなら `null`。
     */
    public fun movingEntry(to: JsonUINavigationStack): Entry? {
        val before = entries.mapTo(HashSet()) { it.id }
        val top = to.entries.last()
        if (top.id !in before) return top
        val after = to.entries.mapTo(HashSet()) { it.id }
        return entries.firstOrNull { it.id !in after }
    }

    /**
     * この履歴から [to] に移るときの動き。[movingEntry] の移り方で、動かす画面が無ければ標準（`root` で入れ替えた画面も
     * 移り方を持たないので標準）。
     */
    public fun transition(to: JsonUINavigationStack): JsonUINavigationTransition =
        movingEntry(to)?.transition ?: JsonUINavigationTransition.STANDARD

    /** 番号を進めたもの。`Long.MAX_VALUE` の後は進めない（そこまで積むことは無い）。 */
    private fun advanced(): Long = if (nextId < Long.MAX_VALUE) nextId + 1 else nextId

    public companion object {
        /** 積める画面の数の上限（最初の画面を含む）。 */
        public const val MAX_ENTRIES: Int = 100

        /**
         * 保存した [entries] と、保存したときに結果を待っていた画面（[awaitingResults]）から作り直す（プロセスの作り直しの後など）。
         * 空・`id` が重なる・上限を超える・最初の画面だけが [JsonUIPresentation.Root] になっていないときは `null`。
         * 結果を待っていた画面が値を返しても `onResult` は走らず、[losesResult] が `true` になる。並びに無い `id` と最初の画面は無視する。
         */
        public fun restore(entries: List<Entry>, awaitingResults: Set<Long> = emptySet()): JsonUINavigationStack? {
            val last = entries.maxOfOrNull { it.id } ?: return null
            val rootIsFirst = entries.withIndex().all { (i, e) -> (e.presentation == JsonUIPresentation.Root) == (i == 0) }
            if (!rootIsFirst || entries.size > MAX_ENTRIES || entries.map { it.id }.toSet().size != entries.size || last == Long.MAX_VALUE) return null
            val ids = entries.drop(1).mapTo(HashSet()) { it.id }
            return JsonUINavigationStack(entries.toList(), last + 1, lostResults = awaitingResults.filterTo(HashSet()) { it in ids })
        }
    }
}
