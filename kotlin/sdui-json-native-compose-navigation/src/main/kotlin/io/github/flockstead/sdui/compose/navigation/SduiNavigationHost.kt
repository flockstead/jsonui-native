package io.github.flockstead.sdui.compose.navigation

import android.util.Log
import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetState
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.takeOrElse
import androidx.navigation3.runtime.NavEntry
import androidx.navigation3.ui.NavDisplay
import io.github.flockstead.sdui.compose.LocalSduiNavigationBarState
import io.github.flockstead.sdui.compose.LocalSduiNavigationResults
import io.github.flockstead.sdui.compose.LocalSduiScreenCover
import io.github.flockstead.sdui.compose.LocalSduiScreenVisibility
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiFixedAppearance
import io.github.flockstead.sdui.compose.SduiNavigationBarState
import io.github.flockstead.sdui.compose.SduiNavigationResults
import io.github.flockstead.sdui.compose.SduiScreenCover
import io.github.flockstead.sdui.compose.SduiScreenVisibility
import io.github.flockstead.sdui.compose.currentSduiActionHandler
import io.github.flockstead.sdui.compose.currentSduiTheme
import io.github.flockstead.sdui.compose.rememberSduiNavigationBarState
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiStateSnapshot
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiDeepLinks
import io.github.flockstead.sdui.core.document.SduiNavigationStack
import io.github.flockstead.sdui.core.document.SduiNavigationTransition
import io.github.flockstead.sdui.core.document.SduiPresentation
import io.github.flockstead.sdui.core.document.SduiSheet
import io.github.flockstead.sdui.core.style.SduiAppearance

/**
 * [SduiNavigationHost] の履歴を、アプリのコード（sdui-json-native でない画面のボタンなど）から動かすもの。
 * JSON の `navigate`・`back` と同じ規則で履歴を変える（[canOpen] は見ない）。メインスレッドから呼ぶ。
 */
@Stable
public class SduiNavigator internal constructor(
    private val read: () -> SduiNavigationStack,
    private val write: (SduiNavigationStack) -> Unit,
    /** `navigate` を履歴に当てる前に見るもの（[SduiTabHost] のタブの移動）。引き受けたら `true`、引き受けなければ `null`。 */
    private val intercept: SduiNavigateIntercept? = null,
) {
    /** 今の履歴。 */
    public val stack: SduiNavigationStack get() = read()

    /**
     * `navigate` と同じ（[presentation] は開き方。シートの高さと移り方も持つ）。上限で移れなければ `false`。
     */
    public fun navigate(
        route: String,
        params: JsonValue = JsonValue.Null,
        presentation: SduiPresentation = SduiPresentation.Push(),
    ): Boolean = intercept?.invoke(route, params, presentation) ?: navigateInStack(route, params, presentation)

    /** intercept を見ずに履歴に当てる（ハンドラが先に intercept を見たあと。同じ navigate で 2 回呼ばない）。 */
    internal fun navigateInStack(
        route: String,
        params: JsonValue,
        presentation: SduiPresentation,
        onResult: SduiActionList = SduiActionList.EMPTY,
        from: Long? = null,
    ): Boolean = apply(read().navigate(route, params, presentation, onResult, from))

    /** 1 つ前の画面に戻る（モーダルの最初の画面ならそのモーダルを閉じる）。最初の画面だけなら `false`。 */
    public fun back(): Boolean = apply(read().back())

    /** `back` の `result` と同じ（閉じた画面を `onResult` 付きで開いた画面に [result] を返す）。最初の画面だけなら `false`。 */
    public fun back(result: JsonValue): Boolean = apply(read().back(result))

    /** いちばん上のモーダルを、中で積んだ画面ごと閉じる。モーダルが無ければ `false`。 */
    public fun dismiss(): Boolean = apply(read().dismiss())

    /** [id] の画面から上を閉じる（←・× を押したとき）。もう無い・最初の画面なら `false`（何度呼んでも下の画面は閉じない）。 */
    public fun close(id: Long): Boolean = close(id, null)

    /** [id] の画面から上を閉じ、[result] があれば開いた画面に返す（[SduiNavigationStack.close]）。 */
    internal fun close(id: Long, result: JsonValue?): Boolean = apply(read().close(id, result))

    /** [id] の画面への受け取っていない結果を受け取る（履歴から消す）。無ければ `null`。 */
    internal fun takeResult(id: Long): SduiNavigationStack.ResultDelivery? {
        val (delivery, next) = read().takeResult(id) ?: return null
        write(next)
        return delivery
    }

    /**
     * [url] を [links] で行き先にして、`navigate` と同じく開く（仕様 18.2 節）。当たる対応が無い・[canOpen] が断った・上限で
     * 移れなかったら `false`。
     */
    internal fun open(url: String, links: SduiDeepLinks, canOpen: (String) -> Boolean): Boolean {
        val target = links.match(url, canOpen) ?: return false
        return navigate(target.route, target.params, target.presentation)
    }

    private fun apply(next: SduiNavigationStack?): Boolean {
        if (next != null) write(next)
        return next != null
    }
}

