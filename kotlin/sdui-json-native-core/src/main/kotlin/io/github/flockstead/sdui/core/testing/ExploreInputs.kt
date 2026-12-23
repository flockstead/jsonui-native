package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiDate
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiStatePath

/**
 * 画面の状態をたどる検査（`SduiScreenExplorer`）が入力部品に入れる値の候補（仕様 `docs/spec/screen-explore.md` の「入力」）。
 * 状態の数が増えすぎないように、部品ごとに少数に絞る。
 */
internal object ExploreInputs {
    /** 入れる値の候補と、書く先（Store の中のパス。部品が `state` を前に付けたもの）。 */
    class Input(val bind: JsonPath, val values: List<JsonValue>)

    /** 選択肢の候補の数の上限。 */
    const val MAX_OPTIONS = 8

    /** 文字の入力の候補（空・日本語・異体字セレクタ付きの絵文字）。 */
    val TEXTS = listOf("", "テスト", "❤️")

    /** 文字の入力の候補：[TEXTS] に、画面の式が `==`・`!=` で比べた文字の定数（[compared]。クーポンの番号など）を足したもの。 */
    fun texts(compared: Collection<String>): List<String> = (TEXTS + compared).distinct()

    /** 画面の式が比べた文字の定数を、文字の入力の候補に足す数・長さの上限。 */
    const val MAX_COMPARED = 8
    const val MAX_COMPARED_LENGTH = 200

    /** [type] の部品の評価済みの [props] から、入れる値の候補を返す。入力部品でない・`bind` が読めない・入れる値が無いなら `null`。 */
    fun of(type: String, props: Map<String, JsonValue>, location: String, compared: Collection<String> = emptyList()): Input? {
        if (type !in INPUT_TYPES) return null
        val values: List<JsonValue>
        val bind: JsonPath
        when (val c = SduiComponent.resolve(type, props, location, report = null)) {
            is SduiComponent.Toggle -> {
                bind = c.bind ?: return null
                values = listOf(JsonValue.Bool(true), JsonValue.Bool(false))
            }
            is SduiComponent.Picker -> {
                bind = c.bind ?: return null
                values = c.options.take(MAX_OPTIONS).map { it.value }
            }
            is SduiComponent.Slider -> {
                // 範囲の slider（`{lower, upper}` を書く）は段 2 では入れない。
                if (c.isRange) return null
                bind = c.bind ?: return null
                values = listOf(JsonValue.Number(c.min), JsonValue.Number(c.max)).distinctBy { it.canonicalJson }
            }
            is SduiComponent.TextField -> {
                bind = c.bind ?: return null
                // maxLength を超える候補は、入力欄が受け付けないので入れない。上限ちょうどの文字も試す。
                val limit = c.maxLength
                val texts = texts(compared).filter { limit == null || it.codePointCount(0, it.length) <= limit } +
                    listOfNotNull(limit?.takeIf { it in 1..MAX_TEXT_LENGTH }?.let { "あ".repeat(it) })
                values = texts.distinct().map { JsonValue.Str(it) }
            }
            is SduiComponent.DatePicker -> {
                bind = c.bind ?: return null
                values = listOfNotNull(c.min, c.max).map { JsonValue.Str(it.toString()) }.distinctBy { it.canonicalJson }
            }
            is SduiComponent.Calendar -> {
                // 範囲の calendar（`{start, end}` を書く。押す順で値が変わる）は入れない。
                if (c.isRange) return null
                bind = c.bind ?: return null
                values = calendarDays(c).map { JsonValue.Str(it.toString()) }.distinctBy { it.canonicalJson }
            }
            else -> return null
        }
        return if (values.isEmpty()) null else Input(bind, values)
    }

    /** calendar の押せる日を探す日数の上限（min から先・max から前へ。押せない日が続いても止まる）。 */
    const val MAX_CALENDAR_SCAN = 62

    /**
     * 1 日を選ぶ calendar に入れる日：`min` から先の最初の押せる日、`max` から前の最後の押せる日、`today`（押せるなら）の順。
     * `min`・`max`・`today` の無い calendar は、端末の今日に頼らず決まる日が無いので入れない。
     */
    private fun calendarDays(c: SduiComponent.Calendar): List<SduiDate> {
        fun scan(from: SduiDate?, step: (SduiDate) -> SduiDate?): SduiDate? {
            var day = from
            repeat(MAX_CALENDAR_SCAN) {
                val d = day ?: return null
                if (c.isSelectable(d)) return d
                day = step(d)
            }
            return null
        }
        return listOfNotNull(scan(c.min, ::nextDay), scan(c.max, ::previousDay), c.today?.takeIf { c.isSelectable(it) })
    }

