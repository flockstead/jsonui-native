package io.github.flockstead.jsonui.example

import android.os.SystemClock
import android.util.Log
import androidx.activity.compose.ReportDrawn
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.flockstead.jsonui.compose.JsonUIConfiguration
import io.github.flockstead.jsonui.compose.JsonUIView
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.JsonUIColorScheme
import io.github.flockstead.jsonui.core.style.JsonUITheme
import io.github.flockstead.jsonui.serialization.JsonUIValueSerializer
import io.github.flockstead.jsonui.serialization.jsonUIValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable

/**
 * Web エディタで公開した画面の配信元（`tools/hosting` の Worker）。
 * `GET /v1/manifest` で公開中の画面の一覧、`GET /v1/screens/<名前>` で画面の JSON、`GET /v1/theme` で公開中のテーマを返す。
 */
internal const val PUBLISHED_BASE_URL = "https://jsonui-cdn.jsonui.workers.dev/v1"

/** 配信の画面名として受け付ける形（`tools/hosting` の `SCREEN_NAME` と同じ）。 */
private val SCREEN_NAME = Regex("^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")

/** manifest の画面名（形が違えば `null`。画面名の形でないキーは出さない。履歴と URL に入れるため）。 */
internal fun manifestNames(bytes: ByteArray): List<String>? =
    JsonValue.parse(bytes)["screens"]?.objectValue?.keys?.filter(::isPublishedScreenName)?.sorted()

/** `navigate` の `route` が、配信の画面名の形か（エディタは遷移を `{"type":"navigate","route":"<画面名>"}` で書く）。 */
internal fun isPublishedScreenName(route: String): Boolean = SCREEN_NAME.matches(route)

/**
 * 公開中の画面の一覧。開くたび・「読み直す」を押すたびに manifest を取り直す（取得はアプリのコード）。
 * 配信は 30 秒までキャッシュされるので、公開してすぐは前の版が見えることがある。
 */
@Composable
fun PublishedScreenList(open: (String) -> Unit) {
    val model: PublishedModel = viewModel()
    val state by model.screens.collectAsState()
    val names = state.names
    val apps = state.apps
    val error = state.error
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(8.dp)) {
            Text("Web エディタで公開した画面", Modifier.weight(1f).padding(8.dp))
            Button(onClick = model::reload) { Text("読み直す") }
        }
        error?.let { Text("読めませんでした: $it", Modifier.padding(16.dp)) }
        val list = names
        when {
            list == null && error == null -> LoadingIndicator()
            list != null && list.isEmpty() -> Text("公開中の画面はまだありません。エディタで「公開」すると、ここに出ます。", Modifier.padding(16.dp))
            list != null -> LazyColumn(Modifier.fillMaxSize()) {
                // 公開したアプリ（下のタブのある 1 本のアプリ）を先に出す。
                items(apps) { name ->
                    Column {
                        Text("アプリ: $name", Modifier.fillMaxWidth().clickable { open(APP_ROUTE_PREFIX + name) }.padding(16.dp))
                        HorizontalDivider()
                    }
                }
                items(list) { name ->
                    Column {
                        Text(name, Modifier.fillMaxWidth().clickable { open(name) }.padding(16.dp))
                        HorizontalDivider()
                    }
                }
            }
        }
    }
}

/**
 * 公開中の画面を 1 つ描く。保存した版があればすぐに出し、裏で取り直して、中身が変わっていたら差し替える
 * （エディタで公開し直したら、開き直すと新しい版になる）。
 *
 * `params` は、この画面を開いた `navigate` の `params`。式の `env.route` に入れる（`env.route.id` のように読む）。
 * オブジェクトでなければ（一覧から開いたときなど）`env.route` は空のオブジェクト。
 * `theme` は公開中のテーマ（[rememberPublishedTheme]）。画面の `@color/…` などはこれで引く。
 */