/**
 * 履歴の 1 項目の上のバー。既定は [SduiTopAppBar]。色を画面ごとに変える・自前のバーにするときに渡す。
 *
 * [state] は画面の `navigation`、[icon] は左上のボタン（履歴の位置で決めたもの）、[onIcon] は押したとき（1 つ戻る・閉じる）。
 */
public typealias SduiNavigationTopBar = @Composable (
    entry: SduiNavigationStack.Entry,
    state: SduiNavigationBarState,
    icon: SduiNavigationIcon,
    onIcon: () -> Unit,
) -> Unit

/**
 * ライブラリ標準の画面の遷移（仕様 1.5 節）。`navigate`・`back` を受けて、Navigation 3 の `NavDisplay` で画面を移る
 * （積む・戻るは Material の標準のアニメーションと予測型の戻るジェスチャー、`presentation: "modal"` は下から出して下へ閉じる。
 * `presentation: "sheet"` は Material 3 の `ModalBottomSheet` で、`detents` の高さで止める）。
 *
 * ```kotlin
 * SduiConfiguration(actionHandler = MyHandler(), dataFetcher = fetcher) {
 *     SduiNavigationHost(root = "home", canOpen = { it in screens }) { entry, navigator ->
 *         // SduiView(document, env = …) で描く。env の route に entry.params を入れるとよい
 *         MyScreen(entry.route)
 *     }
 * }
 * ```
 *
 * - `navigate` の `route` が文字列で [canOpen] が `true` なら、ここで移る（積む・モーダル・`root` で入れ替え）。
 *   それ以外の `navigate` と、最初の画面での `back` は、外側の [SduiConfiguration] で渡したハンドラに回す（無ければ `actionNotHandled`）。
 *   画面が上限（[SduiNavigationStack.MAX_ENTRIES]）まで積んであれば、移らずに失敗にする。
 * - 画面ごとに上のバー（[topBar]。既定は [SduiTopAppBar]）を出し、中の `SduiView` の `navigation`（1.4 節）を描く。
 *   左上は、積んだ画面なら ←、モーダルの最初の画面なら ×、最初の画面なら無し。
 * - 履歴は回転・プロセスの作り直しの後も戻す（画面の `state` は `SduiView` が戻す）。戻る・閉じるで消えた画面の状態は捨てる。
 * - `navigate` の `onResult` を付けて開いた画面が `back` の `result` で値を返すと、開いた画面の中の `SduiView` が
 *   `onResult` を実行する（仕様 1.5 節）。下に払う・OS の戻る操作・×・`result` の無い `back` で閉じたときは実行しない。
 *   結果を待つことは保存しない（回転・プロセスの作り直しの後に値を返しても、`onResult` は走らない）。
 * - 画面の端（状態バー・ナビゲーションバーの分の余白）はアプリが受け持つ。シートだけは別のウィンドウなので、下と左右の余白を
 *   シートが付ける。
 * - [root]・[params] は最初の 1 回だけ読む（履歴を作り直すなら `key(...)` で包み直す）。
 * - [screen] の中で `actionHandler` を渡した [SduiConfiguration] を置くと、その中の `navigate`・`back` はここに届かない。
 * - [link] に URL を入れると（最初に出たときを含む）、[links]（骨格の `links`。仕様 18.2 節）で行き先を決め、JSON の `navigate` と
 *   同じく開く。終わったら [onLink] に URL と開けたかを渡す（当たる対応が無い・[canOpen] が断った・上限で移れなかったら `false`）。
 *   同じ値のままでは 2 回開かない（描き直し・ほかの引数の変化・回転などで保存から戻ったときも）。[link] を `null` に戻すと、次に
 *   同じ URL が来たら開く。アプリは [onLink] で [link] を `null` に戻す。最後に入れた値が勝ち、開く前に別の値・`null` に変わった
 *   URL は開かず、[onLink] も呼ばない。開いていない URL は保存しない。
 *
 * @param root 最初の画面の `route`。
 * @param params 最初の画面の `params`。
 * @param canOpen `navigate` の `route` をここで開くか。`false` ならアプリのハンドラに回す（外部のブラウザで開くなど）。[link] の
 *   行き先にも使う。
 * @param links URL から開く画面の表（`SduiDeepLinks.parse(…)` か、骨格の [io.github.flockstead.sdui.core.document.SduiAppDocument.links]）。
 * @param link 開く URL（OS から届いたディープリンク）。`null` なら何もしない。
 * @param onLink [link] を開き終えたとき（URL・開けたか）。
 * @param topBar 画面ごとの上のバー。
 * @param screen 履歴の 1 項目の画面。アプリのコードから移るときは [SduiNavigator] を使う。
 */