    private fun nextDay(d: SduiDate): SduiDate? = when {
        d.day < SduiDate.days(d.year, d.month) -> SduiDate.of(d.year, d.month, d.day + 1)
        d.month < 12 -> SduiDate.of(d.year, d.month + 1, 1)
        else -> SduiDate.of(d.year + 1, 1, 1)
    }

    private fun previousDay(d: SduiDate): SduiDate? = when {
        d.day > 1 -> SduiDate.of(d.year, d.month, d.day - 1)
        d.month > 1 -> SduiDate.of(d.year, d.month - 1, SduiDate.days(d.year, d.month - 1))
        else -> SduiDate.of(d.year - 1, 12, 31)
    }

    /** 入力部品の型（`onChange` を単独の手にしない）。 */
    val INPUT_TYPES = setOf("toggle", "picker", "slider", "textField", "datePicker", "calendar")

    /** 上限ちょうどの文字を作る長さの上限（長い上限で状態を太らせない）。 */
    private const val MAX_TEXT_LENGTH = 200

    /**
     * `request` アクションの [request] に当たる見本の値（[requests] は `{"match": {…}, "sample": 値}` の列。書いた順、同じ値は 1 つ）。
     * `match` のキーがどれも [request] にあって値が同じなら当たる（データの契約と同じ当たり方）。形の違う行は読み飛ばす。
     */
    fun requestSamples(requests: List<JsonValue>, request: JsonValue): List<JsonValue> {
        val fields = request.objectValue ?: return emptyList()
        return requests.mapNotNull { entry ->
            val match = entry["match"]?.objectValue ?: return@mapNotNull null
            val sample = entry["sample"] ?: return@mapNotNull null
            sample.takeIf { match.all { (key, value) -> fields[key]?.strictlyEquals(value) == true } }
        }.distinctBy { it.canonicalJson }
    }

    /**
     * [request] に当たる行の失敗の見本（行の `errors` の `{"message": 文字, "data"?: 値}`。`data` を省けば `null`）。書いた順、同じ値は 1 つ。
     * 当たり方は [requestSamples] と同じ。形の違う要素は読み飛ばす。
     */
    fun requestErrors(requests: List<JsonValue>, request: JsonValue): List<JsonValue> {
        val fields = request.objectValue ?: return emptyList()
        return requests.flatMap { entry ->
            val match = entry["match"]?.objectValue ?: return@flatMap emptyList()
            if (!match.all { (key, value) -> fields[key]?.strictlyEquals(value) == true }) return@flatMap emptyList()
            entry["errors"]?.arrayValue.orEmpty().mapNotNull { error ->
                val message = error["message"] as? JsonValue.Str ?: return@mapNotNull null
                JsonValue.Object(linkedMapOf("message" to message, "data" to (error["data"] ?: JsonValue.Null)))
            }
        }.distinctBy { it.canonicalJson }
    }
}

/** アクションの列が書く `state` を、走らせずに読む（`navigate` の `onResult` のように、たどらない値で書くもの）。 */
internal object ExploreResults {
    /**
     * [list] の中（入れ子の `if`・`request`・`custom` の結果・`alert` のボタン・`navigate` の `onResult`・`call` の先）の
     * `setState` が書く `state` の 1 段目のキー（`state.coupon`）。パスが `${}` で始まって 1 段目が決まらないものは数えない。
     */
    fun stateWrites(list: SduiActionList, named: Map<String, SduiActionList>): Set<String> {
        val out = LinkedHashSet<String>()
        val called = HashSet<String>()
        fun visit(actions: SduiActionList) {
            for (action in actions.steps + actions.finally) {
                when (action) {
                    is SduiAction.SetState -> firstKey(action.path)?.let { out += "state.$it" }
                    is SduiAction.If -> {
                        visit(action.then)
                        visit(action.otherwise)
                    }
                    is SduiAction.Request -> {
                        visit(action.onSuccess)
                        visit(action.onFailure)
                    }
                    is SduiAction.Custom -> {
                        visit(action.onSuccess)
                        visit(action.onFailure)
                    }
                    is SduiAction.Alert -> action.buttons.forEach { visit(it.onTap) }
                    is SduiAction.Navigate -> visit(action.onResult)
                    // 名前付きのアクションは 1 回だけ見る（呼び合っても止まる）。
                    is SduiAction.Call -> if (called.add(action.name)) named[action.name]?.let { visit(it) }
                    else -> Unit
                }
            }
        }
        visit(list)
        return out
    }

    private fun firstKey(path: SduiStatePath): String? = when (path) {
        is SduiStatePath.Fixed -> path.path.segments.firstOrNull()
        is SduiStatePath.Template -> path.template.split('.', '[').first().takeIf { it.isNotEmpty() && !it.contains("\${") }
    }
}
