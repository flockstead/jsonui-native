package io.github.flockstead.sdui.compose

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.os.Handler
import android.os.Looper
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.LocalSaveableStateRegistry
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.isFinite
import androidx.compose.ui.unit.isSpecified
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiStateSnapshot
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.action.SduiActionRunner
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiNavigationBar
import io.github.flockstead.sdui.core.document.SduiStateReads
import io.github.flockstead.sdui.core.style.SduiAppearance
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch
import java.util.UUID

/**
 * 画面ドキュメントを Compose で描くエントリポイント。
 *
 * ```kotlin
 * SduiConfiguration(actionHandler = MyHandler(navController), issueReporter = { logger.report(it) }) {
 *     val document = remember(json) { SduiDocument.parse(json) }
 *     SduiView(document, env = JsonValue.Object(mapOf("locale" to JsonValue.Str("ja"))))
 * }
 * ```
 *
 * `state` と実行中のアクション列は、画面の履歴（`LocalViewModelStoreOwner`。Navigation Compose なら `NavBackStackEntry`）に置く。
 * 上に画面を積んでコンポジションから外れても（外れるときに状態が保存されたら）残り、戻ると続きから描く（iOS と同じ。
 * 設計 10.3 節）。保存されずに外れたとき（`if` で消した・リストの項目が消えた）と、持ち主が破棄されたとき
 * （履歴から外れた・画面を閉じた）に列とタイマーを取り消す。持ち主が無いとき（プレビューなど）は、
 * コンポジションから外れたときに取り消す。列はコンポジションの外で走り、アプリのハンドラはいつも今のものを呼ぶ。
 * `env` は変われば Store に流し込む。
 * 画面の `data` は画面がコンポジションにある間だけ読む（入ったら読み、外れたら取得を止める。仕様 11 節）。
 * 別の内容のドキュメントを渡すと、画面を初めから作り直す（`state`・スクロールの位置も初めから。`onAppear` も実行し直す）。
 * 前のドキュメントで実行中のアクション列とタイマーは取り消す。
 *
 * @param document パース済みの画面ドキュメント。パースの問題（`issues`）は、画面が出たときに報告に流す。
 * @param env 式の `env`（ロケール・ログイン状態など、アプリが決める読み取り専用の値）。
 */
