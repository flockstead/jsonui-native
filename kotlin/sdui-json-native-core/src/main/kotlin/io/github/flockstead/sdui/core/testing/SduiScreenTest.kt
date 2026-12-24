package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonKeys
import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonPathException
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.SduiStoreException
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiActionRunner
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.component.SduiAsyncPhase
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiSwipeDeck
import io.github.flockstead.sdui.core.component.parseStatePath
import io.github.flockstead.sdui.core.data.SduiDataSourceState
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiAlertStyle
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiNavigation
import io.github.flockstead.sdui.core.document.SduiNavigationTransition
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.document.SduiPresentation
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.expression.SduiFunctions
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.expression.SduiStrings
import io.github.flockstead.sdui.core.expression.SduiTemplate
import io.github.flockstead.sdui.core.valueAt

/**
 * 画面ドキュメントを描かずに、コアの Store・アクションの実行・式の評価だけで「操作 → 状態・アクション・表示」を確かめる
 * （仕様 `docs/spec/screen-tests.md`）。Swift の `SduiScreenTest` と同じ書式・同じ判定。
 *
 * アプリのハンドラ・取得は、テストの `given` に書いた返事を返す偽物に置き換える（ネットワークに出ない）。
 */
public object SduiScreenTest {
    /**
     * テスト（`{name?, given?, steps}`）を 1 つ実行します。
     *
     * @param functions アプリが登録した式の関数。
     * @param strings `t(key, 値…)` が引く文言の表。
     */
    public suspend fun run(
        document: SduiDocument,
        test: JsonValue,
        functions: SduiFunctions = SduiFunctions(),
        strings: SduiStrings = SduiStrings(),
    ): SduiScreenTestResult {
        val fields = test.objectValue
            ?: return SduiScreenTestResult(null, listOf(SduiScreenTestFailure(-1, SduiScreenTestFailure.Check.STEP, "", "テストはオブジェクトで書く")))
        val name = fields["name"]?.stringValue
        val failures = mutableListOf<SduiScreenTestFailure>()
        val givenError = { message: String -> failures += SduiScreenTestFailure(-1, SduiScreenTestFailure.Check.STEP, "", message) }
        val given = readGiven(fields["given"], givenError)
        val steps = fields["steps"]?.arrayValue
        if (steps == null) givenError("steps が無い（配列で書く）")
        for (key in fields.keys.sorted()) if (key !in TEST_KEYS) givenError("知らないキー $key")
        if (failures.isNotEmpty() || given == null || steps == null) return SduiScreenTestResult(name, failures)

        val store = SduiStore(state = mergeState(document.state, given.state), env = given.env)
        // 画面の data は読み込む前の値（status: idle）から始め、given.data で上書きする（描いたときに出る値と同じ）。
        for ((source, declared) in document.data) store.setData(SduiDataSourceState(declared).published, source)
        for ((source, value) in given.data) store.setData(value, source)
        val issues = mutableListOf<SduiIssue>()
        val calls = mutableListOf<JsonValue>()
        val requests = mutableListOf<JsonValue>()
        val recording = RecordingHandler(calls, given.actions)
        val runner = SduiActionRunner(
            store = store,
            actions = document.actions,
            handler = recording,
            fetcher = QueueFetcher(given.fetch, requests),
            functions = functions,
            report = { issues += it },
            strings = strings,
            // reload・loadMore は取得をせず、アプリに渡ったアクションと同じく actions に記録する。
            reload = { source -> recording.dataAction("reload", source) },
            loadMore = { source -> recording.dataAction("loadMore", source) },
        )
        val context = Context(store, runner, NodeIndex(document.body, document.navigation), functions, strings, issues)
        val seen = Seen()
        for ((index, step) in steps.withIndex()) {
            val fail = { check: SduiScreenTestFailure.Check, target: String, message: String -> failures += SduiScreenTestFailure(index, check, target, message) }
            val stepFields = step.objectValue
            val kinds = stepFields?.keys?.filter { it in STEP_KINDS }.orEmpty()
            if (stepFields == null || stepFields.size != 1 || kinds.size != 1) {
                fail(SduiScreenTestFailure.Check.STEP, "", "手順は ${STEP_KINDS.joinToString("・")} のどれか 1 つのキーのオブジェクトで書く")
                continue
            }
            val value = stepFields.getValue(kinds[0])
            when (kinds[0]) {
                "tap" -> value.stringValue?.let { context.fire(it, "onTap", fail) } ?: fail(SduiScreenTestFailure.Check.STEP, "", "tap はノードの id（文字列）で書く")
                "event" -> {
                    val event = value.objectValue
                    val id = event?.get("id")?.stringValue
                    val eventName = event?.get("name")?.stringValue
                    if (id == null || eventName == null) fail(SduiScreenTestFailure.Check.STEP, "", "event は {id, name} で書く") else context.fire(id, eventName, fail)
                }
                "input" -> {
                    val input = value.objectValue
                    val id = input?.get("id")?.stringValue
                    if (id == null || input["value"] == null) fail(SduiScreenTestFailure.Check.STEP, "", "input は {id, value} で書く") else context.input(id, input.getValue("value"), fail)
                }
                "swipe" -> {
                    val swipe = value.objectValue
                    val id = swipe?.get("id")?.stringValue
                    val direction = when (swipe?.get("direction")?.stringValue) {
                        "left" -> "onSwipeLeft"
                        "right" -> "onSwipeRight"
                        else -> null
                    }
                    if (id == null || direction == null) fail(SduiScreenTestFailure.Check.STEP, "", "swipe は {id, direction: left か right} で書く") else context.swipe(id, direction, fail)
                }
                "menu" -> {
                    val menu = value.objectValue
                    val id = menu?.get("id")?.stringValue
                    val item = menu?.get("item")?.let(::itemIndex)
                    if (id == null || item == null) fail(SduiScreenTestFailure.Check.STEP, "", "menu は {id, item: 0 からの番号} で書く") else context.menu(id, item, fail)
                }
                "swipeAction" -> {
                    val swipe = value.objectValue
                    val id = swipe?.get("id")?.stringValue
                    val side = swipe?.get("side")?.stringValue?.takeIf { it == "leading" || it == "trailing" }
                    val item = swipe?.get("item")?.let(::itemIndex)
                    if (id == null || side == null || item == null) {
                        fail(SduiScreenTestFailure.Check.STEP, "", "swipeAction は {id, side: leading か trailing, item: 0 からの番号} で書く")
                    } else {
                        context.swipeAction(id, side, item, fail)
                    }
                }
                "reorder" -> {
                    val reorder = value.objectValue
                    val id = reorder?.get("id")?.stringValue
                    val from = reorder?.get("from")?.let(::itemIndex)
                    val to = reorder?.get("to")?.let(::itemIndex)
                    if (id == null || from == null || to == null) {
                        fail(SduiScreenTestFailure.Check.STEP, "", "reorder は {id, from: 0 からの番号, to: 0 からの番号} で書く")
                    } else {
                        context.reorder(id, from, to, fail)
                    }
                }
                "data" -> value.objectValue?.forEach { (source, data) -> store.setData(data, source) }
                    ?: fail(SduiScreenTestFailure.Check.STEP, "", "data はデータソースの名前 → 値 のオブジェクトで書く")
                "env" -> if (value is JsonValue.Object) store.updateEnv(value) else fail(SduiScreenTestFailure.Check.STEP, "", "env はオブジェクトで書く")
                "expect" -> {
                    val expect = value.objectValue
                    if (expect == null) {
                        fail(SduiScreenTestFailure.Check.STEP, "", "expect はオブジェクトで書く")
                        continue
                    }
                    context.expect(expect, calls, requests, seen, fail)
                }
            }
            // 開いた画面が返した結果（given.actions の navigate の handled）で、手順の後に onResult を走らせる。
            var delivered = 0
            while (recording.results.isNotEmpty()) {
                val (onResult, result) = recording.results.removeFirst()
                if (++delivered > MAX_RESULTS_PER_STEP) {
                    recording.results.clear()
                    fail(SduiScreenTestFailure.Check.STEP, "", "onResult の中の navigate が続き、1 つの手順で $MAX_RESULTS_PER_STEP 回を超えた")
                    break
                }
                runner.run(onResult, RESULT_LOCATION, mapOf("result" to result))
            }
        }
        return SduiScreenTestResult(name, failures)
    }