@Composable
public fun SduiNavigationHost(
    root: String,
    modifier: Modifier = Modifier,
    params: JsonValue = JsonValue.Null,
    canOpen: (route: String) -> Boolean = { true },
    links: SduiDeepLinks = SduiDeepLinks.EMPTY,
    link: String? = null,
    onLink: (url: String, opened: Boolean) -> Unit = { _, _ -> },
    topBar: SduiNavigationTopBar = { _, state, icon, onIcon -> SduiTopAppBar(state, navigationIcon = icon, onNavigationIcon = onIcon) },
    screen: @Composable (entry: SduiNavigationStack.Entry, navigator: SduiNavigator) -> Unit,
) {
    var stack by rememberSaveable(stateSaver = STACK_SAVER) { mutableStateOf(SduiNavigationStack(root, params)) }
    val navigator = remember { SduiNavigator({ stack }, { stack = it }) }
    val outer = currentSduiActionHandler()
    val latestOuter by rememberUpdatedState(outer)
    val latestCanOpen by rememberUpdatedState(canOpen)
    SduiLinkOpener(link) { url -> onLink(url, navigator.open(url, links, latestCanOpen)) }
    // いちばん上の画面（navigation.appearance。仕様 1.4 節）かテーマで見た目を固定したら、バー・背景・状態バーの文字を含めた
    // 画面全体をその見た目にする（仕様 15.3 節）。
    val screenAppearance = remember { SduiScreenAppearance() }
    val appearance = screenAppearance.fixed ?: currentSduiTheme()?.appearance
    SduiStatusBarAppearance(screenAppearance.fixed)
    SduiFixedAppearance(appearance) {
        FixedMaterialTheme(appearance) {
            CompositionLocalProvider(LocalSduiScreenAppearance provides screenAppearance) {
                NavigationHostContent({ stack }, navigator, modifier, topBar, screen, { latestCanOpen }, { latestOuter })
            }
        }
    }
}

/**
 * [appearance] が `light` / `dark` で、アプリの [MaterialTheme] の背景がその見た目でない（明るさが逆）なら、Material の標準の
 * ライト / ダークの色にする。合っていれば、アプリの色をそのまま使う。
 */
@Composable
internal fun FixedMaterialTheme(appearance: SduiAppearance?, content: @Composable () -> Unit) {
    val dark = when (appearance) {
        SduiAppearance.LIGHT -> false
        SduiAppearance.DARK -> true
        SduiAppearance.SYSTEM, null -> null
    }
    val app = MaterialTheme.colorScheme
    val scheme = when {
        dark == null || dark == (app.background.luminance() < 0.5f) -> app
        dark -> darkColorScheme()
        else -> lightColorScheme()
    }
    // 枝で分けない（端末の切り替えで中の画面が作り直され、state が消えないように）。
    MaterialTheme(colorScheme = scheme, content = content)
}

/**
 * 1 本の履歴の画面。[SduiNavigationHost] と、タブごとの履歴（[SduiTabHost]）が使う。
 * [intercept] は `navigate` を履歴に当てる前に見るもの（タブの移動。`null` を返せば、いつもどおり履歴に当てる）。
 */
@Composable
internal fun NavigationHostContent(
    stackOf: () -> SduiNavigationStack,
    navigator: SduiNavigator,
    modifier: Modifier,
    topBar: SduiNavigationTopBar,
    screen: @Composable (entry: SduiNavigationStack.Entry, navigator: SduiNavigator) -> Unit,
    latestCanOpen: () -> (String) -> Boolean,
    latestOuter: () -> SduiActionHandler?,
    intercept: SduiNavigateIntercept? = null,
    showSheets: Boolean = true,
) {
    val handler = remember { SduiNavigationHandler(navigator, latestCanOpen, latestOuter, from = null, intercept) }
    val outerCover = LocalSduiScreenCover.current
    val covers = remember { ScreenCovers(stackOf, outerCover) }
    val context = remember(stackOf, navigator, topBar, screen, intercept, showSheets) {
        LayerContext(stackOf, navigator, topBar, screen, latestCanOpen, latestOuter, intercept, showSheets, covers)
    }
    val ids = stackOf().entries.map { it.id }
    SideEffect { covers.keep(ids) }
    // 選んでいないタブでは、覆われた画面も消えたことにする（コンポジションに無いので LocalSduiScreenVisibility が届かない）。
    // 描画の中で書く（この後に走る、ノードの外れる処理が読む）。描き直しの合図ではない、ただの印。
    val hidden = LocalSduiScreenVisibility.current == SduiScreenVisibility.HIDDEN
    covers.away = hidden
    DisposableEffect(covers, hidden) {
        if (hidden) covers.leave()
        onDispose { }
    }
    DisposableEffect(covers) {
        onDispose {
            covers.away = true
            covers.leave()
        }
    }
    SduiConfiguration(actionHandler = handler) {
        NavigationLayer(stackOf().sheetLayers, modifier, context)
    }
}

