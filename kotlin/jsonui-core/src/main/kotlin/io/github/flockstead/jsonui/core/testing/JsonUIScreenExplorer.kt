package io.github.flockstead.jsonui.core.testing

import io.github.flockstead.jsonui.core.JsonKeys
import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonPathException
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIStore
import io.github.flockstead.jsonui.core.JsonUIStoreException
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.action.JsonUIActionRunner
import io.github.flockstead.jsonui.core.component.JsonUIAsyncPhase
import io.github.flockstead.jsonui.core.component.JsonUISwipeDeck
import io.github.flockstead.jsonui.core.component.parseStatePath
import io.github.flockstead.jsonui.core.data.JsonUIDataSourceState
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.expression.JsonUIBinding
import io.github.flockstead.jsonui.core.expression.JsonUIEvaluationNote
import io.github.flockstead.jsonui.core.expression.JsonUIEvaluationProbe
import io.github.flockstead.jsonui.core.expression.JsonUIFunctions
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import io.github.flockstead.jsonui.core.expression.JsonUIStrings
import io.github.flockstead.jsonui.core.expression.isSwitch
import io.github.flockstead.jsonui.core.expression.readPaths
import io.github.flockstead.jsonui.core.valueAt
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

/**
 * 画面の状態をたどる上限（仕様 `docs/spec/screen-explore.md`）。
 *
 * @property maxDepth 初めの状態から数えた手数の上限。
 * @property maxStates たどる状態（state・data・env の値の組）の数の上限。
 * @property maxRuns 1 つの状態で 1 つのイベントを、アプリの返事（成功・失敗・ボタン）を変えて走らせる回数の上限。
 *
 * 段 2 以降で上限が増えるので、作るときは名前付きの引数で書く。
 */
public data class JsonUIScreenExploreLimits(
    val maxDepth: Int = 6,
    val maxStates: Int = 500,
    val maxRuns: Int = 16,
)

/**
 * 1 手。[node] はノードの `id`（無ければ `null`）、[location] はノードの場所（`body.children.0`。データの応答なら `data.<名前>`）、
 * [event] はイベントの名前（入力は `input`、データの応答は `data`）、[outcomes] はその手の中でアプリに渡ったアクションへの返事を順に
 * （`success`・`failure`・`button:<番号>`・`dismiss`）、[value] は入れた値・届いたデータソースの値（ほかは `null`）。
 */
public data class JsonUIScreenExploreStep(
    val node: String?,
    val location: String,
    val event: String,
    val outcomes: List<String>,
    val value: JsonValue? = null,
)

/**
 * 画面ドキュメントの状態を、押す・アプリの返事を変えるの組で幅優先にたどり、どこかで報告・無いキーの読み・型の合わない演算が
 * 出ないかを確かめる（仕様 `docs/spec/screen-explore.md`、#1085）。描画はしない（[JsonUIScreenTest] と同じくコアだけ）。
 */
public object JsonUIScreenExplorer {
    /**
     * @param given 初めの様子（`{state?, data?, env?}`。画面のユニットテストの `given` と同じ重ね方）。
     * @param responses データソースの名前 → 届きうる値（`value` の中身）の見本。データの契約（`schema/data-contract.schema.json`）の
     *   見本の応答を渡す。ここに無い画面のデータソースは、読み込み中・失敗と、`given.data` に書いた値だけをたどる。
     * @param requests `request` アクションの応答の見本（`{"match": {…}, "sample": 値}` の列。データの契約の `responses` と同じ形）。
     *   `match` のキーがどれも request にあって値が同じ見本を、成功の値の候補にする（書いた順、同じ値は 1 つ）。当たる見本が無ければ成功の値は `null`。
     *   行の `errors`（`{"message", "data"?}` の列。データの契約の失敗の見本）は、当たる `request` アクションとデータソースの失敗の候補にする
     *   （無ければ決まった失敗 1 つ）。
     * @param results 行き先の名前 → 開いた画面が `back` で返しうる値（その画面の探索の [JsonUIScreenExploreResult.returns]）。`root` でない
     *   `navigate` の `onResult` を、結果なし（戻るだけ）と、行き先のそれぞれの値で走らせる。ここに無い行き先の `onResult` は走らせない。
     */
    public suspend fun explore(
        document: JsonUIDocument,
        given: JsonValue? = null,
        limits: JsonUIScreenExploreLimits = JsonUIScreenExploreLimits(),
        functions: JsonUIFunctions = JsonUIFunctions(),
        strings: JsonUIStrings = JsonUIStrings(),
        responses: Map<String, List<JsonValue>> = emptyMap(),
        requests: List<JsonValue> = emptyList(),
        results: Map<String, List<JsonValue>> = emptyMap(),
    ): JsonUIScreenExploreResult = Exploration(document, given, limits, functions, strings, responses, requests, results).run()

    /** [JsonUIScreenExploreResult.returns] の数の上限。 */
    public const val MAX_RETURNS: Int = 8
}