    /** 手順の `item`（0 以上の整数。32 ビットに収まるもの）。ほかは `null`。 */
    private fun itemIndex(value: JsonValue): Int? {
        val n = (value as? JsonValue.Number)?.value ?: return null
        return if (n >= 0 && n <= Int.MAX_VALUE && n == kotlin.math.floor(n)) n.toInt() else null
    }

    /** `given` の中身。読めなければ [error] に書いて `null`。 */
    private class Given(
        val state: Map<String, JsonValue>,
        val data: Map<String, JsonValue>,
        val env: JsonValue,
        val actions: Map<String, JsonValue>,
        val fetch: List<JsonValue>,
    )

    private fun readGiven(value: JsonValue?, error: (String) -> Unit): Given? {
        if (value == null) return Given(emptyMap(), emptyMap(), JsonValue.Object(emptyMap()), emptyMap(), emptyList())
        val fields = value.objectValue ?: return null.also { error("given はオブジェクトで書く") }
        var ok = true
        for (key in fields.keys.sorted()) {
            if (key !in GIVEN_KEYS) {
                error("given に知らないキー $key")
                ok = false
            }
        }
        fun obj(key: String): Map<String, JsonValue> {
            val v = fields[key] ?: return emptyMap()
            return v.objectValue ?: emptyMap<String, JsonValue>().also {
                error("given.$key はオブジェクトで書く")
                ok = false
            }
        }
        val state = obj("state")
        val data = obj("data")
        val env = obj("env")
        val actions = obj("actions")
        val fetch = fields["fetch"]?.let { v ->
            v.arrayValue ?: emptyList<JsonValue>().also {
                error("given.fetch は配列で書く")
                ok = false
            }
        }.orEmpty()
        return if (ok) Given(state, data, JsonValue.Object(env), actions, fetch) else null
    }

    /** 画面の `state` に `given.state` を重ねる。オブジェクトどうしは入れ子まで重ね、ほか（`null` を含む）は置き換える。 */
    private fun mergeState(base: JsonValue, over: Map<String, JsonValue>): JsonValue {
        val out = LinkedHashMap(base.objectValue.orEmpty())
        for ((key, value) in over) put(out, key, value)
        return JsonValue.Object(out)
    }

    private fun merge(base: JsonValue?, over: JsonValue): JsonValue {
        if (base !is JsonValue.Object || over !is JsonValue.Object) return over
        val out = LinkedHashMap(base.fields)
        for ((key, value) in over.fields) put(out, key, value)
        return JsonValue.Object(out)
    }

    /** Store の書き込みと同じく、正規等価なキーが既にあればその綴りのキーに重ねる（Swift の `Dictionary` と同じ結果）。 */
    private fun put(out: LinkedHashMap<String, JsonValue>, key: String, value: JsonValue) {
        val existing = JsonKeys.existing(out, key) ?: key
        out[existing] = merge(out[existing], value)
    }

    private val TEST_KEYS = setOf("name", "given", "steps")

    /** 1 つの手順の後に走らせる onResult の数の上限（onResult の中の navigate が結果を返し続けても止まる）。 */
    private const val MAX_RESULTS_PER_STEP = 16

    /** onResult の報告の場所（描画の SduiView と同じ）。 */
    private const val RESULT_LOCATION = "onResult"
    private val GIVEN_KEYS = setOf("state", "data", "env", "actions", "fetch")
    private val STEP_KINDS = listOf("tap", "event", "input", "swipe", "menu", "swipeAction", "reorder", "data", "env", "expect")
}