/** [NavigationLayer] に渡す、履歴全体で同じもの。 */
private class LayerContext(
    val stackOf: () -> SduiNavigationStack,
    val navigator: SduiNavigator,
    val topBar: SduiNavigationTopBar,
    val screen: @Composable (entry: SduiNavigationStack.Entry, navigator: SduiNavigator) -> Unit,
    val latestCanOpen: () -> (String) -> Boolean,
    val latestOuter: () -> SduiActionHandler?,
    val intercept: SduiNavigateIntercept?,
    /** シートを出すか（選んでいないタブでは出さない）。 */
    val showSheets: Boolean,
    val covers: ScreenCovers,
)

/**
 * 画面ごとの [SduiScreenCover]。すぐ上がモーダルの間は、下の画面を消えたことにしない（iOS は描いたまま。仕様 1.1 節）。
 * シートの下の画面は描いたままなので、ノードが外れたら本当に消えている（覆われているとみなさない）。
 * ホストごと外れたら（回転を含む）、覆われた画面も消えたことにする（預かりを Activity の作り直しに持ち越さない）。
 */
private class ScreenCovers(private val stackOf: () -> SduiNavigationStack, private val outer: SduiScreenCover?) {
    private val covers = HashMap<Long, SduiScreenCover>()

    /** ホストごと外れた・選んでいないタブで見えていない（覆われているだけとはみなさない）。 */
    var away = false

    fun of(id: Long): SduiScreenCover = covers.getOrPut(id) {
        SduiScreenCover(outer) {
            if (away) return@SduiScreenCover false
            val entries = Snapshot.withoutReadObservation { stackOf() }.entries
            val at = entries.indexOfFirst { it.id == id }
            at >= 0 && entries.getOrNull(at + 1)?.presentation is SduiPresentation.Modal
        }
    }

    /** 履歴から消えた画面を片づける（覆われて外れたままの画面の `onDisappear` を走らせる）。 */
    fun keep(ids: List<Long>) {
        for (id in covers.keys - ids.toSet()) covers.remove(id)?.close()
    }

    /** [away] になった。預かった画面を消えたことにする（`state` は残る）。 */
    fun leave() {
        covers.values.forEach { it.leave() }
    }
}

/**
 * シートごとの並び（[SduiNavigationStack.sheetLayers]。最初の並びが [layers] の先頭）の画面。先頭の並びを `NavDisplay` で描き、
 * 残りがあれば、その先頭（シートの始まり）から上を `ModalBottomSheet` の中に描く（シートの中で積んだ画面・開いたモーダルは、
 * そのシートの中に出す。次のシートは上に重ねる）。
 */
@Composable
private fun NavigationLayer(layers: List<List<SduiNavigationStack.Entry>>, modifier: Modifier, context: LayerContext) {
    val base = layers.first()
    val navigator = context.navigator
    // 前の履歴からの動きを、NavDisplay が動きを決める前（この関数の中）に覚える。積む・戻るのどちらでも、動かす画面
    // （コアの movingEntry。まとめて閉じたら、閉じた画面のうちいちばん下）の移り方で動かす（iOS と同じ）。
    val motion = remember { NavigationMotion(context.stackOf()) }
    motion.update(context.stackOf())
    NavDisplay(
        backStack = base,
        modifier = modifier,
        // OS の戻る操作は、この並びのいちばん上の画面を閉じる。上にシートがあれば（シートが戻る操作を受け取るので、ふつうは
        // 届かない）、いちばん上を閉じる（下の画面ごと閉じない）。
        onBack = { if (layers.size > 1) navigator.back() else navigator.close(base.last().id) },
        entryProvider = { entry ->
            NavEntry(entry, contentKey = CONTENT_KEY_PREFIX + entry.id, metadata = motion.metadata(entry)) {
                EntryContent(entry, context)
            }
        },
    )
    SheetLayer(layers.drop(1).takeIf { it.isNotEmpty() }, context)
}

