package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiPresentation

/**
 * 1 つの手。イベントを起こす（[list] を実行）、入力部品に [value] を入れる（[bind] に書いて `onChange` の [list]）、データソース [source] に
 * [value] が届く、のどれか。
 */
internal class Operation(
    val entry: ExploreNode?,
    val event: String,
    val list: SduiActionList?,
    val locals: Map<String, JsonValue>,
    val value: JsonValue? = null,
    val bind: JsonPath? = null,
    val source: String? = null,
    /** ノードでない手（ナビゲーションのバーのボタン・検索欄）の場所と `id`。 */
    val place: String? = null,
    val placeId: String? = null,
    /** 文字・数・日付の入力（とその確定）の手か。この手で変わった `state` は `neverOperable` で確かめられない値とみなす。 */
    val free: Boolean = false,
    /** `menu` の項目・`swipeActions` のボタンを押す手なら、その番号と（`swipeActions` なら）`leading`・`trailing`。 */
    val pick: Int? = null,
    val side: String? = null,
    /** swipeCards を払う手なら、その報告と `bind` の有無（[bind] に [value] を書いてから [list] を実行する）。 */
    val deck: DeckSwipe? = null,
    /** `list` の行を並べ替える手（1 行目を 2 行目の後ろへ）か。[bind] に [value] を書いてから [list] を実行する。 */
    val reorders: Boolean = false,
) {
    /** 手の場所（ノード・バーのボタン・検索欄は場所、データの応答は `data.<名前>`）。 */
    val at: String get() = entry?.location ?: place ?: "data.$source"

    companion object {
        /**
         * `list` の 1 行目を 2 行目の後ろへ動かす手（画面のユニットテストの `reorder` と同じ。もう一度起こすと並びは元に戻るので、並びの状態は 2 倍までしか
         * 増えない）。動かせなければ `null`。ほかの並びはたどらないので、書く `state` は `neverOperable` で確かめられない値とみなす。
         */
        fun reorder(entry: ExploreNode, props: Map<String, JsonValue>, locals: Map<String, JsonValue>, store: SduiStore): Operation? {
            val moved = ScreenTestReorder.of(entry.node.type, props, 0, 1, store::value) as? ScreenTestReorder.Write ?: return null
            val list = entry.node.events["onReorder"]
            return Operation(entry, "onReorder", list, locals + moved.locals, value = moved.value, bind = moved.bind, free = true, reorders = true)
        }
    }
}

/** swipeCards を払う手の、いちばん上の番号を決めるときの報告と、`bind` で番号を持つか。 */
internal class DeckSwipe(val issues: List<SduiIssue>, val bound: Boolean)

/** アプリへの返事の選び方 1 つ。[arity] 通りのうち [index] 番目を選んだ。[values] は取得の成功の値の候補（取得だけ）。 */
internal class Choice(
    val kind: Kind,
    val key: String,
    val arity: Int,
    val index: Int,
    val values: List<JsonValue> = emptyList(),
    val failures: List<JsonValue> = emptyList(),
) {
    enum class Kind { CUSTOM, FETCH, ALERT, NAVIGATE }

    /**
     * 手順の表の書き方。`navigate` は 0 番が結果なし（戻るだけ）、ほかは [values] の 1 つを開いた画面が返した。結果の候補の無い `navigate`
     * （1 通りだけ）は手順の表に出さない。
     */
    val label: String
        get() = when (kind) {
            Kind.ALERT -> if (index == arity - 1) "dismiss" else "button:$index"
            Kind.NAVIGATE -> when {
                index == 0 -> "noResult"
                values.size == 1 -> "result"
                else -> "result:${index - 1}"
            }
            // 取得は成功・失敗の候補が 2 つ以上あれば何番目かを付ける（成功の後に失敗）。
            Kind.FETCH -> when {
                index >= values.size -> if (failures.size <= 1) "failure" else "failure:${index - values.size}"
                values.size == 1 -> "success"
                else -> "success:$index"
            }
            else -> if (index == 0) "success" else "failure"
        }

    /** 画面のユニットテストの `given.fetch` の 1 つ（取得だけ）。失敗の `data` は `null` なら書かない。 */
    fun fetchAnswer(): JsonValue {
        if (index < values.size) return obj("ok" to values[index])
        val failure = failures.getOrNull(index - values.size) ?: DEFAULT_FAILURE
        val data = failure["data"] ?: JsonValue.Null
        val message = failure["message"] ?: JsonValue.Str(FAILURE)
        return if (data == JsonValue.Null) obj("fail" to message) else obj("fail" to message, "data" to data)
    }

    /** 画面のユニットテストの `given.actions` の値。 */
    fun answer(): JsonValue = when (kind) {
        Kind.NAVIGATE -> obj("handled" to (values.getOrNull(index - 1) ?: JsonValue.Null))
        Kind.ALERT -> obj("handled" to if (index == arity - 1) JsonValue.Null else JsonValue.Number(index.toDouble()))
        else -> if (index == 0) obj("handled" to JsonValue.Null) else obj("failed" to JsonValue.Str(FAILURE))
    }
}