/** 1 つのテストの実行中に使うもの。 */
private class Context(
    val store: SduiStore,
    val runner: SduiActionRunner,
    val nodes: NodeIndex,
    val functions: SduiFunctions,
    val strings: SduiStrings,
    val issues: MutableList<SduiIssue>,
) {
    fun scope(): SduiScope = store.scope(functions = functions, strings = strings)

    /** 押せる・イベントを起こせるノードを引く。無い・2 つある・出ていない・押せないなら [fail] に書いて `null`。バーはいつも押せる。 */
    private fun operable(id: String, event: String, fail: ScreenTestFail): Pair<Target, Map<String, JsonValue>>? {
        val target = lookup(id, SduiScreenTestFailure.Check.STEP, fail) ?: return null
        if (target is Target.Bar) {
            if (target.shown) return target to emptyMap()
            fail(SduiScreenTestFailure.Check.STEP, id, "$id はバーにあり、バーを出さない画面（bar: hidden）")
            return null
        }
        val node = target as? Target.Node ?: return null
        val found = node.found
        val scope = scope()
        val locals = node.locals(scope)
        if (locals == null) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id が出ていない（visible が偽か、番号の項目が無い）")
            return null
        }
        val props = found.node.propsBinding.evaluate(scope.adding(locals), null).objectValue.orEmpty()
        // 行を払うボタンは行の disabled を見ない（描画と同じ）。
        if (props["disabled"] == JsonValue.Bool(true) && event != "swipeAction") {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id は disabled")
            return null
        }
        if (found.node.menu.isNotEmpty() && (event == "onTap" || event == "onLongPress")) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id は menu を持つので押すとメニューが開く（$event は走らない）")
            return null
        }
        return target to locals
    }

    /** [id] の指す先を引く。無い・2 つある・項目の番号が合わないなら [check] の失敗。 */
    fun lookup(id: String, check: SduiScreenTestFailure.Check, fail: ScreenTestFail): Target? = when (val hit = nodes.find(id)) {
        is NodeIndex.Hit.Failed -> null.also { fail(check, id, hit.message) }
        is NodeIndex.Hit.Found -> hit.target
    }

    /** 描画でも [event] が走るノードか（枠を押せない部品の `onTap` などは走らない）。 */
    private fun Target.Node.canRun(event: String, locals: Map<String, JsonValue>): Boolean {
        val props = found.node.propsBinding.evaluate(scope().adding(locals), null).objectValue.orEmpty()
        return !ScreenTestEvents.isSilent(event, found.node.type, props)
    }

    suspend fun fire(id: String, event: String, fail: ScreenTestFail) {
        val (target, locals) = operable(id, event, fail) ?: return
        val (list, location) = when (target) {
            is Target.Node -> target.found.node.events[event] to target.found.location
            is Target.Bar -> target.events[event] to target.location
        }
        if (list == null) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id に $event が無い")
            return
        }
        if (target is Target.Node && !target.canRun(event, locals)) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id（${target.found.node.type}）の $event は、描画では走らない")
            return
        }
        runner.run(list, "$location.$event", locals)
    }

    /** 入力部品に値を入れたのと同じ: 評価した `bind` の先に書き、`onChange` を走らせる。部品に入らない値は手順の失敗、今と同じ値は何もしない（[ScreenTestInput]）。 */
    suspend fun input(id: String, value: JsonValue, fail: ScreenTestFail) {
        val (target, locals) = operable(id, "onChange", fail) ?: return
        var entered: ScreenTestInput = ScreenTestInput.Write
        val (bind, location, onChange) = when (target) {
            is Target.Node -> {
                val props = target.found.node.propsBinding.evaluate(scope().adding(locals), null).objectValue.orEmpty()
                val path = props["bind"]?.stringValue?.let(::parseStatePath)?.let { JsonPath(listOf(SduiStore.STATE_SCOPE) + it.segments) }
                if (path != null) entered = ScreenTestInput.of(target.found.node.type, props, target.found.location, value, store.value(path))
                Triple(path, target.found.location, target.found.node.events["onChange"])
            }
            // 検索欄の bind は読んだときに `state.` から始まる Store のパスになっている。
            is Target.Bar -> {
                if (target.bind != null) entered = ScreenTestInput.search(value, store.value(target.bind))
                Triple(target.bind, target.location, target.events["onChange"])
            }
        }
        if (bind == null) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id に読める bind が無い")
            return
        }
        // 描画の部品に入らない値（選べない日 #1479、選択肢に無い値・刻みの外の数・上限より長い文字 #1845）は手順の失敗。
        when (val result = entered) {
            is ScreenTestInput.Refused -> return fail(SduiScreenTestFailure.Check.STEP, id, "$id に入れられない（${result.reason}）")
            ScreenTestInput.Unchanged -> return
            ScreenTestInput.Write -> Unit
        }
        val bindAt = if (target is Target.Node) "$location.props.bind" else "$location.bind"
        try {
            store.set(value, bind)
        } catch (e: JsonPathException) {
            issues += SduiIssue(SduiIssue.Code.INVALID_PROP, bindAt, "cannot write the input: ${e.message}")
            return
        } catch (e: SduiStoreException) {
            // 描画の入力欄と同じく、書けないパス（途中が配列・文字列など）には書かずに報告して続ける。
            issues += SduiIssue(SduiIssue.Code.INVALID_PROP, bindAt, "cannot write the input: ${e.message}")
            return
        }
        onChange?.let { runner.run(it, "$location.onChange", locals) }
    }

    /** `bind` の無い `swipeCards` の、いちばん上のカードの番号（レンダラの中で持つ番号の代わり）。ノードの場所と項目の番号ごと。 */
    private val decks = HashMap<String, Int>()

    /**
     * `swipeCards` のいちばん上のカードを払い切ったのと同じ（仕様 14.4 節）: 番号を `bind`（無ければ実行器の中の番号）から決め、
     * 次の番号を書いてから、払ったカードの `item`・`index` で [event]（`onSwipeLeft`・`onSwipeRight`）を実行する。
     * 残りのカードが無ければ手順の失敗。読めない `bind` は報告して実行器の中の番号を使い、書けなければ `invalidProp` を報告して払わなかったことにする。
     */
    suspend fun swipe(id: String, event: String, fail: ScreenTestFail) {
        val (target, locals) = operable(id, event, fail) ?: return
        val node = target as? Target.Node
        if (node == null || node.found.node.type != "swipeCards") {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id は swipeCards でない")
            return
        }
        val location = node.found.location
        val props = node.found.node.propsBinding.evaluate(scope().adding(locals), null).objectValue.orEmpty()
        val items = props["items"]?.arrayValue.orEmpty()
        val bindValue = props["bind"]?.takeIf { it != JsonValue.Null }
        val bindAt = "$location.props.bind"
        val bind = bindValue?.stringValue?.let(::parseStatePath)?.let { JsonPath(listOf(SduiStore.STATE_SCOPE) + it.segments) }
        // 読めない bind は報告して、無いときと同じく実行器の中の番号で払う（レンダラと同じ）。
        if (bindValue != null && bind == null) issues += SduiIssue(SduiIssue.Code.INVALID_PROP, bindAt, "cannot read the swipeCards bind")
        val deckKey = "$location${node.indices.joinToString("") { "[$it]" }}"
        val top = if (bind != null) {
            SduiSwipeDeck.top(store.value(bind), items.size, bindAt) { issues += it }
        } else {
            (decks[deckKey] ?: 0).coerceIn(0, items.size)
        }
        if (top >= items.size) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id に残りのカードが無い")
            return
        }
        val next = JsonValue.Number((top + 1).toDouble())
        if (bind != null) {
            try {
                store.set(next, bind)
            } catch (e: JsonPathException) {
                issues += SduiIssue(SduiIssue.Code.INVALID_PROP, bindAt, "cannot write the swipeCards index: ${e.message}")
                return
            } catch (e: SduiStoreException) {
                issues += SduiIssue(SduiIssue.Code.INVALID_PROP, bindAt, "cannot write the swipeCards index: ${e.message}")
                return
            }
        } else {
            decks[deckKey] = top + 1
        }
        val list = node.found.node.events[event] ?: return
        runner.run(list, "$location.$event", locals + mapOf("item" to items[top], "index" to JsonValue.Number(top.toDouble())))
    }

    /** `button`・`icon` の `menu`（仕様 13 節）を開いて [item] 番目（読めない項目を飛ばして詰めた番号）の項目を選んだのと同じ。 */
    suspend fun menu(id: String, item: Int, fail: ScreenTestFail) {
        val (target, locals) = operable(id, "menu", fail) ?: return
        val node = target as? Target.Node
        val items = node?.found?.node?.menu.orEmpty()
        if (node == null || items.isEmpty()) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id に menu が無い")
            return
        }
        val chosen = items.getOrNull(item) ?: run {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id の menu は ${items.size} 項目で、$item 番目が無い")
            return
        }
        runner.run(chosen.onTap, "${node.found.location}.menu.$item.onTap", locals)
    }

    /**
     * 一覧の行を払って出したボタン（`swipeActions`、仕様 14.1 節）の [side] 側の [item] 番目を押したのと同じ。
     * 効くのは縦の `list` の `template` のルート（行）だけで、ほかの所のノードは手順の失敗。
     */
    suspend fun swipeAction(id: String, side: String, item: Int, fail: ScreenTestFail) {
        val (target, locals) = operable(id, "swipeAction", fail) ?: return
        val node = target as? Target.Node
        val found = node?.found
        val actions = found?.node?.swipeActions
        val owner = found?.path?.getOrNull(found.path.size - 2)
        // list の axis は list 自身のスコープ（行の item ではなく、list の外の item・部品の args）で評価する（描画と同じ）。
        val ownerLocals = found?.let { it.locals(scope(), node.indices, ignoreVisible = true, upTo = it.path.size - 1) }.orEmpty()
        val horizontal = owner?.propsBinding?.evaluate(scope().adding(ownerLocals), null)?.get("axis")?.stringValue == "horizontal"
        if (found == null || actions == null || found.viaTemplate.last() != true || owner?.type != "list" || horizontal) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id は縦の list の行（template のルート）で swipeActions を持つノードでない")
            return
        }
        val buttons = if (side == "leading") actions.leading else actions.trailing
        val chosen = buttons.getOrNull(item) ?: run {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id の swipeActions.$side は ${buttons.size} 個で、$item 番目が無い")
            return
        }
        // 部品を使う行の swipeActions は使う側に書くので、行の item・index のスコープで実行する（部品の args は入れない）。
        val rowLocals = found.locals(scope(), node.indices, ownArgs = false) ?: locals
        runner.run(chosen.onTap, "${found.location}.swipeActions.$side.$item.onTap", rowLocals)
    }

    /** 縦の `list` の [from] 番の行を長押しして [to] 番の場所で離したのと同じ（仕様 14.1 節の `reorder`、[ScreenTestReorder]）。 */
    suspend fun reorder(id: String, from: Int, to: Int, fail: ScreenTestFail) {
        val (target, locals) = operable(id, "onReorder", fail) ?: return
        val node = (target as? Target.Node)?.found ?: return fail(SduiScreenTestFailure.Check.STEP, id, "$id は list でない")
        val props = node.node.propsBinding.evaluate(scope().adding(locals), null).objectValue.orEmpty()
        val moved = when (val result = ScreenTestReorder.of(node.node.type, props, from, to, store::value)) {
            is ScreenTestReorder.Refused -> return fail(SduiScreenTestFailure.Check.STEP, id, "$id の行を動かせない（${result.reason}）")
            ScreenTestReorder.Unchanged -> return
            is ScreenTestReorder.Write -> result
        }
        val bindAt = "${node.location}.props.reorder.bind"
        try {
            store.set(moved.value, moved.bind)
        } catch (e: JsonPathException) {
            issues += SduiIssue(SduiIssue.Code.INVALID_PROP, bindAt, "cannot write the reordered items: ${e.message}")
            return
        } catch (e: SduiStoreException) {
            issues += SduiIssue(SduiIssue.Code.INVALID_PROP, bindAt, "cannot write the reordered items: ${e.message}")
            return
        }
        node.node.events["onReorder"]?.let { runner.run(it, "${node.location}.onReorder", locals + moved.locals) }
    }

    /**
     * `expect` を state → visible → hidden → enabled → disabled → text → props → actions → requests → issues の順に確かめる。
     * 比べ終えたアクション・取得の数を [seen] に書く。
     */
    fun expect(
        expect: Map<String, JsonValue>,
        calls: List<JsonValue>,
        requests: List<JsonValue>,
        seen: Seen,
        fail: ScreenTestFail,
    ) {
        for (key in expect.keys.sorted()) if (key !in EXPECT_KEYS) fail(SduiScreenTestFailure.Check.STEP, "", "expect に知らないキー $key")
        val scope = scope()
        expect["state"]?.let { want ->
            if (want !is JsonValue.Object) {
                fail(SduiScreenTestFailure.Check.STEP, "", "expect.state はオブジェクトで書く")
            } else {
                compare(want, store.value(JsonPath.of(SduiStore.STATE_SCOPE)), "state") { path, message -> fail(SduiScreenTestFailure.Check.STATE, path, message) }
            }
        }
        for (check in listOf(SduiScreenTestFailure.Check.VISIBLE, SduiScreenTestFailure.Check.HIDDEN)) {
            val ids = expect[check.rawValue] ?: continue
            val list = ids.arrayValue?.map { it.stringValue }
            if (list == null || list.any { it == null }) {
                fail(SduiScreenTestFailure.Check.STEP, "", "expect.${check.rawValue} は id の配列で書く")
                continue
            }
            for (id in list.filterNotNull()) {
                val target = lookup(id, check, fail) ?: continue
                val shown = when (target) {
                    is Target.Node -> target.locals(scope) != null
                    is Target.Bar -> target.shown
                }
                if (check == SduiScreenTestFailure.Check.VISIBLE && !shown) fail(check, id, "$id が出ていない")
                if (check == SduiScreenTestFailure.Check.HIDDEN && shown) fail(check, id, "$id が出ている")
            }
        }
        for (check in listOf(SduiScreenTestFailure.Check.ENABLED, SduiScreenTestFailure.Check.DISABLED)) {
            val ids = expect[check.rawValue] ?: continue
            val list = ids.arrayValue?.map { it.stringValue }
            if (list == null || list.any { it == null }) {
                fail(SduiScreenTestFailure.Check.STEP, "", "expect.${check.rawValue} は id の配列で書く")
                continue
            }
            for (id in list.filterNotNull()) {
                val target = lookup(id, check, fail) ?: continue
                // バーのボタン・検索欄は disabled を持たない。出ていないノードも props を評価して見る（text と同じ）。
                val disabled = when (target) {
                    is Target.Bar -> false
                    is Target.Node -> {
                        val locals = target.locals(scope) ?: target.locals(scope, ignoreVisible = true)
                        if (locals == null) {
                            fail(check, id, "$id の項目が無い")
                            continue
                        }
                        val props = target.found.node.propsBinding.evaluate(scope.adding(locals), null).objectValue.orEmpty()
                        props["disabled"] == JsonValue.Bool(true)
                    }
                }
                if (check == SduiScreenTestFailure.Check.ENABLED && disabled) fail(check, id, "$id は disabled")
                if (check == SduiScreenTestFailure.Check.DISABLED && !disabled) fail(check, id, "$id は disabled でない")
            }
        }
        expect["text"]?.let { texts ->
            val map = texts.objectValue
            if (map == null) {
                fail(SduiScreenTestFailure.Check.STEP, "", "expect.text は id → 文字 のオブジェクトで書く")
                return@let
            }
            for (id in map.keys.sorted()) {
                val target = lookup(id, SduiScreenTestFailure.Check.TEXT, fail) ?: continue
                val raw = when (target) {
                    is Target.Node -> {
                        val locals = target.locals(scope) ?: target.locals(scope, ignoreVisible = true)
                        if (locals == null) {
                            fail(SduiScreenTestFailure.Check.TEXT, id, "$id の項目が無い")
                            continue
                        }
                        val props = target.found.node.propsBinding.evaluate(scope.adding(locals), null).objectValue.orEmpty()
                        TEXT_KEYS.firstNotNullOfOrNull { props[it] } ?: JsonValue.Null
                    }
                    // バーのボタンは文字（label）、検索欄は入っている文字（bind の値）。
                    is Target.Bar -> target.label?.evaluate(scope, null) ?: target.bind?.let { store.value(it) } ?: JsonValue.Null
                }
                // 描くときと同じく、数値・bool は `${}` の埋め込みと同じ文字にして比べる（`"${state.qty}"` は `"1"` と出る）。
                val actual = when (raw) {
                    is JsonValue.Number, is JsonValue.Bool -> JsonValue.Str(SduiTemplate.embed(raw))
                    else -> raw
                }
                val want = map.getValue(id)
                if (!actual.strictlyEquals(want)) fail(SduiScreenTestFailure.Check.TEXT, id, "$id の文字は ${want.canonicalJson} のはずが ${actual.canonicalJson}")
            }
        }
        expect["props"]?.let { value ->
            val map = value.objectValue
            if (map == null || map.values.any { it !is JsonValue.Object }) {
                fail(SduiScreenTestFailure.Check.STEP, "", "expect.props は id → props のオブジェクトで書く")
                return@let
            }
            for (id in map.keys.sorted()) {
                val target = lookup(id, SduiScreenTestFailure.Check.PROPS, fail) ?: continue
                if (target !is Target.Node) {
                    fail(SduiScreenTestFailure.Check.PROPS, id, "$id はナビゲーションのバーのボタン・検索欄で、props を比べられない（text で確かめる）")
                    continue
                }
                // text と同じく、出ていないノードも評価して比べる。値は評価したまま（文字にしない）で部分一致。
                val locals = target.locals(scope) ?: target.locals(scope, ignoreVisible = true)
                if (locals == null) {
                    fail(SduiScreenTestFailure.Check.PROPS, id, "$id の項目が無い")
                    continue
                }
                val props = target.found.node.propsBinding.evaluate(scope.adding(locals), null).objectValue.orEmpty()
                compare(map.getValue(id), JsonValue.Object(props), id) { path, message -> fail(SduiScreenTestFailure.Check.PROPS, path, message) }
            }
        }
        expect["actions"]?.let { value ->
            val want = value.arrayValue
            if (want == null) {
                fail(SduiScreenTestFailure.Check.STEP, "", "expect.actions は配列で書く")
                return@let
            }
            val got = calls.drop(seen.calls)
            if (want.size != got.size || want.indices.any { !contains(got[it], want[it]) }) {
                fail(SduiScreenTestFailure.Check.ACTIONS, "", "アクションは ${JsonValue.Array(want).canonicalJson} のはずが ${JsonValue.Array(got).canonicalJson}")
            }
            seen.calls = calls.size
        }
        expect["requests"]?.let { value ->
            val want = value.arrayValue
            if (want == null) {
                fail(SduiScreenTestFailure.Check.STEP, "", "expect.requests は配列で書く")
                return@let
            }
            val got = requests.drop(seen.requests)
            if (want.size != got.size || want.indices.any { !contains(got[it], want[it]) }) {
                fail(SduiScreenTestFailure.Check.REQUESTS, "", "取得は ${JsonValue.Array(want).canonicalJson} のはずが ${JsonValue.Array(got).canonicalJson}")
            }
            seen.requests = requests.size
        }
        expect["issues"]?.let { value ->
            val want = value.arrayValue?.map { it.stringValue }
            if (want == null || want.any { it == null }) {
                fail(SduiScreenTestFailure.Check.STEP, "", "expect.issues は報告の種類の配列で書く")
                return@let
            }
            val got = issues.map { it.code.rawValue }
            if (want != got) fail(SduiScreenTestFailure.Check.ISSUES, "", "報告は $want のはずが $got")
        }
    }

    /** [want] のキーが [actual] にすべてあり同じか（オブジェクトは入れ子まで部分一致、無いキーは `null`、ほかは同じ値）。キーは UTF-16 の順に見る。 */
    private fun compare(want: JsonValue, actual: JsonValue, path: String, fail: (String, String) -> Unit) {
        if (want is JsonValue.Object && actual is JsonValue.Object) {
            for (key in want.fields.keys.sorted()) compare(want.fields.getValue(key), actual.fields[key] ?: JsonValue.Null, "$path.$key", fail)
        } else if (!actual.strictlyEquals(want)) {
            fail(path, "$path は ${want.canonicalJson} のはずが ${actual.canonicalJson}")
        }
    }

    private fun contains(actual: JsonValue, want: JsonValue): Boolean {
        if (want is JsonValue.Object && actual is JsonValue.Object) {
            return want.fields.all { (key, value) -> contains(actual.fields[key] ?: JsonValue.Null, value) }
        }
        return actual.strictlyEquals(want)
    }

    private companion object {
        val EXPECT_KEYS = setOf("state", "visible", "hidden", "enabled", "disabled", "text", "props", "actions", "requests", "issues")

        /** 文字として比べる `props` のキー（`text` の `text`、`button` の `title`、`toggle` などの `label`）。 */
        val TEXT_KEYS = listOf("text", "title", "label")
    }
}

