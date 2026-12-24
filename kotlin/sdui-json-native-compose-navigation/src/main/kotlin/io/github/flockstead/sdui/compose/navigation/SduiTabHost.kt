package io.github.flockstead.sdui.compose.navigation

import android.util.Log
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarDefaults
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigationevent.NavigationEventInfo
import androidx.navigationevent.compose.LocalNavigationEventDispatcherOwner
import androidx.navigationevent.compose.NavigationBackHandler
import androidx.navigationevent.compose.rememberNavigationEventDispatcherOwner
import androidx.navigationevent.compose.rememberNavigationEventState
import io.github.flockstead.sdui.compose.LocalSduiScreenVisibility
import io.github.flockstead.sdui.compose.SduiFixedAppearance
import io.github.flockstead.sdui.compose.SduiScreenVisibility
import io.github.flockstead.sdui.compose.currentSduiActionHandler
import io.github.flockstead.sdui.compose.currentSduiTheme
import io.github.flockstead.sdui.compose.rememberSduiAppNavigationBar
import io.github.flockstead.sdui.compose.rememberSduiAppTabBar
import io.github.flockstead.sdui.compose.rememberSduiAppTabs
import io.github.flockstead.sdui.compose.rememberSduiTabIconImages
import io.github.flockstead.sdui.compose.sduiIconLookup
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiStateSnapshot
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.document.SduiAppDocument
import io.github.flockstead.sdui.core.document.SduiAppTab
import io.github.flockstead.sdui.core.document.SduiAppTabTransition
import io.github.flockstead.sdui.core.document.SduiNavigationStack
import io.github.flockstead.sdui.core.document.SduiTabNavigation
import io.github.flockstead.sdui.core.style.SduiColor