@Composable
public fun SduiView(
    document: SduiDocument,
    modifier: Modifier = Modifier,
    env: JsonValue = JsonValue.Object(emptyMap()),
) {
    val settings = settingsWithReporter()
    val owner = LocalViewModelStoreOwner.current
    // 上に開いたモーダルに覆われて外れるだけのときは、消えたことにしない（仕様 1.1 節）。
    val latestCover by rememberUpdatedState(LocalSduiScreenCover.current)
    // 呼び出しの場所ごとの鍵（回転・履歴に戻ったとき・プロセスの作り直しの後も同じ鍵が戻る）。
    val key = rememberSaveable { MODEL_KEY_PREFIX + UUID.randomUUID() }
    val registry = LocalSaveableStateRegistry.current
    // プロセスの作り直しの後だけ、保存した state を戻す（仕様 2.1 節）。読めなかったときの報告は描画の外で流す。
    val restoreIssues = remember(key, document) { mutableListOf<SduiIssue>() }
    val restored = remember(key, document) {
        (registry?.consumeRestored(key + STATE_SUFFIX) as? String)?.let { text ->
            SduiStateSnapshot.decode(text, document.state, { restoreIssues += it })
        }
    }
    val model = if (owner != null) {
        // 画面の履歴に置く。回転では ViewModel ごと残るので、戻す state は使わない。
        val holder = viewModel(viewModelStoreOwner = owner, key = HOLDER_KEY) { SduiModelHolder() }
        val retained = remember(holder, key, document) { holder.model(key, document, env, restored, settings) }
        // 外れるときに状態が保存されたか（画面の履歴・回転）を見て、保存されなければ（もう戻らない）列を取り消す。
        DisposableEffect(holder, key, retained) {
            var saved = false
            // 前に保存した印は使わないので取り除く（残すと保存のたびに溜まる）。
            registry?.consumeRestored(key)
            val entry = registry?.registerProvider(key) {
                saved = true
                key
            }
            latestCover?.resume(key)
            onDispose {
                // モーダルに覆われて外れるなら、戻らずに画面が消えたときの後始末を預ける（仕様 1.1 節）。
                latestCover?.takeIf { it.covers }?.hold(key, SduiScreenCover.Held({ retained.leaveCovered() }, { holder.discard(key, retained) }))
                holder.release(key, retained, saved = { saved }, done = { entry?.unregister() })
            }
        }
        retained
    } else {
        // 持ち主が無い（プレビューなど）ときは、コンポジションにある間だけ持つ。
        val coroutineScope = rememberCoroutineScope()
        val local = remember(document) { SduiScreenModel(document, env, coroutineScope, restored, settings.functions, settings.dataServices) }
        DisposableEffect(local) { onDispose { local.dispose() } }
        local
    }
    // state を保存する（回転・プロセスの作り直しのため）。外れた後に保存されることがあるので、外す登録は後の順番で行う。
    val latestReport by rememberUpdatedState(settings.issueReporter)
    DisposableEffect(model, registry, key) {
        val entry = registry?.registerProvider(key + STATE_SUFFIX) {
            // 大きすぎるときの報告は、保存のたびに重ねず画面ごとに 1 回にまとめる。
            SduiStateSnapshot.encode(model.document.state, model.store.value(STATE_PATH), model.reporter(latestReport))
        }
        onDispose { entry?.let { MAIN.post { it.unregister() } } }
    }
    LaunchedEffect(model) {
        val report = latestReport
        if (report != null) restoreIssues.forEach(report)
        restoreIssues.clear()
    }
    // 回転の後も続く列・データソースが、今のアプリのハンドラ・fetcher・文言の表・報告先を呼ぶようにする。
    // 画面の中の部品として描いた入れ子の SduiView（外の SduiView がキーボードの欄の集まりを渡している）。
    val nestedScreen = LocalSduiKeyboardFields.current != null
    SideEffect {
        model.handler.current = settings.actionHandler
        model.handler.nested = nestedScreen
        model.handler.report = settings.issueReporter
        model.services = settings.dataServices
    }
    val report = settings.issueReporter
    // share・copy・haptic・openSettings は、アプリのハンドラが処理しなければ OS の標準で処理する（仕様 1.3 節）。描いている間だけビューを持つ。
    val view = LocalView.current
    DisposableEffect(model, view) {
        val system = SduiSystemActions(view)
        model.handler.system = system
        onDispose { if (model.handler.system === system) model.handler.system = null }
    }

    val activity = LocalContext.current.findActivity()
    DisposableEffect(model) {
        model.attached = true
        onDispose { model.attached = false }
    }
    // 別の Activity の下・アプリが裏にいる間は、refreshInterval で取得し直さない（仕様 11.3 節）。モーダルに覆われてコンポジションから
    // 外れた画面も取得し直すので、画面でなく Activity のライフサイクルを見て、覆われている間も見続ける。
    val lifecycle = ((activity as? LifecycleOwner) ?: LocalLifecycleOwner.current).lifecycle
    DisposableEffect(model, lifecycle) {
        model.followForeground(lifecycle)
        onDispose { if (latestCover?.covers != true) model.unfollowForeground() }
    }
    // 残しているだけで見えていない画面（選んでいないタブ）は、購読とデータソースを止める（見えたら続きから。仕様 11 節）。
    val hidden = LocalSduiScreenVisibility.current == SduiScreenVisibility.HIDDEN
    LaunchedEffect(model, hidden) {
        if (!hidden) model.observe(staysShown = { activity?.isChangingConfigurations == true || latestCover?.covers == true })
    }
    LaunchedEffect(model, env) { model.updateEnv(env) }
    // env の変化は Store に流し込むだけにし、中身は描き直さない（読むノードだけが描き直す。仕様 2.2 節）。中身をここに書くと、
    // アプリが env を変えるたびに文脈（SduiRenderContext）が作り直され、画面ごと描き直す。中身は env を受け取らないので飛ばせる。
    SduiScreenContent(document, model, modifier)
}

/**
 * 画面が見えていてアプリが前面にいる（STARTED）間だけ、`env.now` を進め（仕様 5.4 節）、動画を再生する（仕様 13 節。上に別の画面が
 * 乗っている間も止める）。`focus`・`scrollTo`・`swipeCard` は、前面かによらず、選んでいないタブでない間だけ動かす。見え方が変わったときに画面の中身を描き直さないよう、読むのをここに閉じ込める。
 */
