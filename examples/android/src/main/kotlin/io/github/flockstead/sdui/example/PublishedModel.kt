package io.github.flockstead.sdui.example

import android.app.Application
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.flockstead.sdui.core.style.SduiTheme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.withContext

/**
 * 公開中の画面の一覧とテーマの取得（取得はアプリのコード。ライブラリは HTTP を叩かない）。
 *
 * 取得は画面に付いた副作用（`LaunchedEffect`）でなく、ここで持つ（#1050）。値は `StateFlow` で出し、見ている画面が合成から
 * 外れたら取得を止める（`WhileSubscribed`）。もう一度合成に入ったら取り直すので、前と同じく「開くたびに取り直す」。値は止めている間も
 * 残るので、開き直したときは前の一覧・テーマがすぐに出る。読む側は `collectAsState()`（合成がある間だけ購読）にし、アプリが裏から
 * 戻っただけでは取り直さない（`collectAsStateWithLifecycle` だと onStop で購読が切れ、戻るたびに全画面の先読みまで走る）。
 *
 * Activity 単位の ViewModel（sdui-json-native のナビゲーションは履歴の項目ごとの持ち主を作らない）。一覧は同時に描かれたもの同士で共有し、
 * テーマは開いたことのある名前ごとに Activity が終わるまで残る（購読が無い間は取得は止まり、最後の値だけが残る）。
 */
internal class PublishedModel(application: Application) : AndroidViewModel(application) {
    /** 公開中の画面の一覧。`names` が `null` なら、まだ一度も読めていない。 */
    data class ScreenList(val names: List<String>? = null, val apps: List<String> = emptyList(), val error: String? = null)

    private val reloads = MutableStateFlow(0)
    private var lastList = ScreenList()

    /** 公開中の画面の一覧。保存した一覧をすぐに出してから取り直す。 */
    @OptIn(ExperimentalCoroutinesApi::class)
    val screens: StateFlow<ScreenList> = reloads
        .flatMapLatest { listFlow() }
        .onEach { lastList = it }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(), ScreenList())

    /** 「読み直す」。 */
    fun reload() {
        reloads.update { it + 1 }
    }

    private fun listFlow() = flow {
        val context = getApplication<Application>()
        var state = lastList.copy(error = null)
        emit(state)
        if (state.names == null) {
            withContext(Dispatchers.IO) { PublishedCache.cachedManifest(context) }?.let { cached ->
                runCatching { manifestNames(cached) }.getOrNull()?.let { state = state.copy(names = it) }
                runCatching { manifestAppNames(cached) }
                    .onFailure { android.util.Log.w("SduiNative", "cached manifest apps are unreadable", it) }
                    .getOrNull()
                    ?.let { state = state.copy(apps = it) }
                emit(state)
            }
        }
        state = try {
            val bytes = withContext(Dispatchers.IO) { PublishedCache.fetchManifest(context) }
            val fresh = manifestNames(bytes)
            if (fresh == null) {
                state.copy(error = "manifest に screens のオブジェクトがありません")
            } else {
                // 全画面と画像を裏で先に取っておく（次に開くときは待たない）。
                PublishedCache.prefetch(context, fresh)
                state.copy(
                    names = fresh,
                    apps = runCatching { manifestAppNames(bytes) }
                        .onFailure { android.util.Log.w("SduiNative", "manifest apps are unreadable", it) }
                        .getOrDefault(emptyList()),
                )
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            state.copy(error = e.toString())
        }
        emit(state)
    }

    private val themes = mutableMapOf<String?, StateFlow<SduiTheme?>>()

    /**
     * 公開中のテーマ（[name] があれば名前付きのテーマ）。保存した版があればすぐに使い、裏で取り直す。
     * まだ公開していない・読めないときは `null`（テーマなしで描く）。
     */
    fun theme(name: String?): StateFlow<SduiTheme?> = themes.getOrPut(name) {
        themeFlow(name).stateIn(viewModelScope, SharingStarted.WhileSubscribed(), null)
    }

    private fun themeFlow(name: String?) = flow {
        val context = getApplication<Application>()
        // テーマのパースもメインスレッドの外で。
        withContext(Dispatchers.IO) { PublishedCache.cachedTheme(context, name) }
            ?.let { bytes -> withContext(Dispatchers.Default) { parsePublishedTheme(bytes) } }
            ?.let { emit(it) }
        // 404（未公開）ならテーマなし（`null` を出す）。中身が JSON として読めない・取れないなら、今のテーマのまま（何も出さない）。
        val fetched: Result<SduiTheme?>? = try {
            val bytes = withContext(Dispatchers.IO) { PublishedCache.fetchTheme(context, name) }
            if (bytes == null) Result.success(null) else withContext(Dispatchers.Default) { parsePublishedTheme(bytes) }?.let { Result.success(it) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // 保存した版（あれば）のまま描く。
            android.util.Log.w("SduiNative", "refresh theme ${name ?: "(default)"} failed", e)
            null
        }
        fetched?.let { emit(it.getOrNull()) }
    }
}

/**
 * 公開中のテーマ。保存した版があればすぐに使い、裏で取り直す（テーマを公開し直したら、アプリを開き直すと新しい版になる）。
 * まだ公開していない・読めないときは `null`（テーマなしで描く）。[name] があれば名前付きのテーマ（アプリの骨格の `theme`）。
 */
@Composable
fun rememberPublishedTheme(name: String? = null): SduiTheme? {
    val model: PublishedModel = viewModel()
    val flow = remember(model, name) { model.theme(name) }
    val theme by flow.collectAsState()
    return theme
}