/** 1 回の探索。 */
private class Exploration(
    val document: JsonUIDocument,
    val given: JsonValue?,
    val limits: JsonUIScreenExploreLimits,
    val functions: JsonUIFunctions,
    val strings: JsonUIStrings,
    val responses: Map<String, List<JsonValue>>,
    val requests: List<JsonValue>,
    val results: Map<String, List<JsonValue>>,
) {
    private val findings = LinkedHashMap<String, JsonUIScreenExploreFinding>()
    private val nodes = ExploreNode.collect(document.body)

    /**
     * 押す手順で指せるノードの場所 → テストに書く名前。`id` が木に 1 つだけならその `id`、重なっていれば囲む部品の使う側の
     * `id` を `/` でつないだ名前（画面のユニットテストの指し方）が 1 つだけならそれ。項目（`template`）の中のノードは、探索が
     * 1 件目で評価するので、名前の後ろに囲む項目の段の数だけ `[0]` を付ける（付けた名前がそのままの `id` と重なれば書かない）。
     * `sectionHeader` の中と、項目の中で `id` が `[数字]` で終わるノード（実行器が番号と読む）は画面のユニットテストで指せないので
     * 書かない。重なりは、画面のユニットテストと同じくナビゲーションのバーのボタンの `id` と検索欄の名前も数える。
     */
    private val testIds: Map<String, String> = run {
        val counts = HashMap<String, Int>()
        for (entry in nodes) for (name in listOfNotNull(entry.node.id, entry.scopedId)) counts[name] = (counts[name] ?: 0) + 1
        document.navigation?.let { nav ->
            for (action in nav.actions) counts[action.id] = (counts[action.id] ?: 0) + 1
            if (nav.search != null) counts[SEARCH] = (counts[SEARCH] ?: 0) + 1
        }
        buildMap {
            for (entry in nodes) {
                if (entry.inSectionHeader) continue
                val name = listOfNotNull(entry.node.id, entry.scopedId).firstOrNull { counts[it] == 1 } ?: continue
                if (entry.templateDepth > 0 && INDEX_SUFFIX.containsMatchIn(name)) continue
                val indexed = name + "[0]".repeat(entry.templateDepth)
                if (entry.templateDepth > 0 && indexed in counts) continue
                put(entry.location, indexed)
            }
        }
    }

    /**
     * データソースの失敗の候補（`{"message", "data"}`。名前 → 列）。[requests] の行の `errors`（データの契約の失敗の見本）のうち、
     * データソースの `request` に当たるもの。無ければ探索の決まった失敗 1 つ。
     */
    private val dataFailures: Map<String, List<JsonValue>> = document.data.mapValues { (_, source) ->
        ExploreInputs.requestErrors(requests, source.request).ifEmpty { listOf(DEFAULT_FAILURE) }
    }

    /** データソースの値の候補（名前の UTF-16 の順）。成功の値は `given.data` に書いた値と [responses] の見本。 */
    private val dataCandidates: List<Pair<String, List<JsonValue>>> = document.data.keys.sorted().map { source ->
        val successes = mutableListOf<JsonValue>()
        given?.get("data")?.get(source)?.let { v -> if (v["status"]?.stringValue == "success") v["value"]?.let { successes += it } }
        for (v in responses[source].orEmpty()) {
            successes += v
            // 配列の見本は、0 件の応答も試す（空のときの表示）。
            if (v is JsonValue.Array && v.items.isNotEmpty()) successes += JsonValue.Array(emptyList())
        }
        source to successes.distinctBy { it.canonicalJson }
    }

    private var truncated = false

    /** `back` が返した値（正準の JSON → 値）。 */
    private val returns = LinkedHashMap<String, JsonValue>()

    /** 当たった上限の名前。 */
    private val truncatedBy = HashSet<JsonUIScreenExploreResult.Limit>()
    private val skippedInputs = ExploreSkippedInputs()

    /** 画面の式が `==`・`!=` で比べた文字の定数（見つけた順、[ExploreInputs.MAX_COMPARED] まで）。文字の入力の候補に足す。 */
    private val compared = LinkedHashSet<String>()

    /** レンダラがスクロールの様子を書く state のキー（ノードの `props.scrollState` の定数）。描くまで無いので、無くても数えない。 */
    private val scrollStates: Set<String> = nodes.mapNotNullTo(HashSet()) { entry ->
        constantProp(entry.node, "scrollState")?.stringValue
    }

    /** 最後の [operable] で、出ていて disabled でない、人が押す・入れるノードの数。 */
    private var lastUserOperable = 0

    /** どこかの状態で出ていて押せた（disabled でない）ノードの場所。 */
    private val everOperable = HashSet<String>()

    /** 同じ値を読む `visible` で出し分けている兄弟の組（2 つ以上）。 */
    private val groups: List<VisibleGroup> = run {
        val byLocation = nodes.associateBy { it.location }
        nodes.flatMap { parent ->
            parent.node.children.indices
                .mapNotNull { i -> byLocation["${parent.location}.children.$i"]?.let { i to it } }
                .filter { (_, child) -> child.node.visible?.isSwitch() == true }
                .groupBy { (_, child) -> child.node.visible?.readPaths().orEmpty() }
                .filter { (paths, members) -> paths.isNotEmpty() && members.size >= 2 }
                .map { (_, members) -> VisibleGroup(parent, members) }
        }
    }

    private class VisibleGroup(val parent: ExploreNode, val members: List<Pair<Int, ExploreNode>>) {
        /** 親が出ていた状態ごとの、兄弟の出た・出ない（たどった順）。 */
        val rows = mutableListOf<BooleanArray>()

        /** 2 つ以上が出た状態の手順と値（[rows] の添字 → 手順・状態）。 */
        val samples = LinkedHashMap<Int, Pair<List<Trace>, JsonValue>>()
    }

    suspend fun run(): JsonUIScreenExploreResult {
        val initial = initialSnapshot()
        val seen = HashSet<String>()
        seen += initial.canonicalJson
        val queue = ArrayDeque<Pair<JsonValue, List<Trace>>>()
        queue.addLast(initial to emptyList())
        inspect(initial, emptyList())
        var initialHadOps = false
        while (queue.isNotEmpty()) {
            val (snapshot, path) = queue.removeFirst()
            // 手数の上限の状態でも手を走らせ、まだ見ていない状態が出たときだけ「打ち切った」とする（見つけたものは数えない）。
            val atLimit = path.size >= limits.maxDepth
            val ops = operable(snapshot)
            // 押せる・入れられるノード（出ていて disabled でない）の数。入れる候補が尽きた入力部品も数える。
            val userOps = lastUserOperable
            if (path.isEmpty()) initialHadOps = userOps > 0
            // 読み込み中は時間がたてば抜けるので、行き止まりとみなさない。
            if (userOps == 0 && path.isNotEmpty() && initialHadOps && !isLoading(snapshot)) {
                add(JsonUIScreenExploreFinding(JsonUIScreenExploreFinding.Kind.DEAD_END, "", "body", "no node can be operated", path.map { it.step() }, testFor(path, snapshot, Check(JsonUIScreenExploreFinding.Kind.DEAD_END, "", "body"))))
            }
            for (op in ops) {
                // 時間切れ（呼ぶ側の withTimeout）で止まれるように、手ごとに取り消しを確かめる。
                currentCoroutineContext().ensureActive()
                // アプリの返事の選び方（choices）を変えて走らせる。最初は全部 0（成功・1 つ目のボタン）。
                val pending = ArrayDeque<List<Int>>()
                pending.addLast(emptyList())
                var runs = 0
                while (pending.isNotEmpty()) {
                    if (runs >= limits.maxRuns) {
                        truncated = true
                        truncatedBy += JsonUIScreenExploreResult.Limit.MAX_RUNS
                        break
                    }
                    runs++
                    val forced = pending.removeFirst()
                    val outcome = step(snapshot, op, forced)
                    for (i in forced.size until outcome.choices.size) {
                        val prefix = outcome.choices.subList(0, i).map { it.index }
                        // 走らせるのは maxRuns 回までなので、それより多くは積まない（ボタンの多い alert でも待ち行列が増えすぎない）。
                        for (alt in 1 until outcome.choices[i].arity) if (pending.size < limits.maxRuns) pending.addLast(prefix + alt)
                    }
                    if (op.free) taint(snapshot, outcome.snapshot)
                    val key = outcome.snapshot.canonicalJson
                    if (atLimit) {
                        if (key !in seen) {
                            truncated = true
                            truncatedBy += JsonUIScreenExploreResult.Limit.MAX_DEPTH
                        }
                        continue
                    }
                    val next = path + Trace(op, outcome.choices, outcome.testCodes, outcome.overflow)
                    val earlier = path.sumOf { it.testCodes.size }
                    for ((k, issue) in outcome.issues.withIndex()) addIssue(issue, next, outcome.snapshot, stepIssueAt = earlier + outcome.slots[k])
                    addNotes(outcome.notes, next, outcome.snapshot)
                    if (key in seen) continue
                    if (seen.size >= limits.maxStates) {
                        truncated = true
                        truncatedBy += JsonUIScreenExploreResult.Limit.MAX_STATES
                        continue
                    }
                    seen += key
                    inspect(outcome.snapshot, next)
                    queue.addLast(outcome.snapshot to next)
                }
            }
        }
        overlaps()
        if (!truncated) {
            // 打ち切らずに全部たどれたときだけ、どの状態でも押せなかったノードを出す（項目の中は、項目が来ないこともあるので見ない）。
            // たどらない値（env・成功の見本の無いデータソース）で出し分ける・押せなくするノードは、確かめられないので出さない。
            for (entry in nodes) {
                if (entry.inTemplate || entry.location in everOperable || !isTappable(entry.node) || readsUnexplored(entry) || isFixedDisabled(entry.node)) continue
                add(JsonUIScreenExploreFinding(JsonUIScreenExploreFinding.Kind.NEVER_OPERABLE, entry.node.id ?: "", entry.location, "どの状態でも出ていて押せることが無かった", emptyList(), null))
            }
        }
        val ordered = findings.values.sortedWith(compareBy({ it.steps.size }, { it.kind.rawValue }, { it.location }, { it.code }))
        return JsonUIScreenExploreResult(ordered, seen.size, truncated, JsonUIScreenExploreResult.Limit.entries.filter { it in truncatedBy }, skippedInputs.result(), returns.values.toList())
    }

    /** 画面の state に given.state を重ね、data は読み込む前の値に given.data を重ねた、初めの Store の値。 */
    private fun initialSnapshot(): JsonValue {
        val fields = given?.objectValue.orEmpty()
        val state = LinkedHashMap(document.state.objectValue.orEmpty())
        for ((key, value) in fields["state"]?.objectValue.orEmpty()) {
            val existing = JsonKeys.existing(state, key) ?: key
            state[existing] = merge(state[existing], value)
        }
        val store = JsonUIStore(JsonValue.Object(state), fields["env"] ?: JsonValue.Object(emptyMap()))
        for ((source, declared) in document.data) store.setData(JsonUIDataSourceState(declared).published, source)
        for ((source, value) in fields["data"]?.objectValue.orEmpty()) store.setData(value, source)
        return store.value(ROOT)
    }

    private fun merge(base: JsonValue?, over: JsonValue): JsonValue {
        if (base !is JsonValue.Object || over !is JsonValue.Object) return over
        val out = LinkedHashMap(base.fields)
        for ((key, value) in over.fields) {
            val existing = JsonKeys.existing(out, key) ?: key
            out[existing] = merge(out[existing], value)
        }
        return JsonValue.Object(out)
    }

    private fun restore(snapshot: JsonValue): JsonUIStore {
        val store = JsonUIStore(snapshot["state"] ?: JsonValue.Object(emptyMap()), snapshot["env"] ?: JsonValue.Object(emptyMap()))
        for ((source, value) in snapshot["data"]?.objectValue.orEmpty()) store.setData(value, source)
        return store
    }

    /** その状態で起こせるイベント（木の順、同じノードはイベントの名前の UTF-16 の順）。 */
    private fun operable(snapshot: JsonValue): List<Operation> {
        val store = restore(snapshot)
        val scope = store.scope(functions, strings = strings)
        val out = mutableListOf<Operation>()
        lastUserOperable = 0
        for (entry in nodes) {
            val locals = entry.locals(scope) ?: continue
            val props = entry.node.propsBinding.evaluate(scope.adding(locals), null).objectValue.orEmpty()
            // 行を払って出すボタンは disabled を見ない（画面のユニットテストの swipeAction と同じ）。
            val swipes = swipeActions(entry, scope)
            if (props["disabled"] == JsonValue.Bool(true)) {
                if (swipes.isNotEmpty()) lastUserOperable++
                out += swipes
                continue
            }
            everOperable += entry.location
            val first = out.size
            val input = ExploreInputs.of(entry.node.type, props, "${entry.location}.props", compared)
            skippedInputs.note(entry.node.id, entry.location, entry.node.type, props, input)
            if (input != null) {
                // 入力部品は onChange を単独では起こさず、値を入れる手として起こす（入れたのと同じ値なら何も起きないので除く）。
                val current = store.value(input.bind)
                for (value in input.values) {
                    if (value.strictlyEquals(current)) continue
                    out += Operation(entry, INPUT, entry.node.events["onChange"], locals, value = value, bind = input.bind, free = entry.node.type in FREE_INPUT_TYPES)
                }
            }
            for (event in entry.node.events.keys.sorted()) {
                // 入力部品の onChange は値を入れる手としてだけ起こす（入れる候補の無い部品でも単独では起こさない）。
                if (entry.node.type in ExploreInputs.INPUT_TYPES && event == "onChange") continue
                // 表の onChange は見出しの並べ替えの後に走る。並べ替えは手にしないので、単独でも起こさない（screen-explore.md）。
                if (entry.node.type == "table" && event == "onChange") continue
                // menu を持つノードを押すとメニューが開き、onTap・onLongPress は走らない（screen-tests.md と同じ）。
                if (entry.node.menu.isNotEmpty() && (event == "onTap" || event == "onLongPress")) continue
                // 文字の入力の確定（onSubmit）と欄を離れたとき（onBlur）も、入れた文字から state を書く。
                val free = entry.node.type in FREE_INPUT_TYPES && (event == "onSubmit" || event == "onBlur")
                if (entry.node.type == "swipeCards" && event in SWIPE_EVENTS) {
                    deckSwipe(entry, event, props, locals, store, snapshot)?.let { out += it }
                    continue
                }
                out += Operation(entry, event, entry.node.events.getValue(event), locals, free = free)
            }
            // bind のある swipeCards は、払う向きのイベントが無くても払えば番号が進むので、その向きも払う手にする。
            if (entry.node.type == "swipeCards" && props["bind"].let { it != null && it != JsonValue.Null }) {
                for (event in SWIPE_EVENTS) if (event !in entry.node.events) deckSwipe(entry, event, props, locals, store, snapshot)?.let { out += it }
            }
            // menu の項目を選ぶ手（仕様 13 節）。
            entry.node.menu.forEachIndexed { i, item -> out += Operation(entry, "menu.$i.onTap", item.onTap, locals, pick = i) }
            // swipeCards は、払える（残りのカードがある）ときだけ押せるものに数える。
            val canSwipe = (first until out.size).any { out[it].deck != null }
            if (isUserOperable(entry.node, canSwipe) || swipes.isNotEmpty()) lastUserOperable++
            out += swipes
        }
        // ナビゲーションのバーのボタンと検索欄（いつも出ていて押せる）。
        document.navigation?.let { nav ->
            for (action in nav.actions) {
                lastUserOperable++
                out += Operation(null, "onTap", action.onTap, emptyMap(), place = "navigation.actions.${action.index}", placeId = action.id)
            }
            nav.search?.let { search ->
                lastUserOperable++
                val current = store.value(search.bind)
                for (text in ExploreInputs.texts(compared)) {
                    val value = JsonValue.Str(text)
                    if (value.strictlyEquals(current)) continue
                    out += Operation(null, INPUT, search.onChange, emptyMap(), value = value, bind = search.bind, place = SEARCH, free = true)
                }
                out += Operation(null, "onCancel", search.onCancel, emptyMap(), place = SEARCH)
                out += Operation(null, "onSubmit", search.onSubmit, emptyMap(), place = SEARCH, free = true)
            }
        }
        // データソースの応答（読み込み中・失敗・見本の成功）。今と同じ値になるものは除く。
        for ((source, successes) in dataCandidates) {
            val current = store.value(JsonPath.of(JsonUIStore.DATA_SCOPE, source))
            val value = current["value"] ?: JsonValue.Null
            // 今の値（ページ送りの loadingMore・hasMore・moreError を含む）を土台に、status・value・error だけを替える。
            val base = current.objectValue.orEmpty()
            val failure = obj("message" to JsonValue.Str(FAILURE), "data" to JsonValue.Null)
            // paging のあるデータソースは、続きの読み込み中・続きの失敗・続きのページも届ける（ExplorePaging、#1502）。
            val paging = document.data[source]?.paging
            val candidates = listOf(
                published(base, "loading", value, JsonValue.Null),
            ) + dataFailures[source].orEmpty().map { published(base, "error", value, it) } +
                successes.map { if (paging == null) published(base, "success", it, JsonValue.Null) else ExplorePaging.firstPage(base, it, paging) } +
                (if (paging == null) emptyList() else ExplorePaging.more(current, successes, paging, failure))
            for (candidate in candidates) {
                if (candidate.strictlyEquals(current)) continue
                out += Operation(null, DATA, null, emptyMap(), value = candidate, source = source)
            }
        }
        return out
    }

    /**
     * `swipeCards` のいちばん上のカードを [event] の向きに払う手（画面のユニットテストの `swipe` と同じ。仕様 14.4 節）。
     * いちばん上の番号は `bind`（`JsonUISwipeDeck.top`）から、`bind` が無い・読めないなら探索の状態に持つ払った数（[DECKS]。画面の
     * ユニットテストの実行器が中で数えるのと同じ）から。
     * 残りのカードが無ければ `null`。手は、`bind` に次の番号を書いてから、イベントをそのカードの `item`・`index` で実行する。
     */
    private fun deckSwipe(
        entry: ExploreNode,
        event: String,
        props: Map<String, JsonValue>,
        locals: Map<String, JsonValue>,
        store: JsonUIStore,
        snapshot: JsonValue,
    ): Operation? {
        val items = props["items"]?.arrayValue.orEmpty()
        val bindValue = props["bind"]?.takeIf { it != JsonValue.Null }
        val bindAt = "${entry.location}.props.bind"
        val bind = bindValue?.stringValue?.let(::parseStatePath)?.let { JsonPath(listOf(JsonUIStore.STATE_SCOPE) + it.segments) }
        val issues = mutableListOf<JsonUIIssue>()
        // 読めない bind は報告して、無いときと同じく扱う（画面のユニットテストの実行器と同じ）。
        if (bindValue != null && bind == null) issues += JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, bindAt, "cannot read the swipeCards bind")
        val top = if (bind != null) {
            JsonUISwipeDeck.top(store.value(bind), items.size, bindAt) { issues += it }
        } else {
            snapshot[DECKS]?.get(entry.location)?.numberValue?.toInt() ?: 0
        }
        if (top >= items.size) return null
        val cardLocals = locals + mapOf("item" to items[top], "index" to JsonValue.Number(top.toDouble()))
        return Operation(
            entry, event, entry.node.events[event], cardLocals,
            value = JsonValue.Number((top + 1).toDouble()), bind = bind, deck = DeckSwipe(issues, bound = bind != null),
        )
    }

    /**
     * 縦の `list` の行（`template` のルート）の `swipeActions` を押す手（仕様 14.1 節。先頭側 → 末尾側、それぞれ書いた順）。
     * `list` の `axis` は `list` 自身のスコープで評価し、ボタンは行のスコープ（部品を使う行でも args は入れない）で実行する。
     */
    private fun swipeActions(entry: ExploreNode, scope: JsonUIScope): List<Operation> {
        val actions = entry.node.swipeActions ?: return emptyList()
        val owner = entry.path.getOrNull(entry.path.size - 2)
        // sectionHeader のルートも項目の中として評価するが、払えるのは template のルート（行）だけ。
        if (!entry.location.endsWith(".template") || owner?.type != "list") return emptyList()
        val ownerLocals = entry.locals(scope, upTo = entry.path.size - 1) ?: return emptyList()
        val ownerScope = if (ownerLocals.isEmpty()) scope else scope.adding(ownerLocals)
        if (owner.propsBinding.evaluate(ownerScope, null)["axis"]?.stringValue == "horizontal") return emptyList()
        val rowLocals = entry.locals(scope, ownArgs = false) ?: return emptyList()
        return listOf("leading" to actions.leading, "trailing" to actions.trailing).flatMap { (side, buttons) ->
            buttons.mapIndexed { i, button -> Operation(entry, "swipeActions.$side.$i.onTap", button.onTap, rowLocals, pick = i, side = side) }
        }
    }

    /** データソースの値（`data.<名前>` で読める形。仕様 11 節）。[base] のほかのキーは残す。 */
    private fun published(base: Map<String, JsonValue>, status: String, value: JsonValue, error: JsonValue): JsonValue =
        JsonValue.Object(LinkedHashMap(base).apply { put("status", JsonValue.Str(status)); put("value", value); put("error", error) })

    private class StepOutcome(
        val snapshot: JsonValue,
        val choices: List<Choice>,
        val issues: List<JsonUIIssue>,
        val notes: List<JsonUIEvaluationNote>,
        /** 画面のテストの実行器が同じ手で報告する `code` の列と、[issues] のそれぞれのその中の位置。 */
        val testCodes: List<String>,
        val slots: List<Int>,
        val overflow: Boolean,
    )

    private suspend fun step(snapshot: JsonValue, op: Operation, forced: List<Int>): StepOutcome {
        val store = restore(snapshot)
        val issues = mutableListOf<JsonUIIssue>()
        // 画面のテストの実行器がこの手で報告する code の列と、issues のそれぞれのその中の位置（#1484）。
        val testCodes = mutableListOf<String>()
        val slots = mutableListOf<Int>()
        val report = { issue: JsonUIIssue ->
            slots += testCodes.size
            testCodes += issue.code.rawValue
            issues += issue
        }
        // 実行器ではレンダラが無いので actionNotHandled の報告になる（テストの expect.issues に入れる）。
        val rendererOnly = { testCodes += JsonUIIssue.Code.ACTION_NOT_HANDLED.rawValue }
        val notes = mutableListOf<JsonUIEvaluationNote>()
        val chooser = Chooser(forced)
        val handler = ExploreHandler(chooser, results, onBack = { v ->
            if (returns.size < JsonUIScreenExplorer.MAX_RETURNS) returns.putIfAbsent(v.canonicalJson, v)
        }) { resultWritten += ExploreResults.stateWrites(it.onResult, document.actions) }
        val runner = JsonUIActionRunner(
            store = store,
            actions = document.actions,
            handler = handler,
            fetcher = ExploreFetcher(chooser, requests),
            functions = functions,
            report = report,
            strings = strings,
            // レンダラが受け持つアクションは、走ったものとして続ける（たどる先は画面の外）。
            reload = { JsonUIActionResult.Handled() },
            loadMore = { JsonUIActionResult.Handled() },
            scroll = {
                rendererOnly()
                JsonUIActionResult.Handled()
            },
            focus = {
                rendererOnly()
                true
            },
            swipe = { _, _ ->
                rendererOnly()
                JsonUIActionResult.Handled()
            },
        )
        runner.probe = JsonUIEvaluationProbe { notes += it }
        when {
            op.source != null -> op.value?.let { store.setData(it, op.source) }
            op.deck != null -> {
                op.deck.issues.forEach(report)
                val bindAt = "${op.at}.props.bind"
                val written = try {
                    if (op.bind != null) op.value?.let { store.set(it, op.bind) }
                    true
                } catch (e: JsonPathException) {
                    report(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, bindAt, "cannot write the swipeCards index: ${e.message}"))
                    false
                } catch (e: JsonUIStoreException) {
                    report(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, bindAt, "cannot write the swipeCards index: ${e.message}"))
                    false
                }
                if (written) op.list?.let { runner.run(it, "${op.at}.${op.event}", op.locals) }
            }
            op.bind != null -> {
                val at = op.at
                val bindAt = if (op.entry != null) "$at.props.bind" else "$at.bind"
                val written = try {
                    op.value?.let { store.set(it, op.bind) }
                    true
                } catch (e: JsonPathException) {
                    report(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, bindAt, "cannot write the input: ${e.message}"))
                    false
                } catch (e: JsonUIStoreException) {
                    // 描画の入力欄と同じく、書けないパス（途中が配列・文字列など）には書かずに報告して続ける。
                    report(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, bindAt, "cannot write the input: ${e.message}"))
                    false
                }
                if (written) op.list?.let { runner.run(it, "$at.onChange", op.locals) }
            }
            else -> op.list?.let { runner.run(it, "${op.at}.${op.event}", op.locals) }
        }
        // 開いた画面が返した値で onResult を走らせる（画面のユニットテストの実行器と同じ順・場所・上限。#1483）。
        var delivered = 0
        while (++delivered <= MAX_RESULTS_PER_STEP) {
            val (onResult, result) = handler.delivered.removeFirstOrNull() ?: break
            runner.run(onResult, "onResult", mapOf("result" to result))
        }
        val overflow = handler.delivered.isNotEmpty()
        // bind の無い swipeCards は、払った数を探索の状態に持つ（次の手はその次のカードを払う）。
        val decks = LinkedHashMap(snapshot[DECKS]?.objectValue.orEmpty())
        if (op.deck != null && !op.deck.bound && op.entry != null) op.value?.let { decks[op.entry.location] = it }
        val after = store.value(ROOT)
        val next = if (decks.isEmpty()) after else JsonValue.Object(after.objectValue.orEmpty() + (DECKS to JsonValue.Object(decks)))
        return StepOutcome(next, chooser.made, issues, notes, testCodes, slots, overflow)
    }

    /** たどり着いた状態で、出ているノードの visible・props を評価して、報告と黙って null にしたものを集める。 */
    private fun inspect(snapshot: JsonValue, path: List<Trace>) {
        val issues = mutableListOf<JsonUIIssue>()
        val notes = mutableListOf<JsonUIEvaluationNote>()
        val scope = restore(snapshot).scope(functions, strings = strings).probing { notes += it }
        for (entry in nodes) {
            val locals = entry.locals(scope, report = { issues += it }) ?: continue
            entry.node.propsBinding.evaluate(scope.adding(locals)) { issues += it }
        }
        for (issue in issues) addIssue(issue, path, snapshot, stepIssueAt = null)
        addNotes(notes, path, snapshot)
        val plain = restore(snapshot).scope(functions, strings = strings)
        for (group in groups) {
            val parentLocals = group.parent.locals(plain) ?: continue
            val here = if (parentLocals.isEmpty()) plain else plain.adding(parentLocals)
            val shown = BooleanArray(group.members.size) { i -> group.members[i].second.node.visible?.evaluate(here, null)?.isTruthy != false }
            if (shown.count { it } >= 2) group.samples[group.rows.size] = path to snapshot
            group.rows += shown
        }
    }

    /**
     * たどった状態の上で、出し分けている兄弟が 2 つ以上同時に出たものを出す。check-screens の出し分けの検査にならい、たどった
     * どの状態でも一緒に出る・一緒に消える兄弟は 1 つのかたまりにし、いつも出るかたまりは外す。残りのかたまりの全部が出るのは
     * 「すべて」の選択（絞り込みの「すべて」など）とみなして数えない。
     */
    private fun overlaps() {
        for (group in groups) {
            val units = group.members.indices
                .groupBy { i -> group.rows.joinToString("") { if (it[i]) "1" else "0" } }
                .values.filter { members -> !group.rows.all { row -> row[members.first()] } }
            if (units.size < 2) continue
            for ((row, sample) in group.samples) {
                val shown = units.filter { group.rows[row][it.first()] }
                if (shown.size < 2 || shown.size == units.size) continue
                val indices = shown.flatten().sorted().map { group.members[it] }
                val code = indices.joinToString(",") { it.first.toString() }
                val message = "shown together: ${indices.joinToString { it.second.node.id ?: it.second.location }}"
                val (path, snapshot) = sample
                val at = "${group.parent.location}.children"
                add(JsonUIScreenExploreFinding(JsonUIScreenExploreFinding.Kind.VISIBLE_OVERLAP, code, at, message, path.map { it.step() }, testFor(path, snapshot, Check(JsonUIScreenExploreFinding.Kind.VISIBLE_OVERLAP, code, at))))
            }
        }
    }

    /** 文字・数・日付の入力から書かれた `state` の 1 段目のキー（`state.recent`）。少数の候補でしか試していない値。 */
    private val freeWritten = HashSet<String>()

    /**
     * たどった `navigate` の `onResult` の中の `setState` が書く `state` の 1 段目のキー（`state.coupon`）。開いた画面が返す値は
     * `results` の見本（無ければ走らせない）でしか試さないので、ここで出し分けるノードは `neverOperable` を確かめられない。
     */
    private val resultWritten = HashSet<String>()

    /** [before] から [after] で変わった `state` の 1 段目のキーを [freeWritten] に足す。 */
    private fun taint(before: JsonValue, after: JsonValue) {
        val old = before["state"]?.objectValue.orEmpty()
        val new = after["state"]?.objectValue.orEmpty()
        for (key in old.keys + new.keys) {
            val a = old[key]
            val b = new[key]
            if (a == null || b == null || !a.strictlyEquals(b)) freeWritten += "state.$key"
        }
    }

    /** どれかのデータソースが読み込み中か。 */
    private fun isLoading(snapshot: JsonValue): Boolean =
        snapshot["data"]?.objectValue.orEmpty().values.any { it["status"]?.stringValue == "loading" }

    /** 人が押す・入れるノードか（`neverOperable` で見るもの：`onTap`・`onLongPress`・`onSubmit` を持つか、入力部品）。 */
    private fun isTappable(node: JsonUINode): Boolean =
        node.type in ExploreInputs.INPUT_TYPES || USER_EVENTS.any { it in node.events && !(node.menu.isNotEmpty() && it != "onSubmit") }

    /**
     * 押せるものに数えるノードか（`deadEnd` で見るもの：[isTappable] に、メニュー・地図のピン・払える `swipeCards` を足す）。
     * `swipeCards` は払う向きのイベントを持つかでなく、今払える（[canSwipe]：残りのカードがあり、払う手がある）かで数える。
     */
    private fun isUserOperable(node: JsonUINode, canSwipe: Boolean): Boolean =
        isTappable(node) || node.menu.isNotEmpty() || canSwipe ||
            OTHER_USER_EVENTS.any { it in node.events && !(node.type == "swipeCards" && it in SWIPE_EVENTS) }

    /** `props.disabled` を定数の `true` で書いた（押せないことを見せる見本など、わざと押せなくした）ノードか。 */
    private fun isFixedDisabled(node: JsonUINode): Boolean =
        constantProp(node, "disabled") == JsonValue.Bool(true)

    /**
     * 自分か先祖の `visible`・自分の `disabled`・囲む `async` の `source`（描くスロットを決める）・囲む `panel` の `bind` の先が、
     * たどらない値（`env`・成功の値の候補が無いデータソース）を読むか。`bind` が定数の文字でない `panel` の中も確かめない。
     */
    private fun readsUnexplored(entry: ExploreNode): Boolean {
        val disabled = (entry.node.propsBinding as? JsonUIBinding.Object)?.fields?.get("disabled")
        val sources = entry.path.dropLast(1).filter { it.type == "async" }.mapNotNull { node -> node.fields["source"]?.stringValue?.let { "data.$it" } }
        val enclosingPanels = entry.path.dropLast(1).filter { it.type == "panel" }
        // bind が式（部品の args を通すものなど）の panel は、開く値をたどれたか決められないので確かめない。
        if (enclosingPanels.any { constantProp(it, "bind")?.stringValue == null }) return true
        val panels = enclosingPanels.mapNotNull { node -> constantProp(node, "bind")?.stringValue?.let { "state.$it" } }
        val paths = (entry.path.mapNotNull { it.visible } + listOfNotNull(disabled)).flatMap { it.readPaths() } + sources + panels
        val unexplored = dataCandidates.filter { it.second.isEmpty() }.map { "data.${it.first}" } + "env" + freeInputs + freeWritten + resultWritten
        // 式が入力の書く先そのもの・その中を読むか、書く先を中に持つ親を読む（`isEmpty(state.filter)` と bind `filter.text`）。
        return paths.any { p -> unexplored.any { p == it || p.startsWith("$it.") || p.startsWith("$it[") || it.startsWith("$p.") } }
    }

    /**
     * 入れる値を少数の候補でしか試さない入力（文字・数・日付。`textField`・`slider`・`datePicker`・`calendar` と検索欄）が書く
     * `state` のパス。ここで出し分けるノードは、候補に無い値でだけ出ることがあるので `neverOperable` を確かめられない。
     */
    private val freeInputs: List<String> = nodes.filter { it.node.type in FREE_INPUT_TYPES }.mapNotNull { entry ->
        constantProp(entry.node, "bind")?.stringValue?.let { "state.$it" }
    } + listOfNotNull(document.navigation?.search?.bind?.let { bind -> bind.toString().takeIf { it.isNotEmpty() } })

    /**
     * [stepIssueAt] は手の実行で出た報告（画面のテストの実行器も報告する）の、手順の [Trace.testCodes] を並べた中の位置。
     * `null` は描くときの評価で出た報告。
     */
    private fun addIssue(issue: JsonUIIssue, path: List<Trace>, end: JsonValue, stepIssueAt: Int?) = add(
        JsonUIScreenExploreFinding(
            JsonUIScreenExploreFinding.Kind.ISSUE,
            issue.code.rawValue,
            issue.location,
            issue.message,
            path.map { it.step() },
            testFor(path, end, Check(JsonUIScreenExploreFinding.Kind.ISSUE, issue.code.rawValue, issue.location, stepIssueAt)),
        ),
    )

    /**
     * 1 回の評価の印を足す。比べた文字は UTF-16 の順に足す（props・params の中の式を評価する順は実装で違う。Swift の辞書は
     * 順を持たない）ので、候補の順・上限で残るものが両実装で同じになる。
     */
    private fun addNotes(notes: List<JsonUIEvaluationNote>, path: List<Trace>, end: JsonValue) {
        val (texts, others) = notes.partition { it.kind == JsonUIEvaluationNote.Kind.COMPARED_TEXT }
        for (note in texts.sortedBy { it.detail } + others) addNote(note, path, end)
    }

    private fun addNote(note: JsonUIEvaluationNote, path: List<Trace>, end: JsonValue) {
        val kind = when (note.kind) {
            JsonUIEvaluationNote.Kind.COMPARED_TEXT -> {
                if (compared.size < ExploreInputs.MAX_COMPARED && note.detail.codePointCount(0, note.detail.length) <= ExploreInputs.MAX_COMPARED_LENGTH) compared += note.detail
                return
            }
            JsonUIEvaluationNote.Kind.UNDEFINED_READ -> {
                // visible・if の条件・disabled の式がパス 1 つだけなら「あれば出す」の書き方なので、無いキーを数えない。
                if (note.wholePath && isTruthyPlace(note.location)) return
                if (isProvided(note.detail)) return
                JsonUIScreenExploreFinding.Kind.UNDEFINED_READ
            }
            JsonUIEvaluationNote.Kind.TYPE_MISMATCH -> JsonUIScreenExploreFinding.Kind.TYPE_MISMATCH
        }
        val message = "${note.message} (${'$'}{${note.source}})"
        val test = testFor(path, end, Check(kind, note.detail, note.location))
        add(JsonUIScreenExploreFinding(kind, note.detail, note.location, message, path.map { it.step() }, test))
    }

    /**
     * 画面の外が入れるキーか：`env` の 1 段目（`env.now`・`env.route` などはアプリ・端末が入れる）と、レンダラがスクロールの様子を
     * 書く `state.<scrollState の名前>`（とその中）。
     */
    private fun isProvided(path: String): Boolean {
        val segments = path.split('.', '[')
        if (segments.size == 2 && segments[0] == "env") return true
        return segments.size >= 2 && segments[0] == "state" && segments[1] in scrollStates
    }

    /** ノードの `visible`・アクションの `condition`（props の中は除く）か、ノードの `props.disabled` の場所か。 */
    private fun isTruthyPlace(location: String): Boolean {
        if (location.endsWith(".props.disabled")) return true
        val last = location.substringAfterLast('.')
        return (last == "visible" || last == "condition") && ".props." !in location
    }

    private fun add(finding: JsonUIScreenExploreFinding) {
        val key = "${finding.kind.rawValue}\u0000${finding.code}\u0000${finding.location}"
        if (key !in findings) findings[key] = finding
    }

    /**
     * 見つけたもの（テストの `name` と確かめ）。[stepIssueAt] は手の実行で出た報告の、手順の [Trace.testCodes] を並べた中の位置
     * （実行器も報告するので `expect.issues` で確かめられる）。
     */
    private class Check(val kind: JsonUIScreenExploreFinding.Kind, val code: String, val location: String, val stepIssueAt: Int? = null)

    /** 手順を画面のユニットテストに書き直す。書けなければ `null`。 */
    private fun testFor(path: List<Trace>, end: JsonValue, check: Check): JsonValue? {
        val steps = mutableListOf<JsonValue>()
        val actions = LinkedHashMap<String, JsonValue>()
        val fetch = mutableListOf<JsonValue>()
        // navigate の返事は呼ばれた順の列（開いた画面が返した値。結果なしは handled: null）。
        val navigate = mutableListOf<JsonValue>()
        for (trace in path) {
            val op = trace.op
            if (trace.overflow) return null
            if (op.source != null) {
                steps += obj("data" to obj(op.source to (op.value ?: JsonValue.Null)))
                continue
            }
            val id = op.entry?.let { testIds[it.location] } ?: return null
            val pick = op.pick?.let { JsonValue.Number(it.toDouble()) }
            steps += when {
                op.deck != null ->
                    obj("swipe" to obj("id" to JsonValue.Str(id), "direction" to JsonValue.Str(if (op.event == "onSwipeLeft") "left" else "right")))
                op.side != null && pick != null ->
                    obj("swipeAction" to obj("id" to JsonValue.Str(id), "side" to JsonValue.Str(op.side), "item" to pick))
                pick != null -> obj("menu" to obj("id" to JsonValue.Str(id), "item" to pick))
                op.event == INPUT -> obj("input" to obj("id" to JsonValue.Str(id), "value" to (op.value ?: JsonValue.Null)))
                op.event == "onTap" -> obj("tap" to JsonValue.Str(id))
                else -> obj("event" to obj("id" to JsonValue.Str(id), "name" to JsonValue.Str(op.event)))
            }
            for (choice in trace.choices) {
                when (choice.kind) {
                    Choice.Kind.FETCH -> fetch += choice.fetchAnswer()
                    Choice.Kind.NAVIGATE -> navigate += choice.answer()
                    else -> {
                        val answer = choice.answer()
                        val existing = actions[choice.key]
                        if (existing != null && existing != answer) return null
                        actions[choice.key] = answer
                    }
                }
            }
        }
        val start = LinkedHashMap<String, JsonValue>()
        for (key in listOf("state", "data", "env")) given?.get(key)?.let { start[key] = it }
        // 後ろの結果なしは書かない（列が尽きたら書かなかったときと同じ）。
        while (navigate.lastOrNull()?.get("handled") == JsonValue.Null) navigate.removeAt(navigate.lastIndex)
        if (navigate.isNotEmpty()) actions["navigate"] = JsonValue.Array(navigate)
        if (actions.isNotEmpty()) start["actions"] = JsonValue.Object(actions)
        if (fetch.isNotEmpty()) start["fetch"] = JsonValue.Array(fetch)
        val test = LinkedHashMap<String, JsonValue>()
        test["name"] = JsonValue.Str(testName(check))
        if (start.isNotEmpty()) test["given"] = JsonValue.Object(start)
        // 手順を終えた後の state を確かめる（返事の選び方を書き違えて別の枝に進んだら、テストが落ちる）。
        val expect = linkedMapOf("state" to (end["state"] ?: JsonValue.Object(emptyMap())))
        // 手の実行で出た報告は、実行器が手順で報告する列からその 1 つを除いたものを確かめる（直す前の画面では落ち、直せば通る）。
        if (check.stepIssueAt != null) {
            val reported = path.flatMap { it.testCodes }.toMutableList()
            if (check.stepIssueAt in reported.indices) reported.removeAt(check.stepIssueAt)
            expect["issues"] = JsonValue.Array(reported.map { JsonValue.Str(it) })
        }
        steps += obj("expect" to JsonValue.Object(expect))
        test["steps"] = JsonValue.Array(steps)
        return JsonValue.Object(test)
    }

    /**
     * テストの `name`：何を見つけたかと、このテストが何を確かめるか。報告（手の実行で出たもの）だけは `expect.issues` で確かめ、
     * ほかは実行器が見ない（評価は黙って `null`）ので、直した後の様子を書き足すよう書く。
     */
    private fun testName(check: Check): String = when (check.kind) {
        JsonUIScreenExploreFinding.Kind.ISSUE -> if (check.stepIssueAt != null) {
            "報告 ${check.code}（${check.location}）が出ないこと"
        } else {
            "報告 ${check.code}（${check.location}）は描くときの評価で出るので確かめない。直した後の表示を expect に足す"
        }
        JsonUIScreenExploreFinding.Kind.UNDEFINED_READ -> "${check.code} を読む（${check.location}）のは確かめない。直した後の表示を expect に足す"
        JsonUIScreenExploreFinding.Kind.TYPE_MISMATCH -> "型の合わない ${check.code}（${check.location}）は確かめない。直した後の表示を expect に足す"
        JsonUIScreenExploreFinding.Kind.DEAD_END -> "この手順の後に押せるものが無くなる。押せるはずのノードを expect の visible・enabled に足す"
        JsonUIScreenExploreFinding.Kind.VISIBLE_OVERLAP -> "${check.location} の子 ${check.code} が同時に出る。出ないはずの子を expect の hidden に足す"
        JsonUIScreenExploreFinding.Kind.NEVER_OPERABLE -> "${check.kind.rawValue} ${check.code}（${check.location}）"
    }

    private companion object {
        val ROOT = JsonPath(emptyList())

        /** 人が起こすイベント（`neverOperable` で見る）。 */
        val USER_EVENTS = listOf("onTap", "onLongPress", "onSubmit")

        /** 候補を少数しか試さない入力部品（[freeInputs]）。 */
        val FREE_INPUT_TYPES = setOf("textField", "slider", "datePicker", "calendar")

        /** 押せるものに数える、ほかの人が起こすイベント（`deadEnd` で見る）。 */
        val OTHER_USER_EVENTS = listOf("onSwipeLeft", "onSwipeRight", "onPinTap", "onRowTap")

        /** swipeCards を払う向きのイベント（左 → 右）。 */
        val SWIPE_EVENTS = listOf("onSwipeLeft", "onSwipeRight")

        /** 入力の手・データの応答の手の `event`。 */
        const val INPUT = "input"
        const val DATA = "data"

        /** 末尾の項目の番号（画面のユニットテストの実行器が `id[番号]` と読む形）。 */
        val INDEX_SUFFIX = Regex("""\[(0|[1-9][0-9]*)]$""")

        /** 探索の状態（Store の値）に足す、`bind` の無い `swipeCards` の場所 → 払った数。Store には戻さない。 */
        const val DECKS = "explore.decks"

        /** 1 つの手の後に走らせる `onResult` の数の上限（画面のユニットテストの実行器と同じ）。 */
        const val MAX_RESULTS_PER_STEP = 16

        /** ナビゲーションのバーの検索欄の場所。 */
        const val SEARCH = "navigation.search"
    }
}