/**
 * テストが指す先（仕様 `docs/spec/screen-tests.md` の「ノードの指し方」）。本文のノード（項目の中なら [indices] に外側から順の項目の番号）か、
 * ナビゲーションのバーのボタン・検索欄（[Bar]）。
 */
private sealed interface Target {
    class Node(val found: FoundNode, val indices: List<Int>) : Target {
        /** 出ていれば一時スコープを、出ていない（visible が偽・項目が無い）なら `null`。 */
        fun locals(scope: SduiScope, ignoreVisible: Boolean = false): Map<String, JsonValue>? = found.locals(scope, indices, ignoreVisible)
    }

    /**
     * バーは、`navigation.bar` が `hidden` でなければいつも出ていて押せる（[shown]）。[events] はボタンの `onTap`、
     * 検索欄の `onChange`・`onSubmit`・`onCancel`。
     */
    class Bar(
        val location: String,
        val events: Map<String, SduiActionList>,
        val bind: JsonPath?,
        val label: SduiBinding?,
        val shown: Boolean,
    ) : Target
}

/**
 * 木の中のノードと、その場所・ルートからの道（ルートから自分まで）。[viaSlot] は [path] の各ノードを親のどのスロットから辿ったか
 * （子・ルートは `null`）。
 */
private class FoundNode(val node: SduiNode, val location: String, val path: List<SduiNode>, val viaSlot: List<String?>) {
    /** [path] の各ノードが親の `template` か。 */
    val viaTemplate: List<Boolean> = viaSlot.map { it == "template" }

