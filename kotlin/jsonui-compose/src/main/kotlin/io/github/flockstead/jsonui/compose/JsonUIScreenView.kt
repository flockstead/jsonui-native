package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.LocalSaveableStateRegistry
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.component.JsonUIAsyncPhase
import io.github.flockstead.jsonui.core.document.JsonUIComponentLibrary
import io.github.flockstead.jsonui.core.document.JsonUIScreenCache
import io.github.flockstead.jsonui.core.document.JsonUIScreenLoader
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.util.UUID

/**
 * 画面のドキュメントをサーバから取得して描くエントリポイント（`docs/spec/screen-loading.md`）。
 *
 * ```kotlin
 * val request = remember { JsonValue.parse("""{"screen": "home"}""") }
 * JsonUIConfiguration(dataFetcher = remember(apiClient) { MyFetcher(apiClient) }) {
 *     JsonUIScreenView(request, cache = screenCache, maxAge = 300.0, fallback = bundledHome)
 * }
 * ```
 *
 * [request] を [JsonUIConfiguration] の `dataFetcher` に渡して取得し、キャッシュ・フォールバックと合わせて
 * [JsonUIScreenLoader] が出すものを決めます。出すドキュメントがあれば [JsonUIView] で描き、無ければ `asyncPlaceholder` の
 * `LOADING` / `ERROR` を描きます（無ければ `LOADING` は既定の回る弧、`ERROR` は何も描かない）。
 * `ERROR` に渡る `retry` を呼ぶと取得し直します。
 * コンポジションに入ったら読み、外れたら取得を止めます。
 *
 * 読み込み役は [JsonUIView] のモデルと同じく画面の履歴（`ViewModelStoreOwner`）に置くので、回転・履歴から戻ったときも
 * 出していたドキュメントのまま続きます。ドキュメントが差し替わる（キャッシュの後に新しいものが届いた など）と、
 * 中の [JsonUIView] を作り直します（`state` も初めから）。[request]・[cache]・[maxAge]・[fallback]・[componentLibrary] が
 * 変わったら読み込み役を作り直す（束は中身で比べる）ので、`remember` したものを渡してください。引っ張って更新はまだ付けていません。
 *
 * @param request fetcher に渡すリクエストで、キャッシュの鍵。
 * @param cache キャッシュ。`null` なら読まず・書かない。
 * @param maxAge キャッシュを新しいとみなす秒数。`null` なら、キャッシュを出しても必ず取得し直す。
 * @param fallback 取得に失敗し、キャッシュも無いときに出すドキュメント（アプリに同梱したもの）。
 * @param componentLibrary 画面をパースするときに使う部品の束（[JsonUIComponentLibrary]。仕様 1.6 節）。取得・キャッシュ・
 *   フォールバックのどれにも使う。束の [JsonUIComponentLibrary.issues] は流さない（束を読んだアプリが流す）。
 * @param env 式の `env`（[JsonUIView] と同じ）。
 */
@Composable
public fun JsonUIScreenView(
    request: JsonValue,
    modifier: Modifier = Modifier,
    cache: JsonUIScreenCache? = null,
    maxAge: Double? = null,
    fallback: JsonValue? = null,
    componentLibrary: JsonUIComponentLibrary = JsonUIComponentLibrary.EMPTY,
    env: JsonValue = JsonValue.Object(emptyMap()),
) {
    val settings = settingsWithReporter()
    val config = ScreenConfig(request, cache, maxAge, fallback, componentLibrary)
    val owner = LocalViewModelStoreOwner.current
    val entry = if (owner != null) {
        // 呼び出しの場所ごとの鍵（回転・履歴に戻ったときも同じ鍵が戻る）。
        val key = rememberSaveable { SCREEN_KEY_PREFIX + UUID.randomUUID() }
        val registry = LocalSaveableStateRegistry.current
        val holder = viewModel(viewModelStoreOwner = owner, key = SCREEN_HOLDER_KEY) { JsonUIScreenLoaderHolder() }
        val retained = remember(holder, key, config) { holder.entry(key, config) }
        // 外れるときに状態が保存されたか（画面の履歴・回転）を見て、保存されなければ（もう戻らない）読み込み役を捨てる。
        DisposableEffect(holder, key, retained) {
            var saved = false
            registry?.consumeRestored(key)
            val provider = registry?.registerProvider(key) {
                saved = true
                key
            }
            onDispose { holder.release(key, retained, saved = { saved }, done = { provider?.unregister() }) }
        }
        retained
    } else {
        // 持ち主が無い（プレビューなど）ときは、コンポジションにある間だけ持つ。
        val scope = rememberCoroutineScope()
        remember(config) { ScreenEntry(config, scope) }
    }
    // 次の取得・報告が、今のアプリの fetcher・報告先を使うようにする。描画の中で書く（SideEffect は DisposableEffect の
    // 後に走るので、初めの start() に間に合わない）。描き直しの合図ではない、ただの参照の差し替え。
    entry.services.fetcher = settings.dataFetcher
    entry.services.report = settings.issueReporter
    DisposableEffect(entry) {
        entry.loader.start()
        onDispose { entry.loader.stop() }
    }
    val snapshot by entry.loader.snapshot.collectAsState()
    val document = snapshot.document
    when (val phase = snapshot.asyncPhase) {
        JsonUIAsyncPhase.CONTENT -> if (document != null) {
            key(snapshot.documentRevision) { JsonUIView(document, modifier, env) }
        }
        else -> Box(modifier, contentAlignment = Alignment.Center) {
            val placeholder = settings.asyncPlaceholder
            val retry = remember(entry) { { entry.loader.refresh() } }
            when {
                placeholder != null -> placeholder(phase, retry)
                phase == JsonUIAsyncPhase.LOADING -> JsonUISpinner()
                else -> Unit
            }
        }
    }
}

