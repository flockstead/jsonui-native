package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonPathException
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonUIStore
import io.github.flockstead.jsonui.core.JsonUIStoreException
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.action.JsonUIActionRunner
import io.github.flockstead.jsonui.core.action.JsonUIChainActivity
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.action.JsonUIEndReachedGate
import io.github.flockstead.jsonui.core.action.JsonUIEventGate
import io.github.flockstead.jsonui.core.component.JsonUIListEntryCache
import io.github.flockstead.jsonui.core.data.JsonUIDataScope
import io.github.flockstead.jsonui.core.data.JsonUIDataSources
import io.github.flockstead.jsonui.core.document.JsonUIActionList
import io.github.flockstead.jsonui.core.document.JsonUIDataSource
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUIExpiry
import io.github.flockstead.jsonui.core.document.JsonUINowClock
import io.github.flockstead.jsonui.core.document.JsonUIStateReads
import io.github.flockstead.jsonui.core.expression.JsonUIFunctions
import io.github.flockstead.jsonui.core.expression.JsonUIStrings
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * 1 画面の Store と、イベントの実行を持つ。Compose の再コンポーズの仕組みはこの型の中に閉じ込める（設計 10.3 節）。
 *
 * - `env` が変わったら、変わったすぐ下のキーを読むノード（[JsonUINode.envReads]）の合図（[envRevisions]）だけを進める（アプリが
 *   ログイン状態などを変えるたびに、大きな画面をまるごと評価し直さない。仕様 2.2 節）。`env` の `now` だけが変わったときは
 *   [nowRevision] だけを進め、`env.now` を読むノード（[JsonUINode.readsNow]）だけが描き直す（カウントダウンのある大きな画面を、
 *   毎秒まるごと評価し直さない。仕様 5.4 節）。`env` がオブジェクトでなくなったときは [revision] を進め、画面ごと描き直す（SwiftUI と同じ）。`state` が変わったときは、変わったすぐ下のキーを読むノード（[JsonUINode.stateReads]）
 *   の合図（[stateRevisions]）だけを進める（スクロールの様子・絞り込みを書くたびに、大きな画面をまるごと評価し直さない。
 *   仕様 2.2 節）。`state` がオブジェクトでなくなったときは画面ごと描き直す。画面の `data` も同じく、変わったデータソースの名前を
 *   読むノード（[JsonUINode.dataReads]）の合図（[dataRevisions]）だけを進める（取得のたび・`append` の流し込みのたびに、大きな画面を
 *   まるごと評価し直さない）。ノードの `data`（nodeData）も、変わったデータソースの名前（持ち主をまたいで合わせる）の合図を進める。
 * - 購読は [observe] を呼んだコルーチン（`JsonUIView` の `LaunchedEffect`）の間だけ張る。
 * - 画面の式が `env.now` を読むなら（[JsonUIDocument.readsNow]）、[tickNow] を呼んでいる間（画面が出ていてアプリが前面にいる間）、
 *   `env.now` を秒の切れ目ごとに進める（[JsonUINowClock]。仕様 5.4 節）。アプリが `env` に `now` を入れていれば進めない。
 * - 画面の `data` のデータソースを持つ。作ったとき（初めて描くとき）に取得前の値（`initial`）を書き、[observe] の間だけ読む
 *   （始まるたびに `start`、終わったら `stop`。回転で外れたときは止めない。仕様 11 節）。データソースはいつも今の
 *   [services] の fetcher・文言の表・報告先を呼ぶ。式から呼べる関数は、作ったときのものを回転をまたいで使い続ける。
 * - 実行中のアクション列とタイマーはモデルの子のスコープで走らせ、[dispose]（別のドキュメントに替わった・
 *   保存されずにコンポジションから外れた・画面の履歴から外れた。[JsonUIModelHolder]）で取り消す。
 * - 列はコンポジションの外（フレームクロックの無いスコープ）で走る。アプリのハンドラでアニメーションをするときは、
 *   アプリのスコープで行う。
 *
 * どのメソッドもメインスレッド（[scope] のディスパッチャ）から呼ぶ。
 */