/**
 * アプリの骨格（仕様 18 節）の下のタブ。Material 3 の `NavigationBar` でタブを並べ、タブごとに [SduiNavigationHost] と同じ
 * 画面の履歴を持つ（タブを切り替えても、ほかのタブの履歴と画面の状態は残る）。
 *
 * ```kotlin
 * val app = remember(bytes) { SduiAppDocument.parse(bytes) }
 * SduiConfiguration(actionHandler = MyHandler(), dataFetcher = fetcher) {
 *     SduiTabHost(app, env = JsonValue.Object(mapOf("unread" to JsonValue.Number(3.0)))) { entry, navigator ->
 *         MyScreen(entry.route, entry.params)   // SduiView(document, env = …) で描く
 *     }
 * }
 * ```
 *
 * - 一度開いたタブの画面は、ほかのタブを選んでいる間も残す（戻ったときに読み直さない。SwiftUI の `TabView` と同じ）。
 * - 選んでいるタブをもう一度押すと、そのタブの最初の画面に戻る。
 * - 最初に選ぶタブ（骨格の `initialTab`）でないタブの最初の画面で OS の戻る操作をすると、最初に選ぶタブに移る（Material の決まり。
 *   どのタブの履歴もそのまま）。最初に選ぶタブの最初の画面では、戻る操作をアプリ（Activity）に渡す。
 * - `navigate` の `presentation: "root"` で、`route` がタブの最初の画面なら、そのタブに移る（18.1 節）。ほかの `navigate`・`back` は
 *   選んでいるタブの履歴に当てる（[SduiNavigationHost] と同じ。[canOpen] が断った行き先と、最初の画面の `back` はアプリのハンドラへ）。
 * - ラベルとバッジの式は [env] で評価する（未読の件数など、アプリが持つ値を入れる）。
 * - 選んでいるタブと各タブの履歴は、回転・プロセスの作り直しの後も戻す。[app] のタブの並びが変わったら、初めからにする。
 * - タブを切り替えるときは、骨格の `tabTransition`（仕様 18 節）が `standard`（既定）なら Material の「フェードスルー」で動かす
 *   （前の画面が薄れて消えてから、次の画面が少し小さい所から浮かび上がる）。`none` ならすぐ切り替える。
 * - 骨格の `navigationBar` の背景・ボタンと題の色は、既定の [topBar]（[SduiTopAppBar]）が使う（`containerColor`・`contentColor` を
 *   渡せばそちらが勝つ）。
 * - 画面の端（状態バー・ナビゲーションバーの分の余白）はアプリが受け持つ。
 * - [link] に URL を入れると（最初に出たときを含む）、骨格の `links`（仕様 18.2 節）で行き先を決め、選んでいるタブから JSON の
 *   `navigate` と同じく開く（`root` でタブの最初の画面ならそのタブに移る。ほかは選んでいるタブの履歴へ）。終わったら [onLink] に
 *   URL と開けたかを渡す（当たる対応が無い・[canOpen] が断った・上限で移れなかったら `false`）。
 * - 同じ値のままでは 2 回開かない（描き直し・ほかの引数の変化・タブの並びの作り直し・回転などで保存から戻ったときも）。[link] を
 *   `null` に戻すと、次に同じ URL が来たら開く。アプリは [onLink] で [link] を `null` に戻す。
 * - 最後に入れた値が勝つ。開く前に別の値・`null` に変わった URL は開かず、[onLink] も呼ばない。開いていない URL は保存しない。
 *
 * ```kotlin
 * // Activity が持つ（作り直しで起動の URL をもう一度入れないため。docs/guide/app-responsibilities.md の「ディープリンク」）
 * private var link by mutableStateOf<String?>(null)
 * // onCreate: if (savedInstanceState == null) link = intent?.dataString
 * // onNewIntent: intent.dataString?.let { link = it }
 * SduiTabHost(app, link = link, onLink = { url, opened ->
 *     link = null
 *     if (!opened) openInBrowser(url)
 * }) { entry, navigator -> MyScreen(entry.route, entry.params) }
 * ```
 *
 * @param app アプリの骨格。
 * @param env ラベルとバッジの式の `env`。
 * @param canOpen `navigate` の `route` をここで開くか。[link] の行き先にも使う。
 * @param link 開く URL（OS から届いたディープリンク）。`null` なら何もしない。
 * @param onLink [link] を開き終えたとき（URL・開けたか）。
 * @param topBar 画面ごとの上のバー。
 * @param screen 履歴の 1 項目の画面。
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
public fun SduiTabHost(
    app: SduiAppDocument,
    modifier: Modifier = Modifier,
    env: JsonValue = JsonValue.Object(emptyMap()),
    canOpen: (route: String) -> Boolean = { true },
    link: String? = null,
    onLink: (url: String, opened: Boolean) -> Unit = { _, _ -> },
    topBar: SduiNavigationTopBar = { _, state, icon, onIcon -> SduiTopAppBar(state, navigationIcon = icon, onNavigationIcon = onIcon) },
    screen: @Composable (entry: SduiNavigationStack.Entry, navigator: SduiNavigator) -> Unit,
) {
    val roots = remember(app) { app.tabs.map { SduiTabNavigation.Root(it.route, it.params) } }
    // タブの並び（id と最初の画面）が変わったら、保存した履歴を捨てて初めからにする。
    val shape = remember(app) { app.tabs.joinToString("\u0000") { it.id + "\u0001" + it.route + "\u0001" + it.params.canonicalJson } }
    // 操作は今の値（state.value）に当てる（同じフレームで続けて動かしても、前の操作を消さない）。
    // rememberSaveable は戻すときに鍵を比べないので、並びの印を保存に入れて、違う並びの履歴は戻さない。
    val generation = shape.hashCode()
    val state = rememberSaveable(shape, stateSaver = tabsSaver(roots, generation)) { mutableStateOf(SduiTabNavigation.of(app)) }
    val tabs = state.value
    // 最初に選ぶタブでないタブの最初の画面で OS の戻る操作を受けたら、最初に選ぶタブに移る（Material の決まり。判定はコア）。
    // 積んだ画面・モーダル・シートがあるときは受けない（中の NavDisplay・シートが閉じる）。最初に選ぶタブの最初の画面では
    // 受けないので、アプリ（Activity）が閉じる。画面の中の戻る操作（キーボード・パネル）は後から登録するので先に受ける。
    // 戻る操作の受け口（dispatcher の持ち主）が無い入れ物（プレビューなど）では登録しない（落とさない）。
    val backState = rememberNavigationEventState(currentInfo = NavigationEventInfo.None)
    val latestState by rememberUpdatedState(state)
    val initialTab by rememberUpdatedState(app.initialTab)
    if (LocalNavigationEventDispatcherOwner.current != null) {
        NavigationBackHandler(
            state = backState,
            isBackEnabled = tabs.backToStart(app.initialTab) != null,
            onBackCompleted = { latestState.value.backToStart(initialTab)?.let { latestState.value = it } },
        )
    }
    val outer = currentSduiActionHandler()
    val latestOuter by rememberUpdatedState(outer)
    val latestCanOpen by rememberUpdatedState(canOpen)
    // 届いた URL は、選んでいるタブの navigator から開く（JSON の navigate と同じ。タブの移動もここで決まる）。
    // 開いた値の覚えは、並びが変わって履歴を初めからにしても残す（消していない URL を作り直しで開き直さない）。
    SduiLinkOpener(link) { url ->
        onLink(url, tabNavigator(state, state.value.selected).open(url, app.links, latestCanOpen))
    }
    val holder = rememberSaveableStateHolder()
    val items = rememberSduiAppTabs(app, env)
    // 選んでいるタブのいちばん上の画面の appearance（仕様 1.4 節）、骨格の appearance、テーマの appearance の順で、
    // タブのバーと画面全体（状態バーの文字を含む）の見た目を決める。
    val screenAppearance = remember { SduiScreenAppearance() }
    val appearance = screenAppearance.fixed ?: app.appearance ?: currentSduiTheme()?.appearance
    SduiStatusBarAppearance(screenAppearance.fixed)
    SduiFixedAppearance(appearance) {
        FixedMaterialTheme(appearance) {
            // 骨格の navigationBar（仕様 18 節）。画面ごとの SduiTopAppBar が背景に使う（無ければ今までどおりテーマの背景）。
            val navigationBar = rememberSduiAppNavigationBar(app)
            val barBackground = navigationBar?.background?.let(::composeColor) ?: Color.Unspecified
            // ボタンと題の色（無ければ今までどおりテーマの背景の上の色）。
            val barContent = SduiAppBarContent(
                tint = navigationBar?.tint?.let(::composeColor) ?: Color.Unspecified,
                title = navigationBar?.title?.let(::composeColor) ?: Color.Unspecified,
            )
            CompositionLocalProvider(LocalSduiAppBarBackground provides barBackground, LocalSduiAppBarContent provides barContent) {
                Column(modifier) {
                    // 骨格の tabBar（仕様 18 節）。`@color/…` は今の見た目のテーマの色で引く。無い色は Material 3 の既定のまま。
                    val tabBar = rememberSduiAppTabBar(app)
                    val tint = tabBar?.tint?.let(::composeColor)
                    val background = tabBar?.background?.let(::composeColor)
                    // 切り替えの途中（前のタブが薄れ、次のタブが小さく浮かび上がる間）に透けて見える下地。
                    // タブのバーの背景（ふつうは画面の背景と同じ色）、無ければテーマの背景で塗る（窓の既定の明るい色を見せない）。
                    val underlay = background ?: MaterialTheme.colorScheme.background
                    // 一度開いたタブは、ほかのタブを選んでいる間も画面を残す（戻ったときに読み直さない。SwiftUI の TabView と同じ）。
                    // 選んでいないタブは測らず置かない（描かず、触れず、読み上げにも出ない）。戻る操作は選んでいるタブにだけ効かせる。
                    // 並べ方の印（shape）が変われば初めから（開いたタブも選んでいるものだけ）。
                    val visited = remember(shape) { mutableSetOf<String>() }
                    visited += app.tabs[tabs.selected].id
                    val selectedId = app.tabs[tabs.selected].id
                    val animated = app.tabTransition == SduiAppTabTransition.STANDARD
                    val motion = rememberTabSwitchMotion(shape, selectedId, animated)
                    // 薄れていく途中の前のタブ。置くか・押せるか・読み上げに出すかを決める（値が変わるのは切り替えの始めと 90ms 後だけ）。
                    val latestSelected by rememberUpdatedState(selectedId)
                    val latestAnimated by rememberUpdatedState(animated)
                    val leavingId by remember(motion) { derivedStateOf { motion.frame(latestSelected, latestAnimated).leavingId } }
                    Layout(
                        content = {
                            app.tabs.forEachIndexed { index, tab ->
                                if (tab.id !in visited) return@forEachIndexed
                                // 並びが変わったら、同じ id のタブでも画面と保存した状態を作り直す（古い state を掴んだハンドラを残さない）。
                                key(shape, tab.id) {
                                    // 薄れていく前のタブは、押せず・読み上げにも出さない（不透明度では当たり判定も意味の木も切れない）。
                                    val input = endInputOnLeave(selected = tab.id == selectedId)
                                    Box(Modifier.layoutId(tab.id).then(input).then(if (tab.id == leavingId) InactiveTab else Modifier)) {
                                        TabBackScope(enabled = tab.id == selectedId) {
                                            holder.SaveableStateProvider("$TAB_KEY_PREFIX$generation:${tab.id}") {
                                                // 画面の見た目をホストに伝えるのは、選んでいるタブだけ。
                                                CompositionLocalProvider(
                                                    LocalSduiScreenAppearance provides screenAppearance.takeIf { tab.id == selectedId },
                                                ) {
                                                    TabContent(
                                                        state,
                                                        index,
                                                        tab.id == selectedId,
                                                        topBar,
                                                        screen,
                                                        { latestCanOpen },
                                                        { latestOuter },
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth().weight(1f).background(underlay),
                    ) { measurables, constraints ->
                        // 切り替えの途中は、前のタブ（下）と選んだタブ（上）を重ねて置く。前のタブは薄れ切ったら置かない。
                        // 同じ子を 2 回測ると落ちるので、選んだタブは前のタブとして測らない（tabSwitchStart はそうならないように決めるが、念のため）。
                        val leaving = leavingId?.takeIf { it != selectedId }
                        val under = leaving?.let { id -> measurables.firstOrNull { it.layoutId == id }?.measure(constraints) }
                        val placeable = measurables.firstOrNull { it.layoutId == selectedId }?.measure(constraints)
                        layout(constraints.maxWidth, constraints.maxHeight) {
                            under?.placeWithLayer(0, 0) {
                                val f = motion.frame(selectedId, animated)
                                alpha = f.leavingAlpha
                                scaleX = f.leavingScale
                                scaleY = f.leavingScale
                            }
                            placeable?.placeWithLayer(0, 0) {
                                val f = motion.frame(selectedId, animated)
                                alpha = f.enteringAlpha
                                scaleX = f.enteringScale
                                scaleY = f.enteringScale
                            }
                        }
                    }
                    val itemColors =
                        if (tint == null) {
                            NavigationBarItemDefaults.colors()
                        } else {
                            NavigationBarItemDefaults.colors(
                                selectedIconColor = tint,
                                selectedTextColor = tint,
                                indicatorColor = tint.copy(alpha = tint.alpha * INDICATOR_ALPHA),
                            )
                        }
                    // キーボードを出している間は、タブのバーを出さない（キーボードの上に乗せない。iOS のタブのバーはキーボードの下に隠れる）。
                    // 入力欄の下にバーが重なって隠したり、打っている途中にタブを押してしまったりしないように。
                    val iconImages = rememberSduiTabIconImages(items, tabs.selected)
                    if (!WindowInsets.isImeVisible) {
                        NavigationBar(containerColor = background ?: NavigationBarDefaults.containerColor) {
                            items.forEachIndexed { i, item ->
                                val selected = i == tabs.selected
                                NavigationBarItem(
                                    selected = selected,
                                    onClick = { state.value.select(i)?.let { state.value = it } },
                                    icon = { TabIcon(item, selected, iconImages(item, selected)) },
                                    label = { Text(item.label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                    colors = itemColors,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * 選ばれなくなったタブの中の欄に入力していたら、入力を終える。タブの画面は残すので、放っておくと見えない欄がフォーカスを持ち続け、
 * キーボードが新しいタブの上に残る（キーボードを出している間はタブのバーも出ない）。iOS は画面が窓から外れて閉じる。
 * フォーカスが中に残っているときだけ外すので、移った先の画面がすぐに欄へフォーカスを移していても邪魔しない。
 */
