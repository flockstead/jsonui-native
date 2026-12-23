package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ProvidableCompositionLocal
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import io.github.flockstead.jsonui.core.document.JsonUINavigationBar

/**
 * 画面ドキュメントの `navigation`（仕様 1.4 節）を、画面の外のバー（Material 3 の TopAppBar など）に渡す入れ物。
 *
 * Compose には、画面の中から外のバーを決める標準の仕組みが無い（iOS の `navigationTitle`・`toolbar` に当たるもの）。
 * そこで、バーを描く側がこれを作って [LocalJsonUINavigationBarState] で渡し、`JsonUIView` が評価したバーを書き込む。
 * バーを描く側は [bar] を読んで描き、ボタンが押されたら [tap] を呼ぶ（アクションは画面のモデルで実行する）。
 *
 * ```kotlin
 * val navigationBar = rememberJsonUINavigationBarState()
 * Column {
 *     JsonUITopAppBar(navigationBar)   // jsonui-compose-navigation。自分で描くなら navigationBar.bar を読む
 *     CompositionLocalProvider(LocalJsonUINavigationBarState provides navigationBar) {
 *         JsonUIView(document)
 *     }
 * }
 * ```
 *
 * ふつうは画面ごとに作る。1 つの入れ物を複数の画面で共有したとき（`Scaffold` の `topBar` を 1 つにして遷移する
 * など）は、いちばん後にコンポジションに入った画面のバーを出す（描き直した順ではない）。その画面が外れると、
 * 残った画面のうち後に入ったものに戻り、どれも無ければ `null` にする。画面の中の部品として描いた入れ子の
 * `JsonUIView` は書き込まない。
 *
 * 書き込みは描画の後（`SideEffect`）なので、画面を開いた最初の 1 フレームは [bar] が `null`（またはその前の画面のもの）。
 */
@Stable
public class JsonUINavigationBarState {
    /**
     * 今の画面のバー。画面の `state` などが変わるたびに評価し直したものになる。
     * 書き込む画面が無い・画面ドキュメントに `navigation` が無いときは `null`（バーの中身はアプリが決める）。
     */
    public var bar: JsonUINavigationBar? by mutableStateOf(null)
        private set

    /**
     * 画面の中身が縦にスクロールして、バーの下に潜っているか（仕様 1.4 節の `barStyle: scrollEdge` で、バーに背景を付けるか）。
     * バーを描く側が、画面の中身に `Modifier.nestedScroll(state.nestedScrollConnection)` を付けたときだけ変わる。
     */
    public var isScrolled: Boolean by mutableStateOf(false)
        private set

    /** 中身が上へスクロールした量（px。0 が先頭、負が下へ潜った量）。 */
    private var scrollOffset = 0f