@Composable
private fun SduiScreenActivity(model: SduiScreenModel) {
    val visibility = LocalSduiScreenVisibility.current
    if (visibility == SduiScreenVisibility.HIDDEN) return
    val clock = rememberCoroutineScope()
    // focus・scrollTo・swipeCard アクション（仕様 9 節）は、見えている間だけ動かす（応答を待つ間に別のタブへ移ったら、見えない欄に
    // 入力を始めず、見えない並び・カードも動かさない）。次の描画を待つための、この画面の描画の時計をモデルの表に入れる。
    DisposableEffect(model, clock) {
        model.focusTargets.frames = clock
        model.scrollTargets.frames = clock
        model.swipeTargets.frames = clock
        onDispose {
            if (model.focusTargets.frames === clock) model.focusTargets.frames = null
            if (model.scrollTargets.frames === clock) model.scrollTargets.frames = null
            if (model.swipeTargets.frames === clock) model.swipeTargets.frames = null
        }
    }
    LifecycleStartEffect(model) {
        // 前の repeatOnLifecycle と同じく、始まりの流れの中ですぐ 1 回目の値を書く（戻った直後の 1 コマを古い値で描かない）。
        val ticking = clock.launch(start = CoroutineStart.UNDISPATCHED) { model.tickNow() }
        onStopOrDispose { ticking.cancel() }
    }
    if (visibility == SduiScreenVisibility.OVERLAID) return
    LifecycleStartEffect(model) {
        model.videos.setActive(true)
        onStopOrDispose { model.videos.setActive(false) }
    }
}