@Composable
fun PublishedScreen(name: String, params: JsonValue = JsonValue.Null, theme: JsonUITheme? = null, onLoaded: (JsonUIDocument) -> Unit = {}) {
    val context = LocalContext.current
    var document by remember(name) { mutableStateOf<JsonUIDocument?>(null) }
    var error by remember(name) { mutableStateOf<String?>(null) }
    // アプリが持つ数（`env.cartCount` など）。カートの画面はこれが変わったら取り直す（`reloadOn`）。タブの裏にいる間に
    // 変わっても、前に出たときに取り直す（仕様 11 節）。
    val counts by AppCounts.current.collectAsState()
    // 描き直しのたびに作り直さない（同じ値でも、作り直すとデータの取り直しになりうる）。
    val env = remember(params, counts) { publishedEnv(params, counts) }
    LaunchedEffect(name) {
        // 部品の束の部品も使えるように、画面より先に束を用意する（初めての 1 回だけ取る）。
        val started = SystemClock.uptimeMillis()
        val library = PublishedComponents.library(context)
        val libraryMs = SystemClock.uptimeMillis() - started
        val cached = withContext(Dispatchers.IO) { PublishedCache.cachedScreen(context, name) }
        val parseStarted = SystemClock.uptimeMillis()
        // パースはメインスレッドの外で（大きな画面ではパースに時間がかかり、メインで読むと画面が止まる）。
        cached?.let { bytes ->
            withContext(Dispatchers.Default) { runCatching { JsonUIDocument.parse(bytes, library) } }
                .onFailure { android.util.Log.w("JsonUI", "cached $name is unreadable", it) }
                .getOrNull()
                ?.let { document = it }
        }
        // 測るスクリプト（scripts/measure-android.sh）が読む。部品の束の取得待ちと、保存した版のパースの時間（cached=0 は保存した版が
        // 無く、中身までに画面の取得待ちが入る回。スクリプトは数えない）。
        Log.i(
            "JsonUIPerf",
            "screen=$name cached=${if (cached != null) 1 else 0} library=$libraryMs parse=${SystemClock.uptimeMillis() - parseStarted}",
        )
        try {
            val bytes = withContext(Dispatchers.IO) { PublishedCache.fetchScreen(context, name) }
            // 同じ中身なら作り直さない（入力中の state を消さない）。
            if (cached == null || !bytes.contentEquals(cached) || document == null) {
                document = withContext(Dispatchers.Default) { JsonUIDocument.parse(bytes, library) }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // 保存した版を出せていれば、取り直しの失敗はログだけにする。
            if (document == null) error = e.toString() else android.util.Log.w("JsonUI", "refresh $name failed", e)
        }
    }
    val current = document
    when {
        current != null -> {
            LaunchedEffect(current) { onLoaded(current) }
            // 中身を描いたことを OS に知らせる（測るスクリプトが「Fully drawn」の時間を読む）。
            ReportDrawn()
            JsonUIConfiguration(theme = theme) { JsonUIView(current, Modifier.fillMaxSize().testTag(publishedScreenTag(name)), env = env) }
        }
        error != null -> Text("$name を読めませんでした: $error", Modifier.padding(16.dp))
        else -> LoadingIndicator()
    }
}

/** 読み込んで描いている公開画面の印（端末の煙テストが、開けたかを見る。#1143）。 */
internal fun publishedScreenTag(name: String): String = "published:$name"

/** 取得を待つ間の表示。文字ではなく、画面の中央に OS 標準のくるくるを出す（iOS の見本の `ProgressView` と同じ）。 */
@Composable
internal fun LoadingIndicator() {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
}

/** 公開画面の式の `env`（型で書く。iOS の `ScreenEnv` と同じ形）。 */
@Serializable
internal data class ScreenEnv(
    /** 開いたときの `params`（オブジェクトでなければ空）。JsonUI の値は [JsonUIValueSerializer] でそのまま入れる。 */
    @Serializable(with = JsonUIValueSerializer::class) val route: JsonValue,
    /** 見本なので `ja`。 */
    val locale: String,
    /** カートの点数（タブのバッジと同じ値。カートの画面の `reloadOn`）。 */
    val cartCount: Int,
)

/** 公開画面の式の `env`。`route` は JSON から来た値なので、JSON にできないことは無い。 */
internal fun publishedEnv(params: JsonValue, counts: AppCounts = AppCounts()): JsonValue = jsonUIValue(
    ScreenEnv(
        route = params as? JsonValue.Object ?: JsonValue.Object(emptyMap()),
        locale = "ja",
        cartCount = counts.cartCount,
    ),
)

/** テーマの JSON を読む。JSON として不正なら `null`（ほかの問題は報告に流して、読めた分を使う）。 */
internal fun parsePublishedTheme(bytes: ByteArray): JsonUITheme? =
    runCatching { JsonValue.parse(bytes) }
        .onFailure { android.util.Log.w("JsonUI", "theme is not JSON", it) }
        .getOrNull()
        ?.let { JsonUITheme.parse(it, report = { issue -> android.util.Log.w("JsonUI", issue.toString()) }) }

/**
 * 画面のいちばん外のノードの `background` の色。色の文字列か、`theme` にある `@color/<名前>` なら、その色
 * （式なら `null`）。`system` のテーマは、[dark]（端末がダークか）で引く色を決める。
 * `style`（名前付きスタイル）や型ごとの既定スタイルから来る背景は見ない。
 */
internal fun rootBackground(document: JsonUIDocument, theme: JsonUITheme?, dark: Boolean = false): Color? {
    val value = document.body.props["background"]?.stringValue ?: return null
    val color = if (value.startsWith("@color/")) {
        theme?.let { it.resolved(it.colorScheme(if (dark) JsonUIColorScheme.DARK else JsonUIColorScheme.LIGHT)).colors[value.removePrefix("@color/")] }
    } else {
        JsonUIColor.parse(value)
    }
    return color?.let { Color(it.red, it.green, it.blue, it.alpha) }
}