internal class JsonUIScreenModel(
    val document: JsonUIDocument,
    env: JsonValue,
    parent: CoroutineScope,
    /** プロセスの作り直しの後に戻す `state`（仕様 2.1 節）。`null` なら文書の初めの `state`。 */
    restoredState: JsonValue? = null,
    /** データソースの `request` を評価する関数（作ったときのものを使い続ける）。 */
    private val functions: JsonUIFunctions = JsonUIFunctions(),
    /** 作ったときのデータソースのためのアプリの設定。 */
    services: JsonUIDataServices = JsonUIDataServices(),
) {
    /** 画面を閉じても取り消さない列（`onDisappear`。仕様 1.1 節）。閉じた画面の計測（`track`）を最後まで送るため。 */
    private val lastingScope = CoroutineScope(parent.coroutineContext.minusKey(Job) + SupervisorJob())

    /** この画面の列とタイマー。[dispose] で取り消す。1 本が失敗しても、ほかの列は止めない。 */
    private val job = SupervisorJob(parent.coroutineContext[Job])
    private val scope = CoroutineScope(parent.coroutineContext + job)

    /** アプリが渡した `env`（`env.now` を足す前）。 */
    private var appEnv: JsonValue = env

    // 最初の描画から env.now が見えるよう、作るときに入れる。
    val store: JsonUIStore = JsonUIStore(restoredState ?: document.state, JsonUINowClock.env(env, document.readsNow, wallClock()))

    /** 列が呼ぶアプリのハンドラ。描くたびに今のものに差し替える（回転の後も続く列が、前の画面のハンドラを呼ばない）。 */
    val handler: JsonUICurrentHandler = JsonUICurrentHandler()

    /** `list`・`grid`・`pager` の項目を、`items`・`key` が変わらない間使い回す表（仕様 14.1 節）。 */
    val listEntries: JsonUIListEntryCache = JsonUIListEntryCache()

    /**
     * `appear` の動きを済ませたノード（[io.github.flockstead.jsonui.core.data.JsonUIDataScope.owner] の名前）。同じ画面では一度動いたら
     * 繰り返さない（遅延描画の項目を作り直しても動かさない。仕様 1.1 節「出現の動き」）。描くのは主スレッドだけなので、読み書きもそこだけ。
     */
    val appeared: MutableSet<String> = mutableSetOf()

    /** `scrollTo` が動かせる、画面の中の並び（仕様 9 節）。並びは描いている間だけ入る。回転の後も続く列が、作り直した画面の並びを引く。 */
    val scrollTargets: JsonUIScrollTargets = JsonUIScrollTargets()

    /** `swipeCard` で払える、画面の重ねたカード。 */
    val swipeTargets: JsonUISwipeTargets = JsonUISwipeTargets()

    /** `focus` アクションで選べる、画面に描いている `textField`（仕様 9 節）。欄は描いている間だけ載る。 */
    val focusTargets: JsonUIFocusTargets = JsonUIFocusTargets()

    /** 画面の中の `video` のどれを再生するか（仕様 13 節「動画の再生」）。 */
    val videos: JsonUIVideoCoordinator = JsonUIVideoCoordinator()

    /** 列と入力欄の `state` への書き込み（キーはゲートのキー）。入力欄が変換中に値を合わせるかを決めるのに使う（仕様 13.1 節）。 */
    val activity: JsonUIChainActivity = JsonUIChainActivity()

    /**
     * データソースが呼ぶアプリの fetcher・文言の表・報告先。描くたびに今のものに差し替える。ViewModel に残るので、
     * Activity に結び付きうるほかの設定（ハンドラ以外）は持たない。
     */
    var services: JsonUIDataServices = services

    /** データソースの報告。作るのは描画の流れの中なので、次の順番で今の報告先に流す。 */
    private val dataReport: JsonUIIssueReporter = { issue -> scope.launch { this@JsonUIScreenModel.services.issueReporter?.invoke(issue) } }

    /** データソースが引く、今の文言の表。 */
    private val dataStrings = JsonUIStrings { key -> this@JsonUIScreenModel.services.strings.string(key) }

    /** 画面の `data` のデータソース（`data` が無ければ作らない）。 */
    private val dataSources: JsonUIDataSources? = if (document.data.isEmpty()) {
        null
    } else {
        JsonUIDataSources(
            store = store,
            sources = document.data,
            currentFetcher = { this.services.dataFetcher },
            scope = scope,
            functions = functions,
            report = dataReport,
            strings = dataStrings,
        )
    }

    init {
        dataSources?.onReplaced = { name -> dataResets.advance(listOf(name)) }
    }

    /** ノードに書いた `data` のデータソース（持ち主のノードごと。初めて描くときに作り、作り直さない。仕様 11.1 節）。 */
    private val nodeDataSources = HashMap<String, Pair<JsonUIDataSources, Map<String, JsonValue>>>()

    /** 出ているノード（[startNodeData] から [stopNodeData] まで）。 */
    private val shownNodeData = HashSet<String>()

    /** 構成の変更（回転など）で外れたノード。新しいコンポジションで出直さなければ、最初のフレームの後に止める。 */
    private val pausedNodeData = HashSet<String>()

    /** `animation` のあるノードの外枠の大きさの動きの覚え（場所ごと。[jsonUISizeKindAnimation]）。 */
    private val sizeMemories = HashMap<String, JsonUISizeKindMemory>()

    /** [owner] のノードの外枠の大きさの動きの覚え。描き直しや親の並べ方の作り直しをまたいで同じものを返す。 */
    fun sizeMemory(owner: String): JsonUISizeKindMemory = sizeMemories.getOrPut(owner) { JsonUISizeKindMemory() }

    /**
     * 構成の変更で外れた、`onAppear`・`onDisappear` を書いたノードと、その `onDisappear`（無ければ `null`）。新しいコンポジションで
     * 出直したら取り除き（`onAppear` を飛ばす）、出直さなければ最初のフレームの後に `onDisappear` を走らせる（仕様 1.1 節）。
     */
    private val pausedAppearances = LinkedHashMap<String, (() -> Unit)?>()

    /**
     * 描いた画面に出ている Store の値（場所ごと。`state`・`data`・`env`・`nodeData`）。[markDrawn] で覚え、購読が合図を出すたびに
     * その値に置き換える。購読を張るときに比べる（[catchUp]）。
     */
    private var drawn: Map<String, JsonValue>? = null

    /** 描き直しの合図。Composable が読むと、変わったときに再コンポーズされる。 */
    var revision: Int by mutableIntStateOf(0)
        private set

    /** `env` の `now` だけが変わった合図。`env.now` を読むノードだけが読む（[JsonUIRenderContext.refreshing]）。 */
    var nowRevision: Int by mutableIntStateOf(0)
        private set

    /** `env` のキーごとの描き直しの合図。`env` を読むノードだけが読む（[JsonUIRenderContext.refreshing]）。`now` だけが進んだときは進めない（[nowRevision]）。 */
    val envRevisions: JsonUIStateRevisions = JsonUIStateRevisions()

    /** `state` のキーごとの描き直しの合図。`state` を読むノードだけが読む（[JsonUIRenderContext.refreshing]）。 */
    val stateRevisions: JsonUIStateRevisions = JsonUIStateRevisions()

    /** 画面の `data` のキー（データソースの名前）ごとの描き直しの合図。`data` を読むノードだけが読む（[JsonUIRenderContext.refreshing]）。 */
    val dataRevisions: JsonUIStateRevisions = JsonUIStateRevisions()

    /**
     * 画面の `data` のキーごとの、1 ページ目が別の `request` の結果に替わった合図（[JsonUIDataSources.onReplaced]）。
     * その値を読む `list`・`grid` が読み、先頭に戻す（仕様 14.1 節）。
     */
    val dataResets: JsonUIStateRevisions = JsonUIStateRevisions()

    private val gates = HashMap<String, JsonUIEventGate>()

    /** 一覧の末尾の判定（`onEndReached`。キーはイベントのゲートと同じ）。 */
    private val endReachedGates = HashMap<String, JsonUIEndReachedGate>()

    /** 締め切りのイベントの判定の印（ノード・項目ごと。[checkExpiry]）。 */
    private val expiryMarks = HashMap<String, JsonUIExpiry.Mark>()
    private val jobs = HashMap<String, Job>()
    private val reported = HashSet<String>()
    private var parseIssuesReported = false
    private val origin = System.nanoTime()

    /**
     * 画面が出ている間、Store の変化で描き直し、データソースを読む。呼んだコルーチンが取り消されるまで返らない。
     * 取り消されたとき [changingConfigurations] が true なら（回転などでコンポジションを作り直す）、データソースを止めない
     * （iOS では回転で画面は消えないので、取得中の読み込みや待っている `reload` をそのまま続ける）。
     */
    suspend fun observe(changingConfigurations: () -> Boolean = { false }) {
        try {
            observeStore()
        } finally {
            // 画面から外れた（呼んだコルーチンが取り消された）。取得と購読を止める。
            if (!changingConfigurations()) dataSources?.stop()
        }
    }

    private suspend fun observeStore() {
        coroutineScope {
            // UNDISPATCHED で、下の revision を進める前に購読を張り終える。
            launch(start = CoroutineStart.UNDISPATCHED) { observeNodeData() }
            launch(start = CoroutineStart.UNDISPATCHED) { observeData() }
            launch(start = CoroutineStart.UNDISPATCHED) { observeEnv() }
            launch(start = CoroutineStart.UNDISPATCHED) { observeState() }
            // 購読していなかった間（描いてから購読を張るまで）の変化を描く。描いたときの値と比べ、変わった所の合図だけを進める
            // （何も変わっていなければ描き直さない。最初のフレームの直後に画面をまるごと組み立て直さないため）。
            catchUp()
            dataSources?.start()
            // 回転の前に出ていて、新しいコンポジションに出てこなかったノード（リストの外に出た項目など）を止める。
            // 遅延リストの項目は配置の段で描くので、2 フレーム待ってから見る。
            if (pausedNodeData.isNotEmpty() || pausedAppearances.isNotEmpty()) {
                launch {
                    withFrameNanos { }
                    withFrameNanos { }
                    stopPausedNodeData()
                    disappearPaused()
                }
            }
        }
    }

    /**
     * 画面を描いた（[revision] を読んだ）ときの Store の値を覚える。購読を張るときに、ここから変わった所だけを描き直す（[catchUp]）。
     * 描くたびに呼ぶ。下のノードは、これより後に描くので、ここで覚えた値と同じか新しい値で描いている。
     */
    fun markDrawn() {
        drawn = currentObserved()
    }

    private fun currentObserved(): Map<String, JsonValue> = OBSERVED_SCOPES.associateWith { store.value(JsonPath.of(it)) }

    /**
     * 購読が [scope] の合図を出した（画面はこの値を描く）。購読を止めた後に値が戻ったとき、描いた値（[drawn]）が古いままだと
     * 「変わっていない」と取り違えるので、合図を出した値に置き換える。
     */
    private fun signaled(scope: String, value: JsonValue) {
        drawn = drawn?.plus(scope to value)
    }

    /**
     * 描いたときの値（[markDrawn]）から変わった所の合図だけを進める。`state`・画面の `data`・ノードの `data`・`env` は変わったキー（名前）の合図
     * （`env` の `now` だけなら [nowRevision]）、オブジェクトでなくなったら [revision]。描いたときの値が無ければ（まだ描いていない）、念のため画面ごと描き直す。
     */
    private fun catchUp() {
        val now = currentObserved()
        val before = drawn
        // この後は、今の値を描いた（合図を出した）ことになる。
        drawn = now
        if (before == null) {
            revision += 1
            return
        }
        fun same(scope: String): Boolean {
            val a = before[scope] ?: JsonValue.Null
            val b = now[scope] ?: JsonValue.Null
            return a === b || a.strictlyEquals(b)
        }
        if (!same(JsonUIStore.NODE_DATA_SCOPE)) {
            val changed = JsonUIStateReads.changedNodeDataNames(
                before[JsonUIStore.NODE_DATA_SCOPE] ?: JsonValue.Null,
                now[JsonUIStore.NODE_DATA_SCOPE] ?: JsonValue.Null,
            )
            if (changed == null) {
                revision += 1
                return
            }
            dataRevisions.advance(changed)
        }
        if (!same(JsonUIStore.DATA_SCOPE)) {
            val changed = JsonUIStateReads.changedKeys(before[JsonUIStore.DATA_SCOPE] ?: JsonValue.Null, now[JsonUIStore.DATA_SCOPE] ?: JsonValue.Null)
            if (changed == null) {
                revision += 1
                return
            }
            dataRevisions.advance(changed)
        }
        if (!same(JsonUIStore.ENV_SCOPE)) {
            if (!envChanged(before[JsonUIStore.ENV_SCOPE] ?: JsonValue.Null, now[JsonUIStore.ENV_SCOPE] ?: JsonValue.Null)) {
                revision += 1
                return
            }
        }
        if (!same(JsonUIStore.STATE_SCOPE)) {
            val changed = JsonUIStateReads.changedKeys(before[JsonUIStore.STATE_SCOPE] ?: JsonValue.Null, now[JsonUIStore.STATE_SCOPE] ?: JsonValue.Null)
            if (changed != null) stateRevisions.advance(changed) else revision += 1
        }
    }

    /** `loadMore` アクションを、その場所から見える `data` の範囲で引く（`reload` と同じ引き方。仕様 11.2 節）。 */
    suspend fun loadMore(name: String, dataScope: JsonUIDataScope): JsonUIActionResult =
        when (val target = dataScope.target(name)) {
            null -> JsonUIActionResult.NotHandled
            is JsonUIDataScope.Target.Screen -> dataSources?.loadMore(name) ?: JsonUIActionResult.NotHandled
            is JsonUIDataScope.Target.Node -> nodeDataSources[target.owner]?.first?.loadMore(target.name) ?: JsonUIActionResult.NotHandled
        }

    /**
     * 一覧の項目が描かれた。末尾（[edge] が START なら先頭）に近づいたら（[JsonUIEndReachedGate]）
     * `onEndReached`（`onStartReached`）の列を実行する（仕様 14.1 節）。
     */
    fun itemAppeared(
        index: Int,
        count: Int,
        threshold: Int,
        edge: JsonUIEndReachedGate.Edge,
        list: JsonUIActionList,
        location: String,
        gateKey: String,
        locals: Map<String, JsonValue>,
        runner: JsonUIActionRunner,
    ) {
        val gate = endReachedGates[gateKey]?.takeIf { it.threshold == threshold && it.edge == edge }
            ?: JsonUIEndReachedGate(threshold, edge).also { endReachedGates[gateKey] = it }
        if (gate.appeared(index, count)) fireEndReached(list, location, gateKey, locals, runner)
    }

    /**
     * `onEndReached` の列をイベントのゲートに渡す。捨てられたら（前の列がまだ走っている）、末尾の判定に伝えて、
     * 列が終わったときに見直させる。`debounceMs` があれば捨てるのは期限のとき（タイマーの側で伝える）。
     */
    private fun fireEndReached(list: JsonUIActionList, location: String, gateKey: String, locals: Map<String, JsonValue>, runner: JsonUIActionRunner) {
        val gate = gates.getOrPut(gateKey) { JsonUIEventGate(list) }
        val effects = gate.trigger(now())
        if (gate.droppedLast) endReachedGates[gateKey]?.dropped()
        applyEffects(effects, list, location, gateKey, locals, runner)
    }

    /**
     * 締め切りのイベント（`onExpire`。仕様 1.1 節）を今走らせるか。[owner] のノード（項目）の前の判定の印を渡して判定し、
     * 返った印を覚える。印は画面を閉じるまで持つ（隠れて出直しても、同じ締め切りではもう走らない。SwiftUI と同じ）。印は保存しないので、状態を復元して作り直した画面では、過ぎた締め切りでもう一度走る（仕様 1.1 節）。
     */
    fun checkExpiry(owner: String, expiresAt: JsonValue, now: JsonValue, location: String, report: JsonUIIssueReporter?): Boolean {
        val decision = JsonUIExpiry.decide(expiresAt, now, expiryMarks[owner], location, report)
        expiryMarks[owner] = decision.mark
        return decision.fires
    }

    /** 一覧の項目が消えた。 */
    fun itemDisappeared(index: Int, count: Int, gateKey: String) {
        endReachedGates[gateKey]?.disappeared(index, count)
    }

    /** `reload` アクション。画面の `data` に無い名前なら `NotHandled`。 */
    suspend fun reload(name: String): JsonUIActionResult = dataSources?.reload(name) ?: JsonUIActionResult.NotHandled

    /** `reload` アクションを、その場所から見える `data` の範囲（[dataScope]）で引く。見つからない・隠された名前なら `NotHandled`。 */
    suspend fun reload(name: String, dataScope: JsonUIDataScope): JsonUIActionResult =
        when (val target = dataScope.target(name)) {
            null -> JsonUIActionResult.NotHandled
            is JsonUIDataScope.Target.Screen -> reload(name)
            is JsonUIDataScope.Target.Node -> nodeDataSources[target.owner]?.first?.reload(target.name) ?: JsonUIActionResult.NotHandled
        }

    /** 既定のプレースホルダの「もう一度」。[reload] を画面のスコープで走らせ、結果は待たない（失敗はデータソースの `error` に出る）。 */
    fun retry(name: String, dataScope: JsonUIDataScope) {
        scope.launch { reload(name, dataScope) }
    }

    /**
     * [owner] のノードの `data` のデータソースを作り、取得前の値を書く。`request` はそのノードの外側の範囲（[outer]）と
     * 一時スコープ（[locals]）で評価する。報告の場所は `<location>.<名前>`。
     * 同じ [locals] なら 2 回目からは何もしない。項目（`item`・`index`）が替わったら作り直し、出ていればすぐ読む（仕様 11.1 節）。
     * 購読を始めた後に初めて描いたノードは、取得前の値を書いたことで、その名前を読むノードを 1 回描き直す（同じノードでは繰り返さない）。
     */
    fun prepareNodeData(owner: String, sources: Map<String, JsonUIDataSource>, outer: JsonUIDataScope, locals: Map<String, JsonValue>, location: String) {
        if (sources.isEmpty()) return
        val current = nodeDataSources[owner]
        if (current != null) {
            if (JsonValue.Object(current.second).strictlyEquals(JsonValue.Object(locals))) return
            current.first.stop()
        }
        val created = JsonUIDataSources(
            store = store,
            sources = sources,
            currentFetcher = { services.dataFetcher },
            scope = scope,
            functions = functions,
            report = dataReport,
            owner = owner,
            dataScope = outer,
            locals = locals,
            location = location,
            strings = dataStrings,
        )
        nodeDataSources[owner] = created to locals
        if (owner in shownNodeData) created.start()
    }

    /** [owner] のノードが出た。 */
    fun startNodeData(owner: String) {
        pausedNodeData -= owner
        shownNodeData += owner
        nodeDataSources[owner]?.first?.start()
    }

    /** [owner] のノードが消えた（読み終えた結果は残す）。 */
    fun stopNodeData(owner: String) {
        pausedNodeData -= owner
        shownNodeData -= owner
        nodeDataSources[owner]?.first?.stop()
    }

    /** [owner] のノードが構成の変更で外れた。取得は続け、新しいコンポジションで出直さなければ止める。 */
    fun pauseNodeData(owner: String) {
        if (owner in shownNodeData) pausedNodeData += owner
    }

    private fun stopPausedNodeData() {
        for (owner in pausedNodeData.toList()) stopNodeData(owner)
    }

    /** [owner] のノード（`onAppear`・`onDisappear` を書いたもの）が構成の変更で外れた。[disappear] はその `onDisappear`。 */
    fun pauseAppearance(owner: String, disappear: (() -> Unit)?) {
        pausedAppearances[owner] = disappear
    }

    /** [owner] のノードが出た。構成の変更の前から出ていたなら預かりを解いて真（`onAppear` は走らせない）。 */
    fun resumeAppearance(owner: String): Boolean {
        if (!pausedAppearances.containsKey(owner)) return false
        pausedAppearances.remove(owner)
        return true
    }

    /** 作り直しの後に出直さなかったノードの `onDisappear` を走らせる。 */
    private fun disappearPaused() {
        val gone = pausedAppearances.values.toList()
        pausedAppearances.clear()
        gone.forEach { it?.invoke() }
    }

    /**
     * 描画中の報告を受ける関数。同じ報告（`code@location` と説明）は画面ごとに 1 回だけにし、
     * 描画の外（[scope] の次の順番）でアプリの報告先に流す（描画中に呼ぶと、アプリが状態を書き換えられない）。
     */
    fun reporter(forward: JsonUIIssueReporter?): JsonUIIssueReporter? {
        forward ?: return null
        return { issue: JsonUIIssue ->
            if (reported.add("${issue.key}\u0000${issue.message}")) {
                scope.launch { forward(issue) }
            }
        }
    }

    /** パースの問題を報告に流すのは、画面ごとに 1 回だけ。初めて呼んだときだけ true。 */
    fun takeParseIssues(): Boolean {
        val first = !parseIssuesReported
        parseIssuesReported = true
        return first
    }

    /** 実行中の列とタイマーを取り消す。以後の列は始まらない。 */
    fun dispose() {
        // 待っている reload を返してから取り消す（JsonUIDataSources の決まり）。
        dataSources?.stop()
        nodeDataSources.values.forEach { it.first.stop() }
        job.cancel()
        jobs.clear()
    }

    /**
     * `env` が [old] から [new] に変わったときの合図を進める。`now` だけなら [nowRevision]、ほかは変わったキーの合図（`now` も
     * 変わったなら [nowRevision] も。`env.now` を読むノードには、式の外で読むもの（締め切りのイベント）がある）。どちらかが
     * オブジェクトでなければ何もせず `false`（画面ごと描き直す）。SwiftUI と同じ。
     */
    private fun envChanged(old: JsonValue, new: JsonValue): Boolean {
        val change = JsonUIStateReads.envChange(old, new) ?: return false
        envRevisions.advance(change.keys)
        if (change.now) nowRevision += 1
        return true
    }

    /**
     * `env` の変化を見る。時刻だけが進んだなら [nowRevision] を、ほかは変わったキーの合図を、オブジェクトでなくなったら [revision] を
     * 進める（[envChanged]）。最初に届く今の値は、比べる元にするだけ。
     */
    private suspend fun observeEnv() {
        var last: JsonValue? = null
        store.values(JsonPath.of(JsonUIStore.ENV_SCOPE)).collect { env ->
            val previous = last
            last = env
            when {
                previous == null -> return@collect
                !envChanged(previous, env) -> revision += 1
            }
            signaled(JsonUIStore.ENV_SCOPE, env)
        }
    }

    /** 画面の `data` の変化を見る。変わったデータソースの名前を読むノードの合図だけを進める（仕様 2.2 節。[observeState] と同じ）。 */
    private suspend fun observeData() {
        var last: JsonValue? = null
        store.values(JsonPath.of(JsonUIStore.DATA_SCOPE)).collect { data ->
            val previous = last
            last = data
            if (previous == null) return@collect
            val changed = JsonUIStateReads.changedKeys(previous, data)
            if (changed != null) dataRevisions.advance(changed) else revision += 1
            signaled(JsonUIStore.DATA_SCOPE, data)
        }
    }

    /**
     * ノードの `data`（nodeData）の変化を見る。nodeData は式からは見えないが、ノードの data の値の置き場所なので、変わったデータソースの
     * 名前（持ち主をまたいで合わせる）を読むノードの合図だけを進める（仕様 11.1 節。[observeData] と同じ）。最初に届く今の値は、
     * 比べる元にするだけ。
     */
    private suspend fun observeNodeData() {
        var last: JsonValue? = null
        store.values(JsonPath.of(JsonUIStore.NODE_DATA_SCOPE)).collect { nodeData ->
            val previous = last
            last = nodeData
            if (previous == null) return@collect
            val changed = JsonUIStateReads.changedNodeDataNames(previous, nodeData)
            if (changed != null) dataRevisions.advance(changed) else revision += 1
            signaled(JsonUIStore.NODE_DATA_SCOPE, nodeData)
        }
    }

    /**
     * `state` の変化を見る。変わったすぐ下のキーを読むノードの合図（[stateRevisions]）だけを進め、`state` がオブジェクトでなくなった
     * （なくなっていた）ときは [revision] を進める。最初に届く今の値は、比べる元にするだけ。流れは最新の 1 つだけを残すので、
     * 前に届いた値と比べる。
     */
    private suspend fun observeState() {
        var last: JsonValue? = null
        store.values(JsonPath.of(JsonUIStore.STATE_SCOPE)).collect { state ->
            val previous = last
            last = state
            if (previous == null) return@collect
            val changed = JsonUIStateReads.changedKeys(previous, state)
            if (changed != null) stateRevisions.advance(changed) else revision += 1
            signaled(JsonUIStore.STATE_SCOPE, state)
        }
    }

    fun updateEnv(env: JsonValue) {
        appEnv = env
        store.updateEnv(JsonUINowClock.env(env, document.readsNow, wallClock()))
    }

    /**
     * `env.now` を秒の切れ目ごとに進める。呼んだコルーチンが取り消されるまで戻らない（画面が `env.now` を読まなければすぐ戻る）。
     * 始めたときに、止まっていた間の分をすぐに入れる。アプリが `env` に `now` を入れている間は書かない。
     */
    suspend fun tickNow() {
        if (!document.readsNow) return
        var first = true
        while (true) {
            if (JsonUINowClock.ticks(true, appEnv)) {
                // 刻みの値は秒の切れ目にそろえる（起きる遅れで表示の秒が飛ばないように。JsonUINowClock.tick）。始めた直後はそのまま。
                val wall = wallClock()
                val now = if (first) wall else JsonUINowClock.tick(store.value(NOW_PATH), wall)
                store.updateEnv(JsonUINowClock.env(appEnv, true, now))
            }
            first = false
            delay(JsonUINowClock.delay(wallClock()).toLong())
        }
    }

    /**
     * 入力を `bind`（[path]）に書き、その後で `onChange` を実行する（仕様 13.1 節。受け付けるかは呼ぶ前にコアで決める）。
     * [location] はノードの場所。書けなければ `<propsLocation>.bind` に報告し、`onChange` は実行しない。書けたかを返す。
     */
    fun commitInput(
        value: JsonValue,
        path: JsonPath,
        onChange: JsonUIActionList?,
        location: String,
        gateKey: String,
        propsLocation: String,
        locals: Map<String, JsonValue>,
        runner: JsonUIActionRunner,
        report: JsonUIIssueReporter?,
    ): Boolean {
        val failure = try {
            store.set(value, path)
            null
        } catch (e: JsonUIStoreException) {
            e
        } catch (e: JsonPathException) {
            e
        }
        if (failure != null) {
            // bind は state の下のパスに読むので、ふつうは来ない（途中が配列・値のときなど）。来たら報告する（壊れても落ちない）。
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, "$propsLocation.bind", "could not write the input: ${failure.message}"))
            return false
        }
        // 欄の入力は、その欄の onChange と同じキーで残す（自分の入力の流れの書き込み）。
        activity.record(gateKey, path)
        if (onChange == null || onChange.isEmpty) return true
        trigger(onChange, "$location.onChange", gateKey, locals, runner)
        return true
    }

    /**
     * イベント（[location] は `body.children.0.onTap`）が来た。`concurrency`・`debounceMs` に従って実行する。
     * [gateKey] はゲートと実行中の列を見分けるキー（テンプレートの項目ごとに別。[location] は報告の場所）。
     */
    fun trigger(
        list: JsonUIActionList,
        location: String,
        gateKey: String,
        locals: Map<String, JsonValue>,
        runner: JsonUIActionRunner,
    ) {
        val gate = gates.getOrPut(gateKey) { JsonUIEventGate(list) }
        applyEffects(gate.trigger(now()), list, location, gateKey, locals, runner)
    }

    /**
     * 引っ張って更新（`onRefresh`。仕様 14.1 節）。ふつうのイベントと同じゲートで列を実行し、そのゲートが空くまで
     * （実行中の列と debounce の待ちが無くなるまで）待つ。インジケータはこの間出し続ける。実行中にもう一度引っ張っても、
     * `concurrency` に従う（既定の `drop` なら何もせず、今の実行が終わるまで待つ）。
     * 待ちは短い間隔で見に行く（SwiftUI と同じ）。呼んだ側のコルーチンが取り消されたら（画面が閉じた）、またはモデルを破棄したら
     * 待つのをやめる。列は画面のモデルが持つので、呼んだ側が取り消されても続く。
     */
    suspend fun refresh(
        list: JsonUIActionList,
        location: String,
        gateKey: String,
        locals: Map<String, JsonValue>,
        runner: JsonUIActionRunner,
    ) {
        trigger(list, location, gateKey, locals, runner)
        // 破棄したモデルでは列が走らず、ゲートも空かないので、そこで待つのをやめる。
        while (job.isActive && gates[gateKey]?.isBusy == true) delay(REFRESH_POLL_MS)
    }

    /** 今走っている列とタイマーの数（テスト用）。 */
    val runningCount: Int get() = jobs.size

    private fun applyEffects(
        effects: List<JsonUIEventGate.Effect>,
        list: JsonUIActionList,
        location: String,
        key: String,
        locals: Map<String, JsonValue>,
        runner: JsonUIActionRunner,
    ) {
        for (effect in effects) {
            when (effect) {
                is JsonUIEventGate.Effect.Start -> {
                    val name = "$key#${effect.id}"
                    put(name, lasting = outlivesScreen(key)) {
                        // 入力欄が「ほかのアクションが書いた値か」を見分けるため、この列の書き込みをキーで残す（仕様 13.1 節）。
                        withContext(JsonUIChainActivity.Writer(activity, key)) { runner.run(list, location, locals) }
                        jobs.remove(name)
                        gates[key]?.let { applyEffects(it.finished(effect.id), list, location, key, locals, runner) }
                        // 末尾で捨てられた `onEndReached` があれば、まだ末尾が描かれているうちに実行し直す。
                        if (endReachedGates[key]?.idle() == true) fireEndReached(list, location, key, locals, runner)
                    }
                }
                is JsonUIEventGate.Effect.Cancel -> jobs.remove("$key#${effect.id}")?.cancel()
                is JsonUIEventGate.Effect.Schedule -> {
                    val name = "$key#timer"
                    val wait = maxOf(effect.at - now(), 0L)
                    put(name) {
                        delay(wait)
                        jobs.remove(name)
                        val gate = gates.getOrPut(key) { JsonUIEventGate(list) }
                        val effects = gate.tick(now())
                        // `debounceMs` のある `onEndReached` は期限で捨てられる。捨てたら末尾の判定に伝え、列が終わったら見直させる。
                        if (gate.droppedLast) endReachedGates[key]?.dropped()
                        applyEffects(effects, list, location, key, locals, runner)
                    }
                }
            }
        }
    }

    /** [name] で列を走らせる。同じ名前のものがあれば取り消す。表に入れてから始める（すぐ終わっても表に残らない）。 */
    private fun put(name: String, lasting: Boolean = false, body: suspend () -> Unit) {
        val job = (if (lasting) lastingScope else scope).launch(start = CoroutineStart.LAZY) { body() }
        // 捨てた後の画面の列・タイマーは始まらないので、表に残さない。
        if (job.isCancelled) return
        jobs.put(name, job)?.cancel()
        job.start()
    }

    /**
     * 画面を閉じても取り消さない列か（`onDisappear` のゲート。キーの終わりはイベントの名前）。走り出した列だけで、
     * `debounceMs` で待っている間に閉じたものは捨てる。
     */
    private fun outlivesScreen(key: String): Boolean = key.endsWith("#onDisappear")

    /** ゲートに渡す、単調な時計のミリ秒。 */
    private fun now(): Long = (System.nanoTime() - origin) / 1_000_000

    /** 今の時刻（エポックからのミリ秒）。 */
    private fun wallClock(): Double = System.currentTimeMillis().toDouble()
}

/** 画面のデータソースが呼ぶアプリの設定（[JsonUISettings] のうち、データソースが使うものだけ）。 */
internal data class JsonUIDataServices(
    val dataFetcher: JsonUIDataFetcher? = null,
    val strings: JsonUIStrings = JsonUIStrings(),
    val issueReporter: JsonUIIssueReporter? = null,
)

/** 引っ張って更新で、列が終わったかを見に行く間隔（ミリ秒。SwiftUI と同じ）。 */
private const val REFRESH_POLL_MS = 50L

/** [JsonUIScreenModel.markDrawn] が覚え、購読を張るときに比べる Store の場所。 */
private val OBSERVED_SCOPES = listOf(JsonUIStore.STATE_SCOPE, JsonUIStore.DATA_SCOPE, JsonUIStore.ENV_SCOPE, JsonUIStore.NODE_DATA_SCOPE)

/** Store の `env.now`（[JsonUIScreenModel.tickNow] が前の値として読む）。 */
private val NOW_PATH = JsonPath.of(JsonUIStore.ENV_SCOPE, JsonUINowClock.KEY)