    /** 自分を囲む項目（`template`）の段の数。 */
    val templateDepth: Int = viaTemplate.count { it }

    /**
     * ルートから自分まで `visible` を見て、出ていれば自分の中の一時スコープ（部品の `args`、項目の `item`・`index`）を返す。どこかが偽なら `null`。
     * 描画と同じく、`async` のスロットは `data.<source>` で選ばれたものだけ、並び（`list`・`grid`・`pager`・`swipeCards`）の `empty` は
     * 項目が無いとき（`swipeCards` は `bind` の番号で払い終えたときも）だけ、`panel` の中身は `bind` が `true` の間だけ出ているとみなす
     * （[ignoreVisible] では見ない）。
     * 部品を使うノードは、`visible` を使う側のスコープで見てから、中を `args` だけのスコープにする（描画と同じ。仕様 1.6 節）。
     * 項目の中では、持ち主の `items` の [indices] 番目（外側から順）を `item` にする。`items` が配列でない・番号の項目が無いなら
     * （[ignoreVisible] でも）`null`。
     */
    fun locals(
        scope: SduiScope,
        indices: List<Int>,
        ignoreVisible: Boolean = false,
        ownArgs: Boolean = true,
        upTo: Int = path.size,
    ): Map<String, JsonValue>? {
        var locals = emptyMap<String, JsonValue>()
        var level = 0
        // upTo は道の先頭から何個のノードまで見るか（行の持ち主の list のスコープを取るときは、行の手前まで）。
        for ((i, n) in path.take(upTo).withIndex()) {
            if (viaTemplate[i]) {
                val owner = path[i - 1]
                val here = if (locals.isEmpty()) scope else scope.adding(locals)
                val index = indices.getOrNull(level++) ?: return null
                // row・column が並べるのは 100 個まで（仕様 13 節）。
                if (owner.repeatsTemplate && index >= SduiComponent.Row.MAX_ITEMS) return null
                val item = owner.propsBinding.evaluate(here, null)["items"]?.arrayValue?.getOrNull(index) ?: return null
                locals = locals + mapOf("item" to item, "index" to JsonValue.Number(index.toDouble()))
            }
            val here = if (locals.isEmpty()) scope else scope.adding(locals)
            if (!ignoreVisible && i > 0 && !slotShown(path[i - 1], viaSlot[i], here)) return null
            if (!ignoreVisible && n.visible?.evaluate(here, null)?.isTruthy == false) return null
            // ownArgs が偽なら、自分（部品を使うノード）の args は入れない（使う側に書いた swipeActions は使う側のスコープで評価する）。
            if (ownArgs || i < path.size - 1) n.componentArgs?.let { locals = it.locals(here, null) }
        }
        return locals
    }
}