/** 探索で失敗の返事に使う文言。 */
internal const val FAILURE = "explore"

/** 失敗の見本の無いときの失敗（`{"message": "explore", "data": null}`）。 */
internal val DEFAULT_FAILURE: JsonValue = JsonValue.Object(linkedMapOf("message" to JsonValue.Str(FAILURE), "data" to JsonValue.Null))

internal fun obj(vararg pairs: Pair<String, JsonValue>): JsonValue = JsonValue.Object(linkedMapOf(*pairs))

/** ノードの `props` の [key] が定数ならその値（`props` が全部定数なら 1 つの定数にまとまっている）。式なら `null`。 */
private fun constantProp(node: JsonUINode, key: String): JsonValue? = when (val props = node.propsBinding) {
    is JsonUIBinding.Constant -> props.value[key]
    is JsonUIBinding.Object -> (props.fields[key] as? JsonUIBinding.Constant)?.value
    else -> null
}

/**
 * 木の中のノード 1 つ。[path] はルートから自分まで（自分を含む）、[viaTemplate] は [path] の各ノードが親の `template`・`sectionHeader` か。
 * 項目の中のノードは、親の `items` の 1 件目を `item`（`index` は 0）として評価する（0 件なら出ていない）。
 */
internal class ExploreNode(
    val node: JsonUINode,
    val location: String,
    val path: List<JsonUINode>,
    val viaTemplate: List<Boolean>,
    /** 道のノードごとの、親のどのスロットに入っているか（子・本文なら `null`）。`async` のスロットを選ぶのに使う。 */
    val slotKeys: List<String?>,
) {
    val inTemplate: Boolean get() = viaTemplate.any { it }

    /** 囲む `template` の段の数（`sectionHeader` は数えない）。 */
    val templateDepth: Int get() = location.split('.').count { it == "template" }

    /** `sectionHeader` の中か。 */
    val inSectionHeader: Boolean get() = location.split('.').any { it == "sectionHeader" }

    /** 囲む部品の使う側の `id`（`id` の無い使う側は飛ばす）と自分の `id` を `/` でつないだ名前。部品の中でなければ `null`。 */
    val scopedId: String? get() {
        val id = node.id ?: return null
        val uses = path.dropLast(1).filter { it.componentArgs != null }.mapNotNull { it.id }
        return if (uses.isEmpty()) null else (uses + id).joinToString("/")
    }

    /**
     * 出ていれば一時スコープ（部品の `args`・項目の `item`・`index`）を、どこかの visible が偽・項目が 0 件なら `null`。
     * [upTo] は道の先頭から何個のノードまで見るか（行の持ち主の `list` のスコープを取るときは行の手前まで）、[ownArgs] が偽なら
     * 自分（部品を使うノード）の `args` は入れない（使う側に書いた `swipeActions` は使う側のスコープで実行する）。
     */
    fun locals(
        scope: JsonUIScope,
        report: ((JsonUIIssue) -> Unit)? = null,
        ownArgs: Boolean = true,
        upTo: Int = path.size,
    ): Map<String, JsonValue>? {
        var locals = emptyMap<String, JsonValue>()
        for ((i, n) in path.take(upTo).withIndex()) {
            if (viaTemplate[i]) {
                val owner = path[i - 1]
                val here = if (locals.isEmpty()) scope else scope.adding(locals)
                val items = owner.propsBinding.evaluate(here, null)["items"]?.arrayValue
                val first = items?.firstOrNull() ?: return null
                locals = locals + mapOf("item" to first, "index" to JsonValue.Number(0.0))
            }
            // async の中は、今の data.<source> で描くスロット（14.2 節）の中だけが出ている（#1503）。
            if (i > 0 && path[i - 1].type == "async") {
                val drawn = asyncSlot(path[i - 1], scope)
                if (drawn != null && slotKeys[i] != drawn) return null
            }
            val here = if (locals.isEmpty()) scope else scope.adding(locals)
            // panel の中身は bind が true の間だけ描く（13 節。null・bool 以外は閉じている。#1534）。
            // bind は部品の args も足したスコープで評価する（レンダラ・画面のテストと同じ）。
            if (i > 0 && path[i - 1].type == "panel" && slotKeys[i] == null && !panelOpen(path[i - 1], here)) return null
            if (n.visible?.evaluate(here, report)?.isTruthy == false) return null
            if (ownArgs || i < path.size - 1) n.componentArgs?.let { locals = it.locals(here, report) }
        }
        return locals
    }

    companion object {
        /** 壊れた入力でも止まる深さ（[JsonUIScreenTest] と同じ）。 */
        const val MAX_DEPTH = 512

        /**
         * `async` が今描くスロットの名前（`JsonUIAsyncPhase.of`）。`source` が画面の `data` の名前でない（ノードの `data` はたどらない）
         * ときは決めない（`null`。どのスロットも出ているものとして見る）。
         */
        fun asyncSlot(node: JsonUINode, scope: JsonUIScope): String? {
            val source = node.fields["source"]?.stringValue ?: return null
            val data = scope.values["data"] as? JsonValue.Object ?: return null
            if (source !in data.fields) return null
            return JsonUIAsyncPhase.of(data.fields[source]).rawValue
        }

        /** `panel` が開いているか（[scope] で評価した props の `bind` の先の `state` が `true`）。 */
        fun panelOpen(node: JsonUINode, scope: JsonUIScope): Boolean {
            val bind = node.propsBinding.evaluate(scope, null)["bind"]?.stringValue?.let(::parseStatePath) ?: return false
            return scope.values[JsonUIStore.STATE_SCOPE]?.valueAt(bind) == JsonValue.Bool(true)
        }

        fun collect(root: JsonUINode): List<ExploreNode> {
            val out = mutableListOf<ExploreNode>()
            fun visit(node: JsonUINode, location: String, ancestors: List<JsonUINode>, via: List<Boolean>, slots: List<String?>, depth: Int) {
                if (depth > MAX_DEPTH) return
                val path = ancestors + node
                out += ExploreNode(node, location, path, via, slots)
                node.children.forEachIndexed { i, child -> visit(child, "$location.children.$i", path, via + false, slots + null, depth + 1) }
                // sectionHeader も、かたまりの先頭の項目の item で描くので、項目の中として 1 件目で評価する。
                for ((key, slot) in node.slots) visit(slot, "$location.$key", path, via + (key == "template" || key == "sectionHeader"), slots + key, depth + 1)
            }
            visit(root, "body", emptyList(), listOf(false), listOf(null), 0)
            return out
        }
    }
}