    /**
     * 画面の中身のスクロールを受けて [isScrolled] を決める（中の `scroll`・`list` が実際に動いた量を足し合わせる）。
     * `scrollTo` のようにスクロールの連鎖を通らない動きは数えない。
     */
    public val nestedScrollConnection: NestedScrollConnection = object : NestedScrollConnection {
        override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
            // 子が上向きの量を使い切れなかったら、中身は先頭にある（データが減って先頭に詰められたときも、引けば戻る）。
            scrollOffset = if (available.y > 0f) 0f else (scrollOffset + consumed.y).coerceAtMost(0f)
            val scrolled = scrollOffset < -SCROLLED_THRESHOLD
            if (scrolled != isScrolled) isScrolled = scrolled
            return Offset.Zero
        }
    }

    /** 書き込んでいる画面の、コンポジションに入った順（最初の書き込みの順）。最後のものを出す。 */
    private val entries = LinkedHashMap<Any, Entry>()

    private class Entry(
        val bar: JsonUINavigationBar?,
        val onTap: (JsonUINavigationBar.Item) -> Unit,
        val search: SearchHandlers?,
    )

    /** 画面のモデルに渡す、検索欄の入力・確定・打ち消し。 */
    internal class SearchHandlers(
        val current: () -> String?,
        val input: (String) -> Unit,
        val submit: () -> Unit,
        val cancel: () -> Unit,
    )

    /** バーのボタンが押された。今出している画面のモデルで、そのボタンの `onTap` を実行する（画面が無ければ何もしない）。 */
    public fun tap(item: JsonUINavigationBar.Item) {
        entries.values.lastOrNull()?.onTap?.invoke(item)
    }

    /**
     * バーの検索欄（[JsonUINavigationBar.search]）に [text] が打たれた。今出している画面のモデルで、`bind` の今の値と違えば書き、
     * その後で `onChange` を実行する（`textField` と同じ。画面が無い・検索欄が無ければ何もしない）。
     */
    public fun searchInput(text: String) {
        entries.values.lastOrNull()?.search?.input?.invoke(text)
    }

    /**
     * バーの検索欄の今の文字（`bind` の今の値。今出している画面のモデルの Store から読むので、書いた直後でも古い値を返さない）。
     * 画面が無い・検索欄が無ければ `null`。欄を描く側は、打った後と [JsonUINavigationBar.Search.text] が変わったときにこれを読み直し、
     * 表示と違えば合わせる（`onChange` が書き戻したときなど）。
     */
    public fun searchText(): String? = entries.values.lastOrNull()?.search?.current?.invoke()

    /** バーの検索欄の確定キー（検索）が押された。今出している画面のモデルで `onSubmit` を実行する。 */
    public fun searchSubmit() {
        entries.values.lastOrNull()?.search?.submit?.invoke()
    }

    /**
     * バーの検索欄を打ち消した（Android の欄の頭の ←。iOS のキャンセルに当たる）。今出している画面のモデルで、欄を空にし
     * （空でなければ `bind` に書いて `onChange`）、その後で `onCancel` を実行する。キーボードを下げるのは描く側。
     */
    public fun searchCancel() {
        entries.values.lastOrNull()?.search?.cancel?.invoke()
    }

    /** [owner] の画面のバーを書き込む。初めての画面は後ろに積む（描き直しでは順を変えない）。 */
    internal fun publish(owner: Any, bar: JsonUINavigationBar?, search: SearchHandlers? = null, onTap: (JsonUINavigationBar.Item) -> Unit) {
        entries[owner] = Entry(bar, onTap, search)
        show()
    }

    /** [owner] の画面が外れた。残った画面のうち、後に入ったものを出す。 */
    internal fun clear(owner: Any) {
        if (entries.remove(owner) != null) show()
    }

    /** 今バーを出している画面（[entries] の最後の鍵）。替わったらスクロールの量を数え直す。 */
    private var shownOwner: Any? = null

    /**
     * 最後の画面のバーを出す。同じ値なら書かない（バーを描き直させない）。
     * 出す画面が替わったら（別の画面に移った・読み直して中身を作り直した）、中身はスクロールの先頭から始まるので、
     * スクロールした量と [isScrolled] を戻す。
     */
    private fun show() {
        val owner = entries.keys.lastOrNull()
        if (owner !== shownOwner) {
            shownOwner = owner
            scrollOffset = 0f
            if (isScrolled) isScrolled = false
        }
        val next = entries.values.lastOrNull()?.bar
        if (bar != next) bar = next
    }
}

/** これより多く潜ったら、スクロールしたとみなす（px。指の震えで背景が点かないように）。 */
private const val SCROLLED_THRESHOLD = 0.5f

/** 画面ごとの [JsonUINavigationBarState] を作る。 */
@Composable
public fun rememberJsonUINavigationBarState(): JsonUINavigationBarState = remember { JsonUINavigationBarState() }

/** `JsonUIView` がバーを書き込む先。既定は `null`（どこにも書かない）。 */
public val LocalJsonUINavigationBarState: ProvidableCompositionLocal<JsonUINavigationBarState?> =
    staticCompositionLocalOf { null }