/** 決めた選び方 [forced] を順に使い、尽きたら 0 を選んで、選んだものを [made] に残す。 */
internal class Chooser(private val forced: List<Int>) {
    val made = mutableListOf<Choice>()

    fun choose(kind: Choice.Kind, key: String, arity: Int, values: List<JsonValue> = emptyList(), failures: List<JsonValue> = emptyList()): Int {
        val index = forced.getOrNull(made.size)?.coerceIn(0, arity - 1) ?: 0
        made += Choice(kind, key, arity, index, values, failures)
        return index
    }
}

/**
 * 1 つの手とアプリへの返事の選び方。[testCodes] は画面のテストの実行器がこの手で報告する `code` の列（手の実行で出た報告と、実行器では
 * レンダラが無いので報告になる `scrollTo`・`focus`・`swipeCard`）。
 */
internal class Trace(
    val op: Operation,
    val choices: List<Choice>,
    val testCodes: List<String> = emptyList(),
    /** `onResult` が 1 つの手の上限を超えて続いたか（画面のテストの実行器では手順の失敗になるので、テストに書かない）。 */
    val overflow: Boolean = false,
) {
    fun step() = SduiScreenExploreStep(
        op.entry?.node?.id ?: op.placeId,
        op.at,
        op.event,
        choices.filter { it.arity > 1 || it.kind != Choice.Kind.NAVIGATE }.map { it.label },
        // swipeCards を払う手・行を並べ替える手の value は bind に書く値（探索の中のこと）なので、手順の表には出さない。
        if (op.deck != null || op.reorders) null else op.value,
    )
}

/**
 * `custom` は成功・失敗、`alert` はボタンのどれか・閉じる、ほかは処理した（返事 `null`）。`navigate` は [onNavigate] に渡し、`root` でなく
 * `onResult` を書いたものは、行き先の [results]（開いた画面が `back` で返す値の候補）のどれかを返した・結果なしを選ぶ（選んだ値と
 * `onResult` は [delivered] に積み、手の後に走らせる。画面のユニットテストの実行器と同じ）。どの `navigate` も選び方を 1 つ残す
 * （テストの `given.actions` の `navigate` を呼ばれた順の列で書くため）。`back` が返す値（`null` でないもの）は [onBack] に渡す。
 */
internal class ExploreHandler(
    private val chooser: Chooser,
    private val results: Map<String, List<JsonValue>> = emptyMap(),
    private val onBack: (JsonValue) -> Unit = {},
    private val onNavigate: (SduiAction.Navigate) -> Unit,
) : SduiActionHandler {
    /** 開いた画面が返した値を待つ `onResult` と、その値（手の後に順に走らせる）。 */
    val delivered = ArrayDeque<Pair<SduiActionList, JsonValue>>()

    override suspend fun handle(action: SduiAction): SduiActionResult = when (action) {
        is SduiAction.Navigate -> {
            onNavigate(action)
            val waits = action.presentation != SduiPresentation.Root && (action.onResult.steps.isNotEmpty() || action.onResult.finally.isNotEmpty())
            val values = if (waits) action.route.stringValue?.let { results[it] }.orEmpty() else emptyList()
            val i = chooser.choose(Choice.Kind.NAVIGATE, "navigate", values.size + 1, values)
            values.getOrNull(i - 1)?.let { delivered.addLast(action.onResult to it) }
            SduiActionResult.Handled()
        }
        is SduiAction.Back -> {
            action.result?.takeIf { it != JsonValue.Null }?.let(onBack)
            SduiActionResult.Handled()
        }
        is SduiAction.Custom ->
            if (chooser.choose(Choice.Kind.CUSTOM, "custom:${action.name}", 2) == 0) {
                SduiActionResult.Handled()
            } else {
                SduiActionResult.Failed(SduiError(FAILURE))
            }
        is SduiAction.Alert -> {
            val i = chooser.choose(Choice.Kind.ALERT, action.typeName, action.buttons.size + 1)
            SduiActionResult.Handled(if (i == action.buttons.size) JsonValue.Null else JsonValue.Number(i.toDouble()))
        }
        else -> SduiActionResult.Handled()
    }
}

/** `request` は当たる見本のそれぞれでの成功（見本が無ければ値 `null`）と、当たる失敗の見本のそれぞれでの失敗（無ければ決まった失敗 1 つ）。 */
internal class ExploreFetcher(private val chooser: Chooser, private val requests: List<JsonValue>) : SduiDataFetcher {
    override suspend fun fetch(request: JsonValue): JsonValue {
        val samples = ExploreInputs.requestSamples(requests, request).ifEmpty { listOf(JsonValue.Null) }
        val failures = ExploreInputs.requestErrors(requests, request).ifEmpty { listOf(DEFAULT_FAILURE) }
        val index = chooser.choose(Choice.Kind.FETCH, "request", samples.size + failures.size, samples, failures)
        samples.getOrNull(index)?.let { return it }
        val failure = failures[index - samples.size]
        throw SduiError(failure["message"]?.stringValue ?: FAILURE, failure["data"] ?: JsonValue.Null)
    }
}