/** 履歴の 1 項目の画面（上のバーと中身）。 */
@Composable
private fun EntryContent(entry: SduiNavigationStack.Entry, context: LayerContext) {
    val navigator = context.navigator
    // 左上のボタンは、画面が履歴にある間は変わらない（下の画面は変わらない）ので、初めに決める
    // （閉じるアニメーションの間に、履歴から消えた画面の ← が消えないように。履歴の変化で描き直さないように）。
    val icon = remember(entry.id) {
        val now = Snapshot.withoutReadObservation { context.stackOf() }
        when (now.leading(now.entries.indexOfFirst { it.id == entry.id })) {
            SduiNavigationStack.Leading.BACK -> SduiNavigationIcon.BACK
            SduiNavigationStack.Leading.CLOSE -> SduiNavigationIcon.CLOSE
            SduiNavigationStack.Leading.NONE -> SduiNavigationIcon.NONE
        }
    }
    val barState = rememberSduiNavigationBarState()
    // この画面の back と ←・× は、この画面から上を閉じる（閉じるアニメーションの間に押しても、下の画面は閉じない）。
    val entryHandler = remember(entry.id) {
        SduiNavigationHandler(navigator, context.latestCanOpen, context.latestOuter, from = entry.id, context.intercept)
    }
    // この画面が開いた画面から返った結果は、中の SduiView が受け取る（仕様 1.5 節）。
    val results = remember(entry.id) {
        object : SduiNavigationResults {
            override val hasPending: Boolean get() = context.stackOf().pendingResult?.entryId == entry.id

            override fun take(): SduiNavigationStack.ResultDelivery? = navigator.takeResult(entry.id)
        }
    }
    val cover = remember(entry.id) { context.covers.of(entry.id) }
    // 画面の navigation.appearance（仕様 1.4 節）。下の層のいちばん上の画面なら、ホストに伝える（ホストがバー・タブのバー・
    // 状態バーを含めた全体をその見た目にする。シートの中・選んでいないタブでは伝えない。画面の中身は SduiView が自分で固定する）。
    val sink = LocalSduiScreenAppearance.current
    if (sink != null) {
        val top = context.stackOf().sheetLayers.first().lastOrNull()?.id == entry.id
        val appearance = barState.bar?.appearance
        if (top) SideEffect { sink.value = appearance }
    }
    // 不透明な背景を敷く（遷移の途中で下の画面が透けないように）。シートの中はシートの面と同じ色（中の画面の JSON を
    // 取得している間も、取っ手・バーとの間に継ぎ目を出さない）。
    BarAndContent(
        barState,
        Modifier.fillMaxSize().background(LocalSheetGround.current.takeOrElse { MaterialTheme.colorScheme.background }),
        bar = { context.topBar(entry, barState, icon) { navigator.close(entry.id) } },
    ) {
        SduiConfiguration(actionHandler = entryHandler) {
            CompositionLocalProvider(LocalSduiNavigationBarState provides barState, LocalSduiNavigationResults provides results, LocalSduiScreenCover provides cover) {
                EntryVisibility(entry.id, context) { context.screen(entry, navigator) }
            }
        }
    }
}

/** 上にシートが乗っている画面に、それを伝える（後ろに見えているので動かし続け、動画だけを止める）。 */
@Composable
private fun EntryVisibility(id: Long, context: LayerContext, content: @Composable () -> Unit) {
    val outer = LocalSduiScreenVisibility.current
    val overlaid by remember(id, context) {
        derivedStateOf {
            val entries = context.stackOf().entries
            val at = entries.indexOfFirst { it.id == id }
            at >= 0 && entries.drop(at + 1).any { it.modal }
        }
    }
    val visibility = if (overlaid && outer == SduiScreenVisibility.SHOWN) SduiScreenVisibility.OVERLAID else outer
    CompositionLocalProvider(LocalSduiScreenVisibility provides visibility, content = content)
}

