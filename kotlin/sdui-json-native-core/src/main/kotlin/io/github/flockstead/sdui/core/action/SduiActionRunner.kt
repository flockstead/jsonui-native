package io.github.flockstead.sdui.core.action

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonPathException
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.SduiStoreException
import io.github.flockstead.sdui.core.component.SduiSwipeDirection
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiScrollTo
import io.github.flockstead.sdui.core.document.SduiStatePath
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.expression.SduiEvaluationProbe
import io.github.flockstead.sdui.core.expression.SduiFunctions
import io.github.flockstead.sdui.core.expression.SduiStrings
import io.github.flockstead.sdui.core.expression.SduiTemplate
import io.github.flockstead.sdui.core.setting
import io.github.flockstead.sdui.core.valueAt
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlin.math.floor

/**
 * アクション列を実行した結果。
 *
 * 取り消し（コルーチンのキャンセル）は、Kotlin の決まりどおり [CancellationException] で伝えます
 * （Swift 側は `.cancelled` を返します）。取り消されたら、続くアクションも `finally` も実行しません。
 */
public enum class SduiRunOutcome {
    /** 最後まで実行した。 */
    COMPLETED,

    /** 途中で失敗して止まった（`finally` は実行した）。 */
    FAILED,
}

/**
 * アクション列を実行します。メインスレッドから呼んでください（Store への書き込みがあるため）。
 *
 * 決まりは `docs/spec/schema-v1.md` の 9 節と、共有の表 `schema/samples/actions/` にあります。
 * - 列は順に実行し、前のアクション（`request` など）の完了を待ってから次に進む。失敗したらそこで止まる。
 * - パラメータの `${}` は、そのアクションを実行する直前に評価する（前のアクションの書き込みが見える）。
 * - `finally` は、列が成功しても失敗しても実行する。
 *
 * @param actions `call` で呼べる名前付きアクション（ドキュメントの `actions`）。
 * @param strings `t(key, 値…)` が引く文言の表（16 節）。
 * @param reload `reload` で呼ぶ、データソースの取り直し。返事の扱いはアプリのハンドラと同じ（`NotHandled` や `null` なら
 *   `actionNotHandled` を報告して続ける）。データソースの実行をコアに入れるときに、この引数はコアの型に置き換える予定。
 * @param loadMore `loadMore` で呼ぶ、データソースの続きのページの取得（[io.github.flockstead.sdui.core.data.SduiDataSources.loadMore]）。
 *   返事の扱いは `reload` と同じ。
 * @param scroll `scrollTo` で呼ぶ、画面の並びのスクロール（メインスレッドから呼ぶ）。画面は次の描画を待ってから（同じ列の前の
 *   `setState` が描かれてから）行き先を引く。動かし始めたら `Handled`（動き終わるのは待たない）、`target` の並びが無い・行き先が
 *   無いなら `NotHandled`（`actionNotHandled` を報告して続ける）。例外はほかのアプリの処理と同じく `actionFailed` で失敗。
 *   `null` なら `scrollTo` を報告して飛ばす。
 * @param swipe `swipeCard` で呼ぶ、画面の `swipeCards` のカードを払う操作（`id`・向き。メインスレッドから呼ぶ）。画面は次の描画を
 *   待ってから、`id` の重ねたカードのいちばん上を飛ばし始めたら `Handled`（飛び終わるのは待たない）、重ねたカードが無い・残りが無い・
 *   飛ばしている途中なら `NotHandled`（`actionNotHandled` を報告して続ける）。`null` なら `swipeCard` を報告して飛ばす。
 * @param focus `focus` で呼ぶ、入力欄のフォーカスの移し替え（レンダラが渡す）。次の描画を待ってから（直前の `setState` で出した欄にも
 *   移せるように）、`id` の欄にフォーカスを移せたら（`null` なら外せたら）`true`。`false` なら `actionFailed` を報告して失敗にする。`null` なら `actionNotHandled` を報告して続ける。
 */