@Composable
private fun endInputOnLeave(selected: Boolean): Modifier {
    val focus = LocalFocusManager.current
    val holding = remember { booleanArrayOf(false) }
    LaunchedEffect(selected) { if (!selected && holding[0]) focus.clearFocus() }
    return Modifier.onFocusChanged { holding[0] = it.hasFocus }
}

/**
 * [enabled] でなければ、中の画面（`NavDisplay`）の戻る操作を止める。NavDisplay は `LocalNavigationEventDispatcherOwner` の
 * dispatcher に登録するので、子の dispatcher を挟んで、選んでいないタブの分を切る（残したタブが OS の戻る操作を取らないように）。
 */
@Composable
internal fun TabBackScope(enabled: Boolean, content: @Composable () -> Unit) {
    val owner = rememberNavigationEventDispatcherOwner(enabled = enabled)
    CompositionLocalProvider(LocalNavigationEventDispatcherOwner provides owner, content = content)
}

/** 1 つのタブの画面の履歴。[index] のタブの履歴を [state] から読み書きする。 */
@Composable
private fun TabContent(
    state: MutableState<SduiTabNavigation>,
    index: Int,
    selected: Boolean,
    topBar: SduiNavigationTopBar,
    screen: @Composable (entry: SduiNavigationStack.Entry, navigator: SduiNavigator) -> Unit,
    latestCanOpen: () -> (String) -> Boolean,
    latestOuter: () -> SduiActionHandler?,
) {
    val intercept = remember(state, index) { tabIntercept(state, index) }
    val navigator = remember(state, index) { tabNavigator(state, index, intercept) }
    // 選んでいないタブの画面は残すが、消えたことにする（iOS の TabView と同じ。仕様 1.1・11 節）。
    val visibility = if (selected) LocalSduiScreenVisibility.current else SduiScreenVisibility.HIDDEN
    CompositionLocalProvider(LocalSduiScreenVisibility provides visibility) {
        NavigationHostContent(
            { state.value.stacks[index] },
            navigator,
            Modifier.fillMaxSize(),
            topBar,
            screen,
            latestCanOpen,
            latestOuter,
            intercept,
            // 選んでいないタブのシートは出さない（シートは別のウィンドウなので、タブを置かなくても画面に出てしまう）。
            showSheets = selected,
        )
    }
}