/**
 * 親 [owner] のスロット [slot]（子なら `null`）が今描かれているか（`async` の選ぶスロット、並びの `empty`、`panel` の中身）。
 * ほかの子・スロットはいつも描かれている。
 */
private fun slotShown(owner: SduiNode, slot: String?, scope: SduiScope): Boolean = when {
    // panel の中身は bind が true の間だけ描く（13 節。null・bool 以外は閉じている）。
    owner.type == "panel" && slot == null -> {
        val bind = owner.propsBinding.evaluate(scope, null).objectValue?.get("bind")?.stringValue?.let(::parseStatePath)
        bind != null && scope.values[SduiStore.STATE_SCOPE]?.valueAt(bind) == JsonValue.Bool(true)
    }
    // template を繰り返す row・column は、子を描かない（仕様 13 節）。
    slot == null -> !owner.repeatsTemplate
    owner.type == "async" && slot in ASYNC_SLOTS -> {
        val source = owner.fields["source"]?.stringValue
        val published = source?.let { scope.values[SduiStore.DATA_SCOPE]?.objectValue?.get(it) }
        SduiAsyncPhase.of(published).rawValue == slot
    }
    owner.type in COLLECTIONS && slot == "empty" -> {
        val props = owner.propsBinding.evaluate(scope, null).objectValue.orEmpty()
        val count = props["items"]?.arrayValue?.size ?: 0
        // swipeCards は bind の番号が項目の数に届けば払い終え（14.4 節）。bind の無い払い終えは実行器の中の番号なので見ない。
        val bind = props["bind"]?.stringValue?.let(::parseStatePath)
        val swiped = owner.type == "swipeCards" && bind != null && count > 0 &&
            SduiSwipeDeck.top(scope.values[SduiStore.STATE_SCOPE]?.valueAt(bind) ?: JsonValue.Null, count, "", null) >= count
        count == 0 || swiped
    }
    else -> true
}