/** 読み込み役を作り直すかを決める値（どれかが変われば作り直す）。 */
internal data class ScreenConfig(
    val request: JsonValue,
    val cache: JsonUIScreenCache?,
    val maxAge: Double?,
    val fallback: JsonValue?,
    val componentLibrary: JsonUIComponentLibrary,
)

/** 読み込み役が次に呼ぶ、アプリの fetcher と報告先（描き直しの合図にしない）。 */
internal class CurrentScreenServices {
    @Volatile var fetcher: JsonUIDataFetcher? = null

    @Volatile var report: JsonUIIssueReporter? = null
}

/** 1 つの呼び出しの場所の読み込み役と、それが呼ぶアプリのもの。 */
internal class ScreenEntry(val config: ScreenConfig, scope: CoroutineScope) {
    val services = CurrentScreenServices()
    val loader: JsonUIScreenLoader

    init {
        val screen = config
        // 報告は取り消されないメインスレッドの順番で流す（作るときの報告は描画の中、書き込みの失敗は画面が外れた後にも来る）。
        val report: JsonUIIssueReporter = { issue -> MAIN.post { services.report?.invoke(issue) } }
        loader = JsonUIScreenLoader(
            screen.request, { services.fetcher }, scope, screen.cache, screen.maxAge, screen.fallback, report,
            screen.componentLibrary,
        )
    }
}

/** 読み込み役を、画面の履歴（`ViewModelStoreOwner`）に置く入れ物。呼び出しの場所（保存される鍵）ごとに持つ。 */
internal class JsonUIScreenLoaderHolder : ViewModel() {
    private val entries = HashMap<String, ScreenEntry>()

    /** 外れた後の確かめを、描画の後の順番で行う（`viewModelScope` の `Main.immediate` だとその場で走る）。 */
    private val scope = CoroutineScope(viewModelScope.coroutineContext + Dispatchers.Main)

    /** [key] の場所の読み込み役を返す。設定が同じなら今のものを返し、違えば前のものを止めて作り直す。 */
    fun entry(key: String, config: ScreenConfig): ScreenEntry {
        val current = entries[key]
        if (current != null && current.config == config) return current
        current?.loader?.stop()
        return ScreenEntry(config, viewModelScope).also { entries[key] = it }
    }

    /** [key] の場所が外れた。保存されていなければ（もう戻らない）読み込み役を止めて捨てる。 */
    fun release(key: String, entry: ScreenEntry, saved: () -> Boolean, done: () -> Unit) {
        scope.launch {
            done()
            if (!saved() && entries[key] === entry) {
                entries.remove(key)
                entry.loader.stop()
            }
        }
    }

    override fun onCleared() {
        entries.values.forEach { it.loader.stop() }
        entries.clear()
    }
}

private const val SCREEN_HOLDER_KEY = "io.github.flockstead.jsonui.screens"
private const val SCREEN_KEY_PREFIX = "io.github.flockstead.jsonui.screen:"