/**
 * タブの移動になるか（root でタブの最初の画面）はコアが決める。JSON の navigate も、アプリのコードの navigator も、届いた URL も、
 * 同じ判定を通す。選んでいない [index] のタブの画面からの navigate も、コアが選んでいるタブに当てる（18.1 節。完了のモーダルの
 * 「root でマイページ → 注文の履歴」の 2 つ目は、移った先のタブに積む）。
 */
private fun tabIntercept(state: MutableState<SduiTabNavigation>, index: Int): SduiNavigateIntercept =
    { route, params, presentation ->
        if (state.value.switchesTab(route, presentation) || index != state.value.selected) {
            state.value.navigate(route, params, presentation)?.let { state.value = it }
            true
        } else {
            null
        }
    }

/** [index] のタブの履歴を [state] から読み書きする navigator。 */
internal fun tabNavigator(
    state: MutableState<SduiTabNavigation>,
    index: Int,
    intercept: SduiNavigateIntercept = tabIntercept(state, index),
): SduiNavigator =
    SduiNavigator(
        { state.value.stacks[index] },
        { next -> state.value.change(index) { next }?.let { state.value = it } },
        intercept,
    )

/** タブのアイコンとバッジ。取れた画像 [image]（骨格の `iconImage`）があればそれ、無ければ名前の絵。アイコンの名前の決め方はコアの [SduiAppTab.iconName]（アプリの絵か組み込みにあるか）。 */
@Composable
private fun TabIcon(item: SduiAppTab, selected: Boolean, image: ImageBitmap?) {
    val lookup = sduiIconLookup()
    val vector = item.iconName(selected) { lookup(it) != null }?.let(lookup)
    val badge = item.badge
    BadgedBox(badge = { if (badge != null) (if (badge.isEmpty()) Badge() else Badge { Text(badge, maxLines = 1, overflow = TextOverflow.Ellipsis) }) }) {
        // 絵が無いときも、場所を空けて並びを揃える（ラベルは読み上げに使うので、絵には付けない）。
        when {
            image != null -> Icon(image, contentDescription = null, modifier = Modifier.size(24.dp))
            vector != null -> Icon(vector, contentDescription = null)
            else -> Box(Modifier.size(24.dp))
        }
    }
}

