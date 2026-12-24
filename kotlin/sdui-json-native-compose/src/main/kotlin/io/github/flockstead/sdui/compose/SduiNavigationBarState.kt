package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ProvidableCompositionLocal
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiContentMode
import io.github.flockstead.sdui.core.document.SduiNavigationBar

/**
 * 画面ドキュメントの `navigation`（仕様 1.4 節）を、画面の外のバー（Material 3 の TopAppBar など）に渡す入れ物。
 *
 * Compose には、画面の中から外のバーを決める標準の仕組みが無い（iOS の `navigationTitle`・`toolbar` に当たるもの）。
 * そこで、バーを描く側がこれを作って [LocalSduiNavigationBarState] で渡し、`SduiView` が評価したバーを書き込む。
 * バーを描く側は [bar] を読んで描き、ボタンが押されたら [tap] を呼ぶ（アクションは画面のモデルで実行する）。
 *
 * ```kotlin
 * val navigationBar = rememberSduiNavigationBarState()
 * Column {
 *     SduiTopAppBar(navigationBar)   // sdui-json-native-compose-navigation。自分で描くなら navigationBar.bar を読む
 *     CompositionLocalProvider(LocalSduiNavigationBarState provides navigationBar) {
 *         SduiView(document)
 *     }
 * }
 * ```
 *
 * ふつうは画面ごとに作る。1 つの入れ物を複数の画面で共有したとき（`Scaffold` の `topBar` を 1 つにして遷移する
 * など）は、いちばん後にコンポジションに入った画面のバーを出す（描き直した順ではない）。その画面が外れると、
 * 残った画面のうち後に入ったものに戻り、どれも無ければ `null` にする。画面の中の部品として描いた入れ子の
 * `SduiView` は書き込まない。
 *
 * 書き込みは描画の後（`SideEffect`）なので、画面を開いた最初の 1 フレームは [bar] が `null`（またはその前の画面のもの）。
 */
@Stable
public class SduiNavigationBarState {
    /**
     * 今の画面のバー。画面の `state` などが変わるたびに評価し直したものになる。
     * 書き込む画面が無い・画面ドキュメントに `navigation` が無いときは `null`（バーの中身はアプリが決める）。
     */
    public var bar: SduiNavigationBar? by mutableStateOf(null)
        private set

    /**
     * 画面の中身が縦にスクロールして、バーの下に潜っているか（仕様 1.4 節の `barStyle: scrollEdge` で、バーに背景を付けるか）。
     * バーを描く側が、画面の中身に `Modifier.nestedScroll(state.nestedScrollConnection)` を付けたときだけ変わる。
     */
    public var isScrolled: Boolean by mutableStateOf(false)
        private set