private val ASYNC_SLOTS = setOf("content", "loading", "error")
private val COLLECTIONS = setOf("list", "grid", "pager", "swipeCards")

/** `id` で指す先を引く。本文のノードと、ナビゲーションのバー（ボタンの `id`・検索欄の `navigation.search`）。 */
private class NodeIndex(root: SduiNode, navigation: SduiNavigation?) {
    sealed interface Hit {
        class Found(val target: Target) : Hit

        class Failed(val message: String) : Hit
    }

    private sealed interface Entry {
        class One(val value: Any) : Entry

        data object Duplicate : Entry
    }

    private val byId = HashMap<String, Entry>()

    init {
        visit(root, "body", emptyList(), listOf(null), emptyList(), 0)
        // `bar: hidden` の画面はバーを描かない（仕様 1.4 節）ので、ボタン・検索欄は出ていないとみなす。
        val shown = navigation?.bar != SduiNavigation.Bar.HIDDEN
        navigation?.buttons?.forEach { action ->
            add(action.id, Target.Bar(action.location, mapOf("onTap" to action.onTap), null, action.label, shown))
        }
        navigation?.search?.let { search ->
            val events = mapOf("onChange" to search.onChange, "onSubmit" to search.onSubmit, "onCancel" to search.onCancel)
            add(SEARCH, Target.Bar(SEARCH, events, search.bind, null, shown))
        }
    }

    /** 同じ id が 2 つ以上あれば指せない（項目の中も外も、バーも同じ）。 */
    private fun add(id: String, value: Any) {
        byId[id] = if (byId.containsKey(id)) Entry.Duplicate else Entry.One(value)
    }

    /**
     * [uses] は自分を囲む部品の使う側（`componentArgs` を持つノード）の `id` を外側から順に（`id` の無い使う側は飛ばす）。
     * 部品の中のノードは、そのままの `id` と、[uses] と自分の `id` を `/` でつないだ名前の両方で引ける（同じ部品を 2 回使う画面のため）。
     */
    private fun visit(node: SduiNode, location: String, ancestors: List<SduiNode>, via: List<String?>, uses: List<String>, depth: Int) {
        if (depth > MAX_DEPTH) return
        val path = ancestors + node
        node.id?.let { id ->
            val found = FoundNode(node, location, path, via)
            add(id, found)
            if (uses.isNotEmpty()) add((uses + id).joinToString(SCOPE), found)
        }
        val inner = if (node.componentArgs != null && node.id != null) uses + node.id else uses
        node.children.forEachIndexed { i, child -> visit(child, "$location.children.$i", path, via + null, inner, depth + 1) }
        for ((key, slot) in node.slots) visit(slot, "$location.$key", path, via + key, inner, depth + 1)
    }

    /**
     * [target] を引く。そのままの id が無ければ、末尾の `[番号]`（項目の番号。入れ子なら外側から `[i][j]`）を外した id の
     * 項目の中のノードとして引く。番号の数は、そのノードを囲む項目の段の数と同じでなければならない。
     */
    fun find(target: String): Hit {
        when (val entry = byId[target]) {
            Entry.Duplicate -> return Hit.Failed("id が $target のものが 2 つ以上ある")
            is Entry.One -> return when (val value = entry.value) {
                is FoundNode -> if (value.templateDepth == 0) {
                    Hit.Found(Target.Node(value, emptyList()))
                } else {
                    Hit.Failed("$target は項目（template）の中にある。$target${"[0]".repeat(value.templateDepth)} のように項目の番号を付けて指す")
                }
                else -> Hit.Found(value as Target)
            }
            null -> Unit
        }
        val match = INDEXED.matchEntire(target) ?: return Hit.Failed(missing(target, target))
        val base = match.groupValues[1]
        // Int に収まらない番号は、どの items にも無い項目（出ていない）とみなす（Swift と同じ）。
        val indices = INDEX.findAll(match.groupValues[2]).map { it.groupValues[1].toIntOrNull() ?: Int.MAX_VALUE }.toList()
        return when (val entry = byId[base]) {
            null -> Hit.Failed(missing(target, base))
            Entry.Duplicate -> Hit.Failed("id が $base のものが 2 つ以上ある")
            is Entry.One -> {
                val node = entry.value as? FoundNode
                if (node == null || node.templateDepth != indices.size) {
                    Hit.Failed("$base を囲む項目は ${node?.templateDepth ?: 0} 段で、番号の数 ${indices.size} と合わない")
                } else {
                    Hit.Found(Target.Node(node, indices))
                }
            }
        }
    }

    /** 無い id の報告。近い id を 3 つまで添える（TS・Swift の実行器と同じ）。 */
    private fun missing(target: String, base: String): String {
        val near = screenTestNearIds(base, byId.keys)
        return "id が $target のものが無い" + if (near.isEmpty()) "" else "（近い id: ${near.joinToString("・")}）"
    }

    companion object {
        /** 検索欄を指す id。 */
        const val SEARCH = "navigation.search"

        /** 部品の使う側の `id` と中の `id` をつなぐ文字。 */
        private const val SCOPE = "/"

        /** 壊れた入力でも止まる深さ（パースの入れ子の上限と同じ桁）。 */
        private const val MAX_DEPTH = 512
        private val INDEXED = Regex("""^(.*?)((?:\[(?:0|[1-9][0-9]*)\])+)$""", RegexOption.DOT_MATCHES_ALL)
        private val INDEX = Regex("""\[([0-9]+)\]""")
    }
}

/**
 * 無い id [target] に近い id を 3 つまで、辞書の順（UTF-16 の並び）に返す。近いのは、`/` の前の頭（部品を使う側の id）と
 * 同じもの、最後の区切りが同じもの、小文字にしてコードポイントで 2 つ以内の書き換えで同じになるもの。
 */
internal fun screenTestNearIds(target: String, ids: Collection<String>): List<String> {
    val parts = target.split("/")
    val head = parts.first()
    val last = parts.last()
    val lower = codePointsOf(target.lowercase())
    return ids.toSet().filter { id ->
        id != target && (id == head || id.split("/").last() == last || idEditDistance(codePointsOf(id.lowercase()), lower) <= 2)
    }.sorted().take(3)
}