/**
 * シートの層（[layers] はシートごとの並びで、最初の並びの先頭がシートの始まり。`null` ならシートは無い）。
 * Material 3 の `ModalBottomSheet` で出す。
 *
 * - 高さ: `medium` と `large` なら半分で開き、引き上げると全体。`large` だけなら全体。`medium` だけなら半分の高さのシート。
 * - 下に払う・外を押す・OS の戻る操作は、シートを中で積んだ画面ごと閉じる（iOS のシートを下に払ったときと同じ）。
 * - 履歴からシートが消えたら（`back`・× など）、閉じるアニメーションの間は最後の並びを描き続ける。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SheetLayer(layers: List<List<SduiNavigationStack.Entry>>?, context: LayerContext) {
    var closing by remember { mutableStateOf<List<List<SduiNavigationStack.Entry>>?>(null) }
    if (layers != null) SideEffect { closing = layers }
    val shown = layers ?: closing
    if (shown != null) {
        val start = shown.first().first()
        key(start.id) {
            val sheet = start.sheet ?: SduiSheet.STANDARD
            val halfOnly = sheet.detents == listOf(SduiSheet.Detent.MEDIUM)
            // 半分で止まれるのは medium と large の両方があるときだけ（medium だけのシートは、半分の高さを広げきった形で出す）。
            val state = rememberModalBottomSheetState(skipPartiallyExpanded = sheet.detents != SduiSheet.STANDARD.detents)
            if (layers == null) {
                LaunchedEffect(Unit) {
                    // 閉じるアニメーションの途中でシートを掴まれて止まっても、消えた画面を描き続けない。
                    try {
                        state.hide()
                    } finally {
                        closing = null
                    }
                }
            }
            if (context.showSheets) SheetWindow(start, shown, halfOnly, state, context) { closing = null }
        }
    }
}

/** シートのウィンドウ（[SheetLayer] の中身）。[onDismissed] は利用者が閉じたとき。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SheetWindow(
    start: SduiNavigationStack.Entry,
    shown: List<List<SduiNavigationStack.Entry>>,
    halfOnly: Boolean,
    state: SheetState,
    context: LayerContext,
    onDismissed: () -> Unit,
) {
    // シートの窓の中の Compose は端末の構成（uiMode）に戻るので、開いた所の見た目（ライト・ダークの固定）を読んでおき、中で掛け直す。
    val appearance = if (isSystemInDarkTheme()) SduiAppearance.DARK else SduiAppearance.LIGHT
    val ground = topAppBarContainer(Color.Unspecified, LocalSduiAppBarBackground.current, MaterialTheme.colorScheme.background)
    ModalBottomSheet(
        onDismissRequest = {
            context.navigator.close(start.id)
            onDismissed()
        },
        // 広げきってもシートの上端を状態バーの下で止める（取っ手・中身を状態バーに重ねない）。
        // 余白はシートの面の外側（色の無い所）に付くので、シートの面は状態バーの下から始まる。
        modifier = Modifier.windowInsetsPadding(WindowInsets.statusBars.only(WindowInsetsSides.Top)),
        sheetState = state,
        // シートの面（取っ手の帯と、下の余白）は、中の画面のバーと同じ色にする（骨格の navigationBar の背景、無ければテーマの背景。
        // テーマの背景のままだと、骨格で白いバーを書いたアプリで、取っ手の帯だけ色が違って 2 段に見える）。
        containerColor = ground,
        // 中の画面のバーに、状態バーの分の余白を付けない（シートは上の余白で状態バーに届かない）。
        contentWindowInsets = { WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal) },
    ) {
        SduiFixedAppearance(appearance) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .fillMaxHeight(if (halfOnly) HALF else 1f)
                    .consumeWindowInsets(WindowInsets.statusBars),
            ) {
                // OS の戻る操作はシートだけが受け取り、シートを中の画面ごと閉じる（中の NavDisplay には渡さない。
                // ホストによって、シートの中で 1 枚だけ戻ったり、シートごと閉じたりしないように）。
                TabBackScope(enabled = false) {
                    // シートの中の画面は、シートの中だけを自分の見た目にする（状態バー・下の画面は変えない）。
                    CompositionLocalProvider(LocalSduiScreenAppearance provides null, LocalSheetGround provides ground) {
                        NavigationLayer(shown, Modifier.fillMaxSize(), context)
                    }
                }
            }
        }
    }
}

/** シートの中の画面に敷く地の色（シートの面の色）。シートの外では [Color.Unspecified]（テーマの背景を敷く）。 */
private val LocalSheetGround = compositionLocalOf { Color.Unspecified }

/** `medium` だけのシートの高さ（シートの出せる高さに対する割合）。 */
private const val HALF = 0.5f

/**
 * 標準の遷移が引き受けるアクション（仕様 1.5 節）。[from] は送った画面の `id`（分からなければ `null`）。
 *
 * - `navigate`: `route` が文字列で開けるなら移る。上限なら失敗。それ以外は外側へ。
 * - `back`: [from] の画面から上を閉じる（もう閉じていれば何もしない）。最初の画面なら外側へ。[from] が無ければいちばん上を閉じる。
 *   `result` があれば、閉じた画面を `onResult` 付きで開いた画面に返す。
 * - ほかは外側へ。外側が無ければ処理しない。
 */