    /**
     * 今バーを出している画面の中身の印（出している画面が無ければ `null`）。別の画面から戻った・回転したときは同じで、
     * 読み直して中身を作り直すと替わる（中身はスクロールの先頭から始まる）。バーを自分で描いて縮み具合などを保存するとき、
     * 戻った中身に使ってよいかを見分けるのに使う。
     */
    public var contentId: String? by mutableStateOf(null)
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
        val bar: SduiNavigationBar?,
        val contentId: String?,
        val onTap: (SduiNavigationBar.Item) -> Unit,
        val search: SearchHandlers?,
        val imageProvider: SduiImageProvider?,
    )

    /** 今出している画面の画像ローダー（題の画像を、その画面の `image` と同じ仕組みで描く）。 */
    private var imageProvider: SduiImageProvider? by mutableStateOf(null)

    /**
     * 題の文字の代わりに画像（[SduiNavigationBar.titleImage]）を出すか。画像が無い・画面に `imageProvider` が渡されていないときは
     * `false`（[SduiNavigationBar.title] の文字を出す）。
     */
    public val showsTitleImage: Boolean get() = bar?.titleImage != null && imageProvider != null

    /**
     * 題の画像を、画面の `imageProvider` で描く（[showsTitleImage] が `false` なら何も描かない）。バーを自分で描くときは、題の場所に置く。
     * 高さは [SduiNavigationBar.TitleImage.MAX_HEIGHT] まで、幅は `aspectRatio` で決め、入らなければ比を保って縮める。
     * 読み上げは [SduiNavigationBar.title]。
     */
    @Composable
    public fun TitleImage(modifier: Modifier = Modifier) {
        val image = bar?.titleImage ?: return
        val provider = imageProvider ?: return
        val name = bar?.title?.takeIf { it.isNotEmpty() }
        Box(
            modifier
                .heightIn(max = SduiNavigationBar.TitleImage.MAX_HEIGHT.dp)
                .sduiAspectRatio(image.aspectRatio)
                .clearAndSetSemantics {
                    if (name != null) {
                        contentDescription = name
                        role = Role.Image
                    }
                },
            propagateMinConstraints = true,
        ) {
            provider(SduiComponent.Image(image.url, SduiContentMode.FIT, name))
        }
    }

    /** 画面のモデルに渡す、検索欄の入力・確定・打ち消し。 */
    internal class SearchHandlers(
        val current: () -> String?,
        val input: (String) -> Unit,
        val submit: () -> Unit,
        val cancel: () -> Unit,
    )

    /** バーのボタンが押された。今出している画面のモデルで、そのボタンの `onTap` を実行する（画面が無ければ何もしない）。 */
    public fun tap(item: SduiNavigationBar.Item) {
        entries.values.lastOrNull()?.onTap?.invoke(item)
    }

    /**
     * バーの検索欄（[SduiNavigationBar.search]）に [text] が打たれた。今出している画面のモデルで、`bind` の今の値と違えば書き、
     * その後で `onChange` を実行する（`textField` と同じ。画面が無い・検索欄が無ければ何もしない）。
     */
    public fun searchInput(text: String) {
        entries.values.lastOrNull()?.search?.input?.invoke(text)
    }

    /**
     * バーの検索欄の今の文字（`bind` の今の値。今出している画面のモデルの Store から読むので、書いた直後でも古い値を返さない）。
     * 画面が無い・検索欄が無ければ `null`。欄を描く側は、打った後と [SduiNavigationBar.Search.text] が変わったときにこれを読み直し、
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
    internal fun publish(
        owner: Any,
        bar: SduiNavigationBar?,
        contentId: String? = null,
        search: SearchHandlers? = null,
        imageProvider: SduiImageProvider? = null,
        onTap: (SduiNavigationBar.Item) -> Unit,
    ) {
        entries[owner] = Entry(bar, contentId, onTap, search, imageProvider)
        show()
    }

    /** [owner] の画面が外れた。残った画面のうち、後に入ったものを出す。 */
    internal fun clear(owner: Any) {
        if (entries.remove(owner) != null) show()
    }

    /** 今バーを出している画面（[entries] の最後の鍵）。替わったらスクロールの量を数え直す。 */
    private var shownOwner: Any? = null

    /** 保存から戻した量が、どの中身のものか（[contentId]）。最初に出す画面が同じ中身なら引き継ぐ。 */
    private var restoredFor: String? = null

    /** 潜った量を保存する形にする（[rememberSduiNavigationBarState]）。出している画面が無い・潜っていなければ何も保存しない。 */
    internal fun save(): List<Any> {
        val id = contentId
        return if (id == null || scrollOffset == 0f) emptyList() else listOf(id, scrollOffset)
    }

    /** [save] の値から戻す。読めないものは使わない。 */
    internal fun restore(saved: List<Any?>) {
        val id = saved.firstOrNull() as? String ?: return
        val offset = saved.getOrNull(1) as? Float ?: return
        restoredFor = id
        scrollOffset = offset
        isScrolled = offset < -SCROLLED_THRESHOLD
    }

    /**
     * 最後の画面のバーを出す。同じ値なら書かない（バーを描き直させない）。
     * 出す画面が替わったら（別の画面に移った・読み直して中身を作り直した）、中身はスクロールの先頭から始まるので、
     * スクロールした量と [isScrolled] を戻す。保存から戻した後の最初の画面が離れる前と同じ中身なら、
     * 中身も離れる前の位置から始まるので戻さない（離れている間に中身を作り直したら戻す）。
     */
    private fun show() {
        val owner = entries.keys.lastOrNull()
        val id = entries.values.lastOrNull()?.contentId
        if (contentId != id) contentId = id
        if (owner !== shownOwner) {
            shownOwner = owner
            if (id == null || id != restoredFor) {
                scrollOffset = 0f
                if (isScrolled) isScrolled = false
            }
            restoredFor = null
        }
        val provider = entries.values.lastOrNull()?.imageProvider
        if (imageProvider !== provider) imageProvider = provider
        val next = entries.values.lastOrNull()?.bar
        if (bar != next) bar = next
    }
}

/** これより多く潜ったら、スクロールしたとみなす（px。指の震えで背景が点かないように）。 */
private const val SCROLLED_THRESHOLD = 0.5f

private val BAR_STATE_SAVER = listSaver<SduiNavigationBarState, Any>(
    save = { it.save() },
    restore = { saved -> SduiNavigationBarState().apply { restore(saved) } },
)

/** 画面ごとの [SduiNavigationBarState] を作る。別の画面から戻ったときは、中身がバーの下に潜っていた量を引き継ぐ。 */
@Composable
public fun rememberSduiNavigationBarState(): SduiNavigationBarState =
    rememberSaveable(saver = BAR_STATE_SAVER) { SduiNavigationBarState() }

/** `SduiView` がバーを書き込む先。既定は `null`（どこにも書かない）。 */
public val LocalSduiNavigationBarState: ProvidableCompositionLocal<SduiNavigationBarState?> =
    staticCompositionLocalOf { null }