private fun codePointsOf(s: String): IntArray = s.codePoints().toArray()

/** コードポイントの並びの編集の距離（長さが 3 以上違えば 3）。 */
private fun idEditDistance(a: IntArray, b: IntArray): Int {
    if (kotlin.math.abs(a.size - b.size) > 2) return 3
    var row = IntArray(b.size + 1) { it }
    for (i in 1..a.size) {
        val next = IntArray(b.size + 1)
        next[0] = i
        for (j in 1..b.size) next[j] = minOf(row[j] + 1, next[j - 1] + 1, row[j - 1] + if (a[i - 1] == b[j - 1]) 0 else 1)
        row = next
    }
    return row[b.size]
}

/**
 * アプリに渡ったアクションを記録し、`given.actions` の返事を返すハンドラ。返事が配列なら、同じキーのアクションが来るたびに順に使い、
 * 尽きたら書かなかったときと同じにする。
 */
private class RecordingHandler(
    private val calls: MutableList<JsonValue>,
    private val responses: Map<String, JsonValue>,
) : SduiActionHandler {
    /** キー → 配列の返事を使った数。 */
    private val used = HashMap<String, Int>()

    /** 開いた画面が返した結果を待つ `onResult` と、その値（手順の後に順に走らせる）。 */
    val results = ArrayDeque<Pair<SduiActionList, JsonValue>>()

    override suspend fun handle(action: SduiAction): SduiActionResult {
        val described = describe(action)
        calls += JsonValue.Object(linkedMapOf<String, JsonValue>("type" to JsonValue.Str(action.typeName)) + described.objectValue.orEmpty())
        val key = if (action is SduiAction.Custom) "custom:${action.name}" else action.typeName
        val reply = answer(key, if (action is SduiAction.Alert) SduiActionResult.NotHandled else SduiActionResult.Handled())
        // navigate の handled の値（null でないもの）は、開いた画面が back の result で返した値とみなす。root は onResult を走らせない（仕様 1.5 節）。
        if (action is SduiAction.Navigate && action.presentation != SduiPresentation.Root && (action.onResult.steps.isNotEmpty() || action.onResult.finally.isNotEmpty())) {
            val result = (reply as? SduiActionResult.Handled)?.result
            if (result != null && result != JsonValue.Null) results.addLast(action.onResult to result)
        }
        return reply
    }

    /**
     * `reload`・`loadMore` を `{type, source}` で記録し、`given.actions` の同じ `type` の返事を返す（書かなければ成功）。
     * 取得はしないので、データソースの値は変わらない（読み直した後の様子は `data` の手順で書く）。
     */
    fun dataAction(type: String, source: String): SduiActionResult {
        calls += JsonValue.Object(linkedMapOf("type" to JsonValue.Str(type), "source" to JsonValue.Str(source)))
        return answer(type, SduiActionResult.Handled())
    }

    /** [key] の返事（配列なら次の 1 つ）。書いていない・尽きたら [unwritten]。 */
    private fun answer(key: String, unwritten: SduiActionResult): SduiActionResult {
        val written = responses[key]
        val response = written?.arrayValue?.let { list ->
            val n = used[key] ?: 0
            used[key] = n + 1
            list.getOrNull(n)
        } ?: written?.takeIf { it.arrayValue == null }
        if (response == null) return unwritten
        response["handled"]?.let { return SduiActionResult.Handled(it) }
        response["failed"]?.stringValue?.let { return SduiActionResult.Failed(SduiError(it, response["data"] ?: JsonValue.Null)) }
        return SduiActionResult.NotHandled
    }

    /** 評価し終えたアクションの中身（共有の表 `schema/samples/actions` の calls と同じ形）。 */
    private fun describe(action: SduiAction): JsonValue = when (action) {
        is SduiAction.Navigate -> obj(
            *listOfNotNull(
                "route" to action.route,
                "params" to action.params,
                "presentation" to JsonValue.Str(action.presentation.rawValue),
                (action.presentation as? SduiPresentation.Sheet)?.let { "detents" to JsonValue.Array(it.sheet.detents.map { JsonValue.Str(it.rawValue) }) },
                action.presentation.transition.takeIf { it != SduiNavigationTransition.STANDARD }?.let { "transition" to JsonValue.Str(it.rawValue) },
            ).toTypedArray(),
        )
        is SduiAction.OpenURL -> obj("url" to action.url)
        is SduiAction.Back -> action.result?.let { obj("result" to it) } ?: obj()
        is SduiAction.Track -> obj("name" to action.name, "params" to action.params)
        is SduiAction.Custom -> obj("name" to JsonValue.Str(action.name), "params" to action.params)
        is SduiAction.Alert -> JsonValue.Object(
            listOfNotNull(
                "title" to action.title,
                "message" to action.message,
                "buttons" to JsonValue.Array(action.buttons.map { obj("label" to it.label, "role" to JsonValue.Str(it.role.rawValue)) }),
                ("style" to JsonValue.Str(action.style.rawValue)).takeIf { action.style != SduiAlertStyle.ALERT },
            ).toMap(),
        )
        is SduiAction.Toast -> obj("message" to action.message)
        is SduiAction.Share -> obj("text" to action.text, "url" to action.url)
        is SduiAction.Copy -> obj("text" to action.text)
        is SduiAction.Haptic -> obj("style" to JsonValue.Str(action.style.rawValue))
        is SduiAction.Unknown -> action.params.takeIf { it is JsonValue.Object } ?: obj()
        else -> obj()
    }

    private fun obj(vararg pairs: Pair<String, JsonValue>): JsonValue = JsonValue.Object(linkedMapOf(*pairs))
}

/** 前の `actions`・`requests` の確かめまでに比べ終えた数。 */
private class Seen {
    var calls = 0
    var requests = 0
}

/** `given.fetch` の返事（`{ok: 値}` / `{fail: 文言, data?}`）を順に返す取得。尽きたら失敗。渡された中身は [requests] に残す。 */
private class QueueFetcher(responses: List<JsonValue>, private val requests: MutableList<JsonValue>) : SduiDataFetcher {
    private val queue = ArrayDeque(responses)

    override suspend fun fetch(request: JsonValue): JsonValue {
        requests += request
        val response = queue.removeFirstOrNull() ?: throw SduiError("given.fetch に返事が残っていない")
        response["ok"]?.let { return it }
        throw SduiError(response["fail"]?.stringValue ?: "", response["data"] ?: JsonValue.Null)
    }
}