internal class SduiNavigationHandler(
    private val navigator: SduiNavigator,
    private val canOpen: () -> (String) -> Boolean,
    private val outer: () -> SduiActionHandler?,
    private val from: Long?,
    private val intercept: SduiNavigateIntercept? = null,
) : SduiActionHandler {
    override suspend fun handle(action: SduiAction): SduiActionResult = when (action) {
        is SduiAction.Navigate -> {
            val route = action.route.stringValue
            val intercepted = if (route != null && canOpen()(route)) intercept?.invoke(route, action.params, action.presentation) else null
            when {
                route == null || !canOpen()(route) -> forward(action)
                intercepted != null -> SduiActionResult.Handled()
                navigator.navigateInStack(route, action.params, action.presentation, action.onResult, from) -> SduiActionResult.Handled()
                else -> SduiActionResult.Failed(SduiError("navigation stack is full"))
            }
        }
        is SduiAction.Back -> {
            val entries = navigator.stack.entries
            val index = if (from == null) entries.lastIndex else entries.indexOfFirst { it.id == from }
            when {
                // もう閉じた画面から（列が残っていた）。下の画面は閉じない。
                index < 0 -> SduiActionResult.Handled()
                index == 0 -> forward(action)
                else -> {
                    val id = entries[index].id
                    // 保存からの読み戻しで onResult を失った画面が値を返したら、閉じたうえで捨てたことを報告する（仕様 1.5 節）。
                    val lost = action.result != null && navigator.stack.losesResult(id)
                    navigator.close(id, action.result)
                    if (lost) SduiActionResult.Failed(SduiError(RESULT_LOST_MESSAGE)) else SduiActionResult.Handled()
                }
            }
        }
        else -> forward(action)
    }

    private suspend fun forward(action: SduiAction): SduiActionResult = outer()?.handle(action) ?: SduiActionResult.NotHandled
}

/**
 * `navigate` を履歴に当てる前に見るもの。引き受けたら `true`（変わらなかったときも）、引き受けなければ `null`
 * （いつもどおり今の履歴に当てる）。
 */
internal typealias SduiNavigateIntercept = (route: String, params: JsonValue, presentation: SduiPresentation) -> Boolean?

/** 履歴の項目の状態の鍵の頭（アプリの鍵とぶつけない）。 */
private const val CONTENT_KEY_PREFIX = "io.github.flockstead.sdui.navigation:"

/**
 * 履歴の動き（`navigate` の `transition`。仕様 1.3 節）。履歴が変わるたびに、動かす画面（コアの `movingEntry`）を覚える。
 * NavDisplay は積むとき上の項目の transitionSpec、戻るとき閉じる項目の popTransitionSpec を読むので、どの項目にも
 * 覚えた画面の動きを返す同じ spec を付ける（何画面かまとめて閉じても、いちばん下の閉じた画面の動きにそろう）。
 * 予測型の戻るジェスチャーは指に付いて動く OS の動きのまま（`push` は NavDisplay の標準、`modal` は下へ払う）にする。
 * 書くのは描く途中（NavDisplay より前）なので、状態（snapshot）にしない。
 */
private class NavigationMotion(private var last: SduiNavigationStack) {
    private var mover: SduiNavigationStack.Entry? = null

    fun update(next: SduiNavigationStack) {
        if (next == last) return
        mover = last.movingEntry(next)
        last = next
    }

    fun metadata(entry: SduiNavigationStack.Entry): Map<String, Any> =
        NavDisplay.transitionSpec { openMotion(mover ?: entry) } +
            NavDisplay.popTransitionSpec { closeMotion(mover ?: entry) } +
            (if (entry.modal) MODAL_PREDICTIVE else emptyMap())
}

/** [entry] を開くときの動き。 */
private fun AnimatedContentTransitionScope<*>.openMotion(entry: SduiNavigationStack.Entry): ContentTransform = when (entry.transition) {
    // モーダルの画面は下から出す（下の画面は動かさない）。push は NavDisplay の標準（薄れて入れ替わる）。
    SduiNavigationTransition.STANDARD -> if (entry.modal) {
        slideInVertically(initialOffsetY = { it }) togetherWith ExitTransition.KeepUntilTransitionsFinished
    } else {
        fadeIn(tween(STANDARD_FADE_MS)) togetherWith fadeOut(tween(STANDARD_FADE_MS))
    }
    SduiNavigationTransition.NONE -> EnterTransition.None togetherWith ExitTransition.None
    SduiNavigationTransition.FADE -> fadeIn(tween(FADE_MS)) togetherWith fadeOut(tween(FADE_MS))
}

/** [entry] を閉じるときの動き（開いたときの逆）。 */
private fun AnimatedContentTransitionScope<*>.closeMotion(entry: SduiNavigationStack.Entry): ContentTransform = when (entry.transition) {
    // 閉じるモーダルを上に残したまま下へ動かす。
    SduiNavigationTransition.STANDARD -> if (entry.modal) {
        (EnterTransition.None togetherWith slideOutVertically(targetOffsetY = { it })).apply { targetContentZIndex = -1f }
    } else {
        fadeIn(tween(STANDARD_FADE_MS)) togetherWith fadeOut(tween(STANDARD_FADE_MS))
    }
    SduiNavigationTransition.NONE -> EnterTransition.None togetherWith ExitTransition.None
    SduiNavigationTransition.FADE -> fadeIn(tween(FADE_MS)) togetherWith fadeOut(tween(FADE_MS))
}

/** NavDisplay の標準の push・pop の長さ（Navigation 3 の既定の fade と同じ）。 */
private const val STANDARD_FADE_MS = 700