public class SduiActionRunner(
    private val store: SduiStore,
    private val actions: Map<String, SduiActionList> = emptyMap(),
    private val handler: SduiActionHandler? = null,
    private val fetcher: SduiDataFetcher? = null,
    private val functions: SduiFunctions = SduiFunctions(),
    private val report: SduiIssueReporter? = null,
    /** `t(key, 値…)` が引く文言の表（16 節）。 */
    private val strings: SduiStrings = SduiStrings(),
    private val reload: (suspend (String) -> SduiActionResult)? = null,
    private val loadMore: (suspend (String) -> SduiActionResult)? = null,
    private val scroll: (suspend (SduiScrollRequest) -> SduiActionResult)? = null,
    private val focus: (suspend (String?) -> Boolean)? = null,
    private val swipe: (suspend (String, SduiSwipeDirection) -> SduiActionResult)? = null,
) {
    /** 式の評価が黙って `null` にしたものを受け取る先（画面の状態をたどる検査だけが付ける。[SduiScope.probe]）。 */
    internal var probe: SduiEvaluationProbe? = null

    /** 式から見えるノードの `data`（仕様 11.1 節）。[scoped] で替える。 */
    private var dataScope: SduiDataScope = SduiDataScope()

    /**
     * 式から [data] の範囲（ノードに書いた `data`。仕様 11.1 節）が見える実行器を返します。この実行器は変えません。
     *
     * レンダラは、`data` を持つノードに入るたびに、その子孫のイベントをこの実行器で実行します。`reload`・`loadMore` の先は
     * 作るときに渡した処理のままなので、同じ範囲で引くものを渡してください。
     */
    public fun scoped(data: SduiDataScope): SduiActionRunner {
        val copy = SduiActionRunner(store, actions, handler, fetcher, functions, report, strings, reload, loadMore, scroll, focus, swipe)
        copy.probe = probe
        copy.dataScope = data
        return copy
    }

    /**
     * アクション列を実行します。
     *
     * @param location 報告に使う、列の場所（`body.children.0.onTap`）。中のアクションの場所はパース時と同じになる
     *   （`location.0`・`location.do.0`・`location.finally.0`）。
     * @param locals 外側の一時スコープ（繰り返しの `item`・`index` など）。
     */
    public suspend fun run(
        list: SduiActionList,
        location: String,
        locals: Map<String, JsonValue> = emptyMap(),
    ): SduiRunOutcome = execute(list, location, locals, 0, Budget())

    /** 1 回の実行で数えるもの。 */
    private class Budget {
        var count = 0

        /** 上限に達した。以降は `finally` も含めて何も実行しない（報告は 1 回だけ）。 */
        var exhausted = false
    }

    private suspend fun execute(
        list: SduiActionList,
        location: String,
        locals: Map<String, JsonValue>,
        depth: Int,
        budget: Budget,
    ): SduiRunOutcome {
        var outcome = executeSteps(list.steps, { location + list.stepLocation(it) }, locals, depth, budget)
        if (list.finally.isNotEmpty()) {
            val after = executeSteps(list.finally, { location + list.finallyLocation(it) }, locals, depth, budget)
            if (after != SduiRunOutcome.COMPLETED) outcome = after
        }
        return outcome
    }

    private suspend fun executeSteps(
        steps: List<SduiAction>,
        locationOf: (Int) -> String,
        locals: Map<String, JsonValue>,
        depth: Int,
        budget: Budget,
    ): SduiRunOutcome {
        for ((i, step) in steps.withIndex()) {
            currentCoroutineContext().ensureActive()
            if (budget.exhausted) return SduiRunOutcome.FAILED
            val location = locationOf(i)
            budget.count++
            if (budget.count > MAX_ACTIONS) {
                budget.exhausted = true
                issue(SduiIssue.Code.ACTION_LIMIT, location, "more than $MAX_ACTIONS actions in one run")
                return SduiRunOutcome.FAILED
            }
            val outcome = perform(step, location, locals, depth, budget)
            // 最後のアクションの途中で取り消されたときも、完了ではなく取り消しとして伝える。
            currentCoroutineContext().ensureActive()
            if (outcome != SduiRunOutcome.COMPLETED) return outcome
        }
        return SduiRunOutcome.COMPLETED
    }

    private suspend fun perform(
        action: SduiAction,
        location: String,
        locals: Map<String, JsonValue>,
        depth: Int,
        budget: Budget,
    ): SduiRunOutcome {
        fun eval(value: JsonValue, key: String): JsonValue = evaluate(value, "$location.$key", locals)
        return when (action) {
            is SduiAction.SetState -> setState(action, location, locals)

            is SduiAction.Reload -> {
                val reload = reload
                if (reload == null) {
                    issue(SduiIssue.Code.ACTION_NOT_HANDLED, location, "reload is not available")
                    SduiRunOutcome.COMPLETED
                } else {
                    callApp(action, location) { reload(action.source).also { currentCoroutineContext().ensureActive() } }
                }
            }

            is SduiAction.LoadMore -> {
                val loadMore = loadMore
                if (loadMore == null) {
                    issue(SduiIssue.Code.ACTION_NOT_HANDLED, location, "loadMore is not available")
                    SduiRunOutcome.COMPLETED
                } else {
                    callApp(action, location) { loadMore(action.source).also { currentCoroutineContext().ensureActive() } }
                }
            }

            is SduiAction.Request -> request(action, location, locals, depth, budget)

            is SduiAction.If ->
                if (eval(action.condition, "condition").isTruthy) {
                    execute(action.then, "$location.then", locals, depth, budget)
                } else {
                    execute(action.otherwise, "$location.else", locals, depth, budget)
                }

            is SduiAction.Call -> call(action, location, locals, depth, budget)

            // onResult は評価しない（開いた画面が値を返したときに、ホストがこの画面で実行する。仕様 1.5 節）。
            is SduiAction.Navigate -> delegate(
                action.copy(route = eval(action.route, "route"), params = eval(action.params, "params")),
                location,
            )
            is SduiAction.OpenURL -> delegate(SduiAction.OpenURL(eval(action.url, "url")), location)
            is SduiAction.Back -> delegate(SduiAction.Back(action.result?.let { eval(it, "result") }), location)
            is SduiAction.Focus -> focus(action, location, locals)
            is SduiAction.Track -> delegate(
                SduiAction.Track(eval(action.name, "name"), eval(action.params, "params")),
                location,
            )
            is SduiAction.Alert -> alert(action, location, locals, depth, budget)
            is SduiAction.Toast -> delegate(SduiAction.Toast(eval(action.message, "message")), location)
            is SduiAction.Share -> share(SduiAction.Share(eval(action.text, "text"), eval(action.url, "url")), location)
            is SduiAction.Copy -> delegate(SduiAction.Copy(eval(action.text, "text")), location)
            is SduiAction.Haptic, SduiAction.OpenSettings, SduiAction.RequestReview -> delegate(action, location)
            is SduiAction.ScrollTo -> scrollTo(action, location, locals)
            is SduiAction.SwipeCard -> swipeCard(action, location)
            is SduiAction.Custom -> custom(action, location, locals, depth, budget)
            // 未知のアクションのパラメータは type 以外のキーそのものなので、場所はアクションの直下。
            is SduiAction.Unknown -> delegate(
                SduiAction.Unknown(action.type, evaluate(action.params, location, locals)),
                location,
            )
        }
    }

    /** `setState` を実行する。書き先が決まらない・深すぎる・書けないときは報告して失敗。 */
    private suspend fun setState(
        action: SduiAction.SetState,
        location: String,
        locals: Map<String, JsonValue>,
    ): SduiRunOutcome {
        val path = statePath(action.path, location, locals) ?: return SduiRunOutcome.FAILED
        if (path.segments.size > MAX_STATE_PATH_SEGMENTS) {
            // 実行時のデータからも深いパスを作れるので、書く前に止める（入れ子の再帰を深くしすぎない）。
            issue(SduiIssue.Code.ACTION_FAILED, location, "setState: the path has more than $MAX_STATE_PATH_SEGMENTS segments")
            return SduiRunOutcome.FAILED
        }
        val v = evaluate(action.value, "$location.value", locals)
        return try {
            val target = JsonPath(listOf(SduiStore.STATE_SCOPE) + path.segments)
            // 書いた後の state が上限を超えるなら書かない（値を積み上げる JSON で落ちない・固まらないように）。
            // すでに超えた state では、小さくする書き込みだけ通す（片付けられるように）。
            val current = store.value(JsonPath(emptyList()))
            val next = current.setting(v, target)
            val exceeded = SduiStateLimits.violation(next[SduiStore.STATE_SCOPE] ?: JsonValue.Null)
            if (exceeded != null &&
                (
                    SduiStateLimits.violation(current[SduiStore.STATE_SCOPE] ?: JsonValue.Null) == null ||
                        !SduiStateLimits.allowsShrinking(v, current.valueAt(target))
                    )
            ) {
                issue(SduiIssue.Code.ACTION_FAILED, location, "setState: the state would have $exceeded")
                return SduiRunOutcome.FAILED
            }
            store.set(v, target)
            // 入力欄が「ほかのアクションが書いた値か」を見分けるため、どの列が書いたかを残す（仕様 13.1 節）。
            currentCoroutineContext()[SduiChainActivity.Writer]?.let { it.activity.record(it.chain, target) }
            SduiRunOutcome.COMPLETED
        } catch (e: JsonPathException) {
            issue(SduiIssue.Code.ACTION_FAILED, location, "setState failed: ${e.message}")
            SduiRunOutcome.FAILED
        } catch (e: SduiStoreException) {
            issue(SduiIssue.Code.ACTION_FAILED, location, "setState failed: ${e.message}")
            SduiRunOutcome.FAILED
        }
    }

    /** `call` を実行する。呼び出し先からは `args` だけが見える（呼び出し元の item などは見えない）。 */
    private suspend fun call(
        action: SduiAction.Call,
        location: String,
        locals: Map<String, JsonValue>,
        depth: Int,
        budget: Budget,
    ): SduiRunOutcome {
        val target = actions[action.name]
        if (target == null) {
            issue(SduiIssue.Code.UNKNOWN_ACTION, location, "unknown action '${action.name}'")
            return SduiRunOutcome.COMPLETED
        }
        if (depth >= MAX_CALL_DEPTH) {
            issue(SduiIssue.Code.ACTION_LIMIT, location, "call is nested more than $MAX_CALL_DEPTH levels")
            return SduiRunOutcome.FAILED
        }
        val args = evaluate(action.args, "$location.args", locals)
        return execute(target, "actions.${action.name}", mapOf("args" to args), depth + 1, budget)
    }

    /** 評価した `share` をアプリに渡す。出すものが何も無ければ（どちらも null・空文字）失敗にする（空の共有シートを出さない）。 */
    private suspend fun share(
        resolved: SduiAction.Share,
        location: String,
    ): SduiRunOutcome {
        if (SduiTemplate.embed(resolved.text).isEmpty() && SduiTemplate.embed(resolved.url).isEmpty()) {
            issue(SduiIssue.Code.ACTION_FAILED, location, "share has nothing to share: 'text' and 'url' are both empty")
            return SduiRunOutcome.FAILED
        }
        return delegate(resolved, location)
    }

    /**
     * 失敗したアクションの `onFailure` を、`result.error`（`message`・`data`）を見えるようにして実行する。
     * `onFailure` の結果によらず失敗にする（取り消されたら CancellationException で抜ける）。
     */
    private suspend fun runOnFailure(
        onFailure: SduiActionList,
        error: SduiError,
        location: String,
        locals: Map<String, JsonValue>,
        depth: Int,
        budget: Budget,
    ): SduiRunOutcome {
        val value = JsonValue.Object(
            mapOf("error" to JsonValue.Object(mapOf("message" to JsonValue.Str(error.message), "data" to error.data))),
        )
        execute(onFailure, "$location.onFailure", locals + ("result" to value), depth, budget)
        return SduiRunOutcome.FAILED
    }

    private suspend fun request(
        action: SduiAction.Request,
        location: String,
        locals: Map<String, JsonValue>,
        depth: Int,
        budget: Budget,
    ): SduiRunOutcome {
        val resolved = evaluate(action.request, "$location.request", locals)
        val fetcher = fetcher ?: run {
            issue(SduiIssue.Code.ACTION_NOT_HANDLED, location, "no fetcher for request")
            return SduiRunOutcome.FAILED
        }
        val value = try {
            fetcher.fetch(resolved)
        } catch (e: Exception) {
            // この実行が取り消されたのなら、ここで CancellationException を投げて抜ける。取り消されていないのに届いた
            // CancellationException（Fetcher の中の withTimeout など）は、ふつうの失敗として扱う。
            currentCoroutineContext().ensureActive()
            // SduiError はアクション列の通常の失敗なので報告しない。それ以外はプラットフォームで文言が変わるので、
            // JSON には固定の文言だけを渡し、中身は報告に流す。
            val error = e as? SduiError ?: SduiError("request failed").also {
                issue(SduiIssue.Code.ACTION_FAILED, location, "request failed: $e")
            }
            return runOnFailure(action.onFailure, error, location, locals, depth, budget)
        }
        return execute(action.onSuccess, "$location.onSuccess", locals + ("result" to value), depth, budget)
    }

    /** `custom` を評価してアプリに渡し、返事が `Handled` なら `onSuccess`、`Failed` なら `onFailure` を実行する。 */
    private suspend fun custom(
        action: SduiAction.Custom,
        location: String,
        locals: Map<String, JsonValue>,
        depth: Int,
        budget: Budget,
    ): SduiRunOutcome {
        val resolved = action.copy(params = evaluate(action.params, "$location.params", locals))
        var answer: SduiActionResult? = null
        val outcome = callApp(resolved, location) {
            val reply = handler?.handle(resolved) ?: SduiActionResult.NotHandled
            // 返事を待つ間に取り消されたら、報告も onSuccess・onFailure もせずに抜ける（Swift と同じ）。
            currentCoroutineContext().ensureActive()
            reply.also { answer = it }
        }
        return when (val reply = answer) {
            is SduiActionResult.Handled ->
                execute(action.onSuccess, "$location.onSuccess", locals + ("result" to reply.result), depth, budget)
            is SduiActionResult.Failed -> runOnFailure(action.onFailure, reply.error, location, locals, depth, budget)
            else -> outcome
        }
    }

    /** `alert` を評価してアプリに渡し、選ばれたボタンの `onTap` を実行する。 */
    private suspend fun alert(
        action: SduiAction.Alert,
        location: String,
        locals: Map<String, JsonValue>,
        depth: Int,
        budget: Budget,
    ): SduiRunOutcome {
        val resolved = SduiAction.Alert(
            evaluate(action.title, "$location.title", locals),
            evaluate(action.message, "$location.message", locals),
            action.buttons.mapIndexed { i, b -> b.copy(label = evaluate(b.label, "$location.buttons.$i.label", locals)) },
            action.style,
        )
        var answer: JsonValue = JsonValue.Null
        val outcome = callApp(resolved, location) {
            (handler?.handle(resolved) ?: SduiActionResult.NotHandled).also {
                // 返事を待つ間に取り消されたのなら、返事の中身は見ない（Swift と同じく報告もしない）。
                currentCoroutineContext().ensureActive()
                if (it is SduiActionResult.Handled) answer = it.result
            }
        }
        // 失敗・処理しなかった（報告済み）・ボタンを選ばずに閉じた。
        if (outcome != SduiRunOutcome.COMPLETED || answer == JsonValue.Null) return outcome
        val count = action.buttons.size
        val n = answer.numberValue
        if (n == null || n != floor(n) || n < 0 || n >= count) {
            issue(SduiIssue.Code.ACTION_FAILED, location, "alert answer must be null or a button index below $count, got $answer")
            return SduiRunOutcome.FAILED
        }
        val i = n.toInt()
        return execute(action.buttons[i].onTap, "$location.buttons.$i.onTap", locals, depth, budget)
    }

    /**
     * `scrollTo` を評価して画面に渡す。指す先が無い（並び・キーが無い、キーが文字列・数値でない）ときは報告して続ける
     * （失敗にしない。仕様 9 節）。
     */
    private suspend fun scrollTo(action: SduiAction.ScrollTo, location: String, locals: Map<String, JsonValue>): SduiRunOutcome {
        val position = when (val to = action.to) {
            SduiScrollTo.Top -> SduiScrollRequest.Position.Top
            SduiScrollTo.Bottom -> SduiScrollRequest.Position.Bottom
            is SduiScrollTo.Key -> {
                val v = evaluate(to.value, "$location.key", locals)
                val key = SduiScrollRequest.key(v) ?: run {
                    issue(
                        SduiIssue.Code.ACTION_NOT_HANDLED,
                        location,
                        "scrollTo: the key must be a string or a number, got ${v.canonicalJson}",
                    )
                    return SduiRunOutcome.COMPLETED
                }
                SduiScrollRequest.Position.Key(key, to.align)
            }
        }
        val scroll = scroll ?: run {
            issue(SduiIssue.Code.ACTION_NOT_HANDLED, location, "scrollTo is not available")
            return SduiRunOutcome.COMPLETED
        }
        val request = SduiScrollRequest(action.target, position, action.animated)
        val result = try {
            scroll(request)
        } catch (e: Exception) {
            // 取り消されたのなら CancellationException で抜ける。そうでなければ落とさず失敗として報告する（callApp と同じ）。
            currentCoroutineContext().ensureActive()
            issue(SduiIssue.Code.ACTION_FAILED, location, "'scrollTo' failed: $e")
            return SduiRunOutcome.FAILED
        }
        // 返事を待つ間に取り消されたのなら、返事を見ずに抜ける（Swift と同じく報告しない）。
        currentCoroutineContext().ensureActive()
        return when (result) {
            is SduiActionResult.Handled -> SduiRunOutcome.COMPLETED
            is SduiActionResult.Failed -> SduiRunOutcome.FAILED
            SduiActionResult.NotHandled -> {
                issue(SduiIssue.Code.ACTION_NOT_HANDLED, location, "scrollTo: nothing to scroll to in '${action.target}'")
                SduiRunOutcome.COMPLETED
            }
        }
    }

    /** `swipeCard` を画面に渡す。払えるカードが無いときは報告して続ける（失敗にしない。仕様 14.4 節）。 */
    private suspend fun swipeCard(action: SduiAction.SwipeCard, location: String): SduiRunOutcome {
        val swipe = swipe ?: run {
            issue(SduiIssue.Code.ACTION_NOT_HANDLED, location, "swipeCard is not available")
            return SduiRunOutcome.COMPLETED
        }
        val result = try {
            swipe(action.target, action.direction)
        } catch (e: Exception) {
            currentCoroutineContext().ensureActive()
            issue(SduiIssue.Code.ACTION_FAILED, location, "'swipeCard' failed: $e")
            return SduiRunOutcome.FAILED
        }
        currentCoroutineContext().ensureActive()
        return when (result) {
            is SduiActionResult.Handled -> SduiRunOutcome.COMPLETED
            is SduiActionResult.Failed -> SduiRunOutcome.FAILED
            SduiActionResult.NotHandled -> {
                issue(SduiIssue.Code.ACTION_NOT_HANDLED, location, "swipeCard: no card to swipe in '${action.target}'")
                SduiRunOutcome.COMPLETED
            }
        }
    }

    /** アプリのハンドラに渡す。 */
    private suspend fun delegate(action: SduiAction, location: String): SduiRunOutcome =
        callApp(action, location) { handler?.handle(action) ?: SduiActionResult.NotHandled }

    /** アプリの処理を呼んで、返事をアクションの結果にする。`Failed` は報告しない（アプリが自分で知っている失敗のため）。 */
    private suspend fun callApp(
        action: SduiAction,
        location: String,
        body: suspend () -> SduiActionResult,
    ): SduiRunOutcome {
        val result = try {
            body()
        } catch (e: Exception) {
            // 取り消されたのなら CancellationException で抜ける。そうでなければ、アプリの不具合で落とさず失敗として報告する。
            currentCoroutineContext().ensureActive()
            issue(SduiIssue.Code.ACTION_FAILED, location, "'${action.typeName}' failed: $e")
            return SduiRunOutcome.FAILED
        }
        return when (result) {
            is SduiActionResult.Handled -> SduiRunOutcome.COMPLETED
            is SduiActionResult.Failed -> SduiRunOutcome.FAILED
            SduiActionResult.NotHandled -> {
                issue(SduiIssue.Code.ACTION_NOT_HANDLED, location, "'${action.typeName}' is not handled")
                SduiRunOutcome.COMPLETED
            }
        }
    }

    /**
     * `setState` の書き先を決める。`${}` を含むパスは評価して埋め込みの文字列にし、ドット区切りのパスとして読む
     * （仕様 9 節）。評価で報告が出たとき（構文エラー・未知の関数など）、`${}` だけで書いて配列・オブジェクトになったとき、
     * パスとして読めないときは `actionFailed` を報告して `null`（打ち間違いで別のキーに書かない）。
     */
    private fun statePath(path: SduiStatePath, location: String, locals: Map<String, JsonValue>): JsonPath? =
        when (path) {
            is SduiStatePath.Fixed -> path.path
            is SduiStatePath.Template -> {
                var reported = false
                val v = evaluate(JsonValue.Str(path.template), "$location.path", locals) { issue ->
                    reported = true
                    report?.invoke(issue)
                }
                val text = if (v is JsonValue.Array || v is JsonValue.Object) null else SduiTemplate.embed(v)
                val parsed = if (reported) null else text?.let { JsonPath.parse(it) }
                if (parsed == null) {
                    issue(SduiIssue.Code.ACTION_FAILED, location, "setState: '${text ?: v.canonicalJson}' is not a state path")
                }
                parsed
            }
        }

    /** `focus` を実行する。式の誤りで `null` になったときにフォーカスを外さない（`setState` の `${}` のパスと同じく、報告が出たら失敗）。 */
    private suspend fun focus(action: SduiAction.Focus, location: String, locals: Map<String, JsonValue>): SduiRunOutcome {
        var reported = false
        val target = evaluate(action.id, "$location.id", locals) { issue ->
            reported = true
            report?.invoke(issue)
        }
        val name: String? = when {
            reported -> return failFocusId(location)
            target == JsonValue.Null -> null
            target is JsonValue.Str && target.value.isNotEmpty() -> target.value
            else -> return failFocusId(location)
        }
        val focus = focus
        if (focus == null) {
            issue(SduiIssue.Code.ACTION_NOT_HANDLED, location, "focus is not available")
            return SduiRunOutcome.COMPLETED
        }
        val moved = try {
            focus(name)
        } catch (e: Exception) {
            // 取り消されたのなら CancellationException で抜ける。そうでなければ、レンダラの不具合で落とさず失敗として報告する。
            currentCoroutineContext().ensureActive()
            issue(SduiIssue.Code.ACTION_FAILED, location, "'focus' failed: $e")
            return SduiRunOutcome.FAILED
        }
        currentCoroutineContext().ensureActive()
        if (!moved) {
            issue(SduiIssue.Code.ACTION_FAILED, location, "no text field with id '${name.orEmpty()}' can take the focus")
            return SduiRunOutcome.FAILED
        }
        return SduiRunOutcome.COMPLETED
    }

    private fun failFocusId(location: String): SduiRunOutcome {
        issue(SduiIssue.Code.ACTION_FAILED, location, "focus 'id' must be a node id (a non-empty string) or null")
        return SduiRunOutcome.FAILED
    }

    private fun evaluate(
        value: JsonValue,
        location: String,
        locals: Map<String, JsonValue>,
        report: SduiIssueReporter? = this.report,
    ): JsonValue {
        val scope = store.scope(functions, dataScope, strings).probing(probe).adding(locals)
        return SduiBinding.compile(value, location, report).evaluate(scope, report)
    }

    private fun issue(code: SduiIssue.Code, location: String, message: String) {
        report?.invoke(SduiIssue(code, location, message))
    }

    internal companion object {
        /** `call` の入れ子の上限（仕様 9 節）。 */
        const val MAX_CALL_DEPTH: Int = 32

        /** 1 回の実行で実行するアクションの数の上限（仕様 9 節）。 */
        const val MAX_ACTIONS: Int = 1000

        /** `setState` のパスの区切りの数の上限（仕様 9 節）。 */
        const val MAX_STATE_PATH_SEGMENTS: Int = 256
    }
}