/** [SduiView] の中身（同じドキュメント・同じモデルなら、`env` を変えても描き直さない）。 */
@Composable
private fun SduiScreenContent(document: SduiDocument, model: SduiScreenModel, modifier: Modifier) {
    val settings = settingsWithReporter()
    val report = settings.issueReporter
    val activity = LocalContext.current.findActivity()
    val latestCover by rememberUpdatedState(LocalSduiScreenCover.current)
    SduiScreenActivity(model)
    LaunchedEffect(model, report) {
        if (report != null && model.takeParseIssues()) document.issues.forEach(report)
    }

    // revision を読むので、Store が変わると、ここから下を描き直す。描いたときの値を覚え、購読を張るときに比べる。
    model.revision
    // 子より前に覚える（子は覚えた値と同じか新しい値で描く）。SideEffect に移すと、子を描いてから覚えるまでの書き込みを見逃す。
    model.markDrawn()
    // 式と reload は、その場所から見える data の範囲で引く（仕様 11.1 節）。
    val makeRunner = remember(model, settings.functions, report, settings.dataFetcher, settings.strings) {
        { dataScope: SduiDataScope ->
            SduiActionRunner(
                store = model.store,
                actions = document.actions,
                handler = model.handler,
                fetcher = settings.dataFetcher,
                functions = settings.functions,
                report = report,
                strings = settings.strings,
                reload = { name -> model.reload(name, dataScope) },
                loadMore = { name -> model.loadMore(name, dataScope) },
                focus = { id -> model.focusTargets.focus(id) },
                scroll = { request -> model.scrollTargets.scroll(request) },
                swipe = { target, direction -> model.swipeTargets.swipe(target, direction) },
            ).scoped(dataScope)
        }
    }
    val screenData = remember { SduiDataScope() }
    // 画面の navigation.appearance（いちばん外の SduiView だけ。仕様 1.4 節）か、テーマの appearance で描く見た目を決め、
    // その見た目の色で解釈する（仕様 15.3 節）。
    val screenAppearance = document.navigation?.appearance?.takeIf { it != SduiAppearance.SYSTEM && LocalSduiKeyboardFields.current == null }
    val scheme = screenAppearance?.fixedScheme ?: sduiColorScheme(settings.theme)
    val resolvedTheme = remember(settings.theme, scheme) { settings.theme?.resolved(scheme) }
    val runner = remember(makeRunner) { makeRunner(screenData) }
    val functions = settings.functions
    val strings = settings.strings
    val context = SduiRenderContext(
        model = model,
        runner = runner,
        scope = model.store.scope(functions, strings = strings),
        theme = resolvedTheme,
        // 描画中の報告は重ねず、描画の外で流す。アクションの実行中の報告（描画の外）はそのまま流す。
        report = model.reporter(report),
        imageProvider = settings.imageProvider,
        asyncPlaceholder = settings.asyncPlaceholder,
        components = settings.components,
        dataScope = screenData,
        makeScope = { model.store.scope(functions, it, strings) },
        makeRunner = makeRunner,
        staysShown = {
            when {
                activity?.isChangingConfigurations == true -> true
                latestCover?.covers == true -> true.also { model.settleCovered() }
                else -> false
            }
        },
    )
    PublishNavigationBar(document, model, runner, context)
    ReceiveNavigationResults(model, runner)
    // 見た目を固定したテーマなら、中の既定の色（文字・入力など）もその見た目で描く（仕様 15.3 節）。
    SduiFixedAppearance(screenAppearance ?: settings.theme?.appearance) {
        // スクロールか、入力欄の外のタップで、キーボードを下げる（仕様 13.1 節）。入れ子の SduiView は外のものに任せる
        // （欄の場所も外の集まりに入れ、外のタップの判定が中の欄を知るようにする）。
        val outerFields = LocalSduiKeyboardFields.current
        val keyboardFields = outerFields ?: remember { SduiKeyboardFields() }
        // 画面に重ねて描いたバー・状態バーの分だけ、中身を内側に置く（いちばん外の SduiView だけ。仕様 12 節の ignoresSafeArea）。
        val safeArea = LocalSduiSafeArea.current
        val inset = if (outerFields == null) Modifier.padding(top = safeArea.top.safeInset(), bottom = safeArea.bottom.safeInset()) else Modifier
        Box(if (outerFields == null) modifier.sduiDismissKeyboard(keyboardFields).then(inset) else modifier) {
            // モデルごとに木を作り直す（前のドキュメントのノードの状態を引き継がない）。
            key(model) {
                // 画面の中の部品として描いた入れ子の SduiView は、外のバーに書き込まない。
                CompositionLocalProvider(
                    LocalSduiNavigationBarState provides null,
                    LocalSduiNavigationResults provides null,
                    LocalSduiKeyboardFields provides keyboardFields,
                    LocalSduiScrollTargets provides model.scrollTargets,
                    LocalSduiRootBackgroundBand provides
                        if (outerFields == null && safeArea.extendsRootBackground) safeArea.top.safeInset() else 0.dp,
                ) {
                    SduiNodeView(document.body, "body", emptyMap(), emptyList(), context)
                }
            }
        }
    }
}

/**
 * 画面の `navigation` を評価して、[LocalSduiNavigationBarState] に書き込む（仕様 1.4 節。渡されていなければ何もしない）。
 * 描き直すたびに評価する（評価の誤りはそのたびに描画の報告に流す）。`SduiScreenContent` が `revision` で描き直されたときと、
 * `state`・画面の `data`・`env`（どのキーでも）が変わったとき（[SduiRenderContext.refreshing] が合図を読む）に評価し直す。
 * ボタンが押されたら、この画面のモデルで `onTap` を `navigation.actions.<添字>.onTap`（左は `leadingActions`）の場所として実行する（ゲートも同じ場所ごと）。
 */