/** 薄れていく途中の前のタブ。触れたものを中の画面より先に消費し、意味の木から外す。 */
private val InactiveTab: Modifier =
    Modifier
        .clearAndSetSemantics {}
        .pointerInput(Unit) {
            awaitPointerEventScope {
                while (true) awaitPointerEvent(PointerEventPass.Initial).changes.forEach { it.consume() }
            }
        }

/** コアの色を Compose の色にする。 */
private fun composeColor(c: SduiColor): Color = Color(c.red, c.green, c.blue, c.alpha)

/** 選んだタブの印（溝）の不透明度。`tint` を薄くして敷く（Material 3 の secondaryContainer の役）。 */
private const val INDICATOR_ALPHA = 0.16f

/** 保存の鍵の頭（アプリの鍵とぶつけない）。 */
private const val TAB_KEY_PREFIX = "io.github.flockstead.sdui.tab:"

/**
 * 選んでいるタブと、タブごとの履歴の保存の形。`[並びの印, selected, タブ 0 の履歴, タブ 1 の履歴, …]`（履歴は [saveStack] の形）。
 * 履歴の大きさの上限は、全部のタブで [SduiStateSnapshot.MAX_BYTES] を分け合う（保存の合計を 1 画面ぶんに抑える）。
 * 読めない・並びの印やタブの数が合わないものは、ログに残して初めからにする。
 */
internal fun tabsSaver(roots: List<SduiTabNavigation.Root>, generation: Int): Saver<SduiTabNavigation, ArrayList<Any>> =
    Saver(
        save = { tabs ->
            val each = SduiStateSnapshot.MAX_BYTES / tabs.stacks.size.coerceAtLeast(1)
            ArrayList<Any>().apply {
                add(generation)
                add(tabs.selected)
                tabs.stacks.forEach { add(saveStack(it, maxBytes = each)) }
            }
        },
        restore = { saved ->
            val sameShape = saved.firstOrNull() == generation
            val selected = saved.getOrNull(1) as? Int
            val stacks = saved.drop(2).map { item -> (item as? List<*>)?.filterNotNull()?.let(::restoreStack) }
            val restored =
                if (sameShape && selected != null && stacks.all { it != null }) {
                    SduiTabNavigation.restore(roots, stacks.filterNotNull(), selected)
                } else {
                    null
                }
            restored ?: null.also { Log.w(LOG_TAG, "could not restore the tabs; starting from the initial tab") }
        },
    )

private const val LOG_TAG = "SduiNative"