/** `fade` の長さ（iOS のクロスフェードと同じ 0.22 秒）。 */
private const val FADE_MS = 220

/** 予測型の戻るジェスチャーで、モーダルを下へ払う（閉じる画面を上に残したまま下へ動かす）。 */
private val MODAL_PREDICTIVE: Map<String, Any> =
    NavDisplay.predictivePopTransitionSpec {
        (EnterTransition.None togetherWith slideOutVertically(targetOffsetY = { it })).apply { targetContentZIndex = -1f }
    }

/**
 * 履歴の保存の形。1 項目を `[id, route, params の正規化した JSON, 開き方, シートの高さ, 開いた側が結果を待つか, 移り方]` の 7 つの値で
 * 持つ（開き方は `presentation` の書き方。シートの高さは `medium,large` のような並びで、シートでなければ空文字。移り方は `transition` の書き方）。待っている `onResult` そのものは保存しない
 * （戻した後にその画面が値を返したら、捨てたことを報告する。仕様 1.5 節）。
 * `params` はサーバの JSON が決めるので、`route` と `params` の UTF-8 の合計が [SduiStateSnapshot.MAX_BYTES] を超えるときは
 * `params` を `null` にして保存する（保存の大きさの上限で落ちないように。ログに残す）。
 * 読めない・形の悪いものは、ログに残して最初の画面だけの履歴に戻す（`null` を返すと rememberSaveable が初めの値を使う）。
 */
private val STACK_SAVER: Saver<SduiNavigationStack, ArrayList<Any>> = Saver(
    save = { stack -> saveStack(stack) },
    restore = { saved -> restoreStack(saved) ?: null.also { Log.w(LOG_TAG, "could not restore the navigation stack; starting from the root") } },
)

/** [STACK_SAVER] の保存。 */
internal fun saveStack(stack: SduiNavigationStack, maxBytes: Int = SduiStateSnapshot.MAX_BYTES): ArrayList<Any> {
    val params = stack.entries.map { it.params.canonicalJson }
    val size = stack.entries.sumOf { it.route.toByteArray(Charsets.UTF_8).size } + params.sumOf { it.toByteArray(Charsets.UTF_8).size }
    val keepParams = size <= maxBytes
    if (!keepParams) Log.w(LOG_TAG, "navigation params are too large to save ($size bytes); saving them as null")
    val awaiting = stack.awaitingResults
    return ArrayList<Any>().apply {
        for ((i, e) in stack.entries.withIndex()) {
            add(e.id)
            add(e.route)
            add(if (keepParams) params[i] else JsonValue.Null.canonicalJson)
            add(e.presentation.rawValue)
            add(e.sheet?.detents?.joinToString(",") { it.rawValue } ?: "")
            add(e.id in awaiting)
            add(e.transition.rawValue)
        }
    }
}

/** [STACK_SAVER] の読み戻し。形が違えば `null`。 */
internal fun restoreStack(saved: List<Any>): SduiNavigationStack? {
    if (saved.size % ENTRY_FIELDS != 0) return null
    val awaiting = HashSet<Long>()
    val entries = saved.chunked(ENTRY_FIELDS).map { item ->
        val id = item[0] as? Long ?: return null
        val route = item[1] as? String ?: return null
        val params = (item[2] as? String)?.let { text ->
            try {
                JsonValue.parse(text)
            } catch (e: Exception) {
                Log.w(LOG_TAG, "saved navigation params are unreadable", e)
                null
            }
        } ?: return null
        val opening = SduiPresentation.of(item[3] as? String ?: return null) ?: return null
        val detents = (item[4] as? String ?: return null).split(",").filter { it.isNotEmpty() }.map { SduiSheet.Detent.of(it) ?: return null }
        val awaits = item[5] as? Boolean ?: return null
        val transition = SduiNavigationTransition.of(item[6] as? String ?: return null) ?: return null
        val presentation = when (opening) {
            is SduiPresentation.Push -> SduiPresentation.Push(transition)
            is SduiPresentation.Modal -> SduiPresentation.Modal(transition)
            is SduiPresentation.Sheet -> SduiPresentation.Sheet(SduiSheet.of(detents))
            SduiPresentation.Root -> SduiPresentation.Root
        }
        if (awaits) awaiting += id
        SduiNavigationStack.Entry(id, route, params, presentation)
    }
    return SduiNavigationStack.restore(entries, awaiting)
}

/** 保存からの読み戻しで `onResult` を失った画面が値を返したときの、失敗の文言。 */
internal const val RESULT_LOST_MESSAGE: String = "the screen waiting for this result was restored; its onResult was discarded"

/** 保存の形の 1 項目の値の数。 */
private const val ENTRY_FIELDS = 7

/** ログの名前。 */
private const val LOG_TAG = "SduiNative"