@Composable
private fun PublishNavigationBar(document: SduiDocument, model: SduiScreenModel, runner: SduiActionRunner, context: SduiRenderContext) {
    val state = LocalSduiNavigationBarState.current ?: return
    // バーの式が env・state・data を読んでも、時刻が進む・env・state・data が変わるたびにここだけ評価し直す（画面全体は描き直さない。仕様 2.2・5.4 節）。
    val current = context.refreshing(document.readsNow, SduiStateReads.EVERYTHING, SduiStateReads.EVERYTHING, SduiStateReads.EVERYTHING)
    val bar = document.navigation?.resolve(current.scope, current.report)
    val latestRunner by rememberUpdatedState(runner)
    val owner = remember(model) { Any() }
    val onTap = remember(model) {
        { item: SduiNavigationBar.Item ->
            // onTap の無いボタンは何もしない（iOS と同じ）。
            if (!item.onTap.isEmpty) model.trigger(item.onTap, item.onTapLocation, item.onTapLocation, emptyMap(), latestRunner)
        }
    }
    val latestReport by rememberUpdatedState(context.report)
    val latestSearch by rememberUpdatedState(bar?.search)
    val searchHandlers = remember(model) {
        val at = SduiNavigationBar.Search.LOCATION

        // bind の今の値を、欄の文字にしたもの（配列・オブジェクトは空。報告は評価の方で出す）。
        fun current(search: SduiNavigationBar.Search) = SduiNavigationBar.Search.text(model.store.value(search.bind)) ?: ""
        fun write(search: SduiNavigationBar.Search, value: String) = model.commitInput(
            JsonValue.Str(value), search.bind, search.onChange, at, "$at.onChange", at, emptyMap(), latestRunner, latestReport,
        )
        SduiNavigationBarState.SearchHandlers(
            current = { latestSearch?.let(::current) },
            input = { text ->
                latestSearch?.let { search -> SduiNavigationBar.Search.edit(text, current(search))?.let { write(search, it) } }
            },
            submit = {
                latestSearch?.let { search ->
                    if (!search.onSubmit.isEmpty) model.trigger(search.onSubmit, "$at.onSubmit", "$at.onSubmit", emptyMap(), latestRunner)
                }
            },
            cancel = {
                latestSearch?.let { search ->
                    // 欄を空にしてから onCancel（iOS のキャンセルと同じ順）。
                    if (current(search).isNotEmpty()) write(search, "")
                    if (!search.onCancel.isEmpty) model.trigger(search.onCancel, "$at.onCancel", "$at.onCancel", emptyMap(), latestRunner)
                }
            },
        )
    }
    SideEffect {
        state.publish(owner, bar, model.contentId, if (bar?.search != null) searchHandlers else null, context.imageProvider, onTap)
    }
    DisposableEffect(state, owner) { onDispose { state.clear(owner) } }
}

/**
 * 開いた画面が返した結果（[LocalSduiNavigationResults]。渡されていなければ何もしない）を受け取り、`navigate` の `onResult` を
 * この画面のモデルで、一時スコープの `result` に値を入れて実行する（仕様 1.5 節。報告の場所は `onResult`）。
 * 画面が描かれていない間に届いた結果は、描かれたときに受け取る。
 */
@Composable
private fun ReceiveNavigationResults(model: SduiScreenModel, runner: SduiActionRunner) {
    val results = LocalSduiNavigationResults.current ?: return
    val latestRunner by rememberUpdatedState(runner)
    LaunchedEffect(results, model) {
        snapshotFlow { results.hasPending }.collect { pending ->
            val delivery = if (pending) results.take() else null
            if (delivery != null) {
                // ゲートは列ごと（列の concurrency・debounceMs をその列のものにし、別の navigate の結果を捨てない）。
                val gate = "$RESULT_LOCATION#${delivery.onResult.hashCode()}"
                model.trigger(delivery.onResult, RESULT_LOCATION, gate, mapOf("result" to delivery.result), latestRunner)
            }
        }
    }
}

/** `onResult` の報告の場所。 */
private const val RESULT_LOCATION = "onResult"

/** 画面のモデルの入れ物の鍵（アプリの ViewModel の鍵とぶつけない）。 */
private const val HOLDER_KEY = "io.github.flockstead.sdui.models"

/** 保存する state の鍵の後ろ（呼び出しの場所の鍵に付ける）。 */
private const val STATE_SUFFIX = ":state"

/** `state` の根。 */
private val STATE_PATH = JsonPath.of(SduiStore.STATE_SCOPE)

/** 保存の登録を、外れる処理が終わった後に外すためのメインスレッドの順番。 */
internal val MAIN by lazy { Handler(Looper.getMainLooper()) }

/** 呼び出しの場所ごとの鍵の頭。 */
private const val MODEL_KEY_PREFIX = "io.github.flockstead.sdui.model:"

/** [Context] をたどって Activity を探す（無ければ `null`。プレビューなど）。 */
internal tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

/** アプリが渡した安全領域の高さを、padding に渡せる値にする（負・未指定・無限は 0。`padding` は負で投げる）。 */
private fun Dp.safeInset(): Dp = if (isSpecified && isFinite && this > 0.dp) this else 0.dp
