package io.github.flockstead.jsonui.example

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.compose.JsonUIConfiguration
import io.github.flockstead.jsonui.compose.navigation.JsonUITabHost
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIAppDocument
import io.github.flockstead.jsonui.core.style.JsonUIAppearance
import io.github.flockstead.jsonui.core.style.JsonUIColorScheme
import io.github.flockstead.jsonui.core.style.JsonUITheme
import io.github.flockstead.jsonui.serialization.jsonUIValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable

/** 一覧から開く、公開したアプリの履歴の名前の頭（`app:<アプリ名>`）。 */
internal const val APP_ROUTE_PREFIX = "app:"

/** `app:<アプリ名>` の形か（アプリ名は画面名と同じ形。URL とファイル名に入れるので、ほかの形は開かない）。 */
internal fun isPublishedAppRoute(route: String): Boolean =
    route.startsWith(APP_ROUTE_PREFIX) && isPublishedScreenName(route.removePrefix(APP_ROUTE_PREFIX))

/** manifest の `apps`（公開中のアプリの骨格）の名前。無ければ空。 */
internal fun manifestAppNames(bytes: ByteArray): List<String> =
    JsonValue.parse(bytes)["apps"]?.objectValue?.keys?.filter(::isPublishedScreenName)?.sorted().orEmpty()

/**
 * Web エディタで公開したアプリを 1 本のアプリとして描く。骨格（`/v1/apps/<名前>`）の下のタブを `JsonUITabHost` で並べ、
 * タブの画面と、そこから `navigate` で開く画面は、公開画面（[PublishedScreen]）で描く。保存した骨格があればすぐに出し、
 * 裏で取り直す（タブの並びが変わったら初めから）。
 * [onEdgeColor] には、状態バーと下のジェスチャーの帯に塗る色（骨格の `tabBar.background`）を渡す（閉じたら `null`）。
 * [link] は OS から届いた URL。骨格の `links` で引いて選んでいるタブから開き、開けたかを [onLink] に返す。
 */
@Composable
fun PublishedApp(
    name: String,
    theme: JsonUITheme?,
    link: String? = null,
    onLink: (url: String, opened: Boolean) -> Unit = { _, _ -> },
    onEdgeColor: (Color?) -> Unit = {},
) {
    val context = LocalContext.current
    var app by remember(name) { mutableStateOf<JsonUIAppDocument?>(null) }
    var error by remember(name) { mutableStateOf<String?>(null) }
    LaunchedEffect(name) {
        if (!isPublishedScreenName(name)) {
            error = "アプリの名前の形ではありません"
            return@LaunchedEffect
        }
        withContext(Dispatchers.IO) { PublishedCache.cachedApp(context, name) }?.let { bytes ->
            withContext(Dispatchers.Default) { runCatching { JsonUIAppDocument.parse(bytes) } }
                .onFailure { android.util.Log.w("JsonUI", "cached app $name is unreadable", it) }
                .getOrNull()
                ?.let { app = it }
        }
        try {
            val bytes = withContext(Dispatchers.IO) { PublishedCache.fetchApp(context, name) }
            val fresh = withContext(Dispatchers.Default) { JsonUIAppDocument.parse(bytes) }
            fresh.issues.forEach { android.util.Log.w("JsonUI", "app $name: $it") }
            if (fresh != app) app = fresh
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // 保存した版を出せていれば、取り直しの失敗はログだけにする。
            if (app == null) error = e.toString() else android.util.Log.w("JsonUI", "refresh app $name failed", e)
        }
    }
    val current = app
    // 骨格が `theme` を書いていれば、その名前のテーマ（届くまでは既定のテーマ）。書いていなければ既定のテーマ。
    val named = current?.theme?.let { rememberNamedTheme(it) }
    val appTheme = if (current?.theme != null) named ?: theme else theme
    // アプリが持つカートの点数（タブのバッジの `env.cartCount`）。
    val counts by AppCounts.current.collectAsState()
    val appEnv = remember(counts.cartCount) { jsonUIValue(AppEnv(unread = 3, locale = "ja", cartCount = counts.cartCount)) }
    // バーの色の `@color/…` は、骨格の appearance（無ければテーマの appearance、それも無ければ端末）の見た目で引く。
    val system = if (isSystemInDarkTheme()) JsonUIColorScheme.DARK else JsonUIColorScheme.LIGHT
    val scheme = when (current?.appearance ?: appTheme?.appearance) {
        JsonUIAppearance.LIGHT -> JsonUIColorScheme.LIGHT
        JsonUIAppearance.DARK -> JsonUIColorScheme.DARK
        JsonUIAppearance.SYSTEM, null -> system
    }
    val edge = current?.tabBar?.resolved(appTheme, scheme)?.background?.let { Color(it.red, it.green, it.blue, it.alpha) }
    val latestOnEdgeColor by rememberUpdatedState(onEdgeColor)
    DisposableEffect(edge) {
        latestOnEdgeColor(edge)
        onDispose { latestOnEdgeColor(null) }
    }
    when {
        // タブのバーの `@color/…` を引けるよう、公開中のテーマを渡す（中の画面は PublishedScreen が自分で渡す）。
        current != null -> JsonUIConfiguration(theme = appTheme) {
            JsonUITabHost(
                current,
                Modifier.fillMaxSize(),
                env = appEnv,
                canOpen = ::isPublishedScreenName,
                link = link,
                onLink = onLink,
            ) { entry, _ ->
                PublishedScreen(entry.route, entry.params, appTheme)
            }
        }
        error != null -> {
            Text("$name を読めませんでした: $error", Modifier.statusBarsPadding().padding(16.dp))
            // 骨格を読めなければ、届いた URL はこのアプリでは開けない。開けなかったと返して消してもらう（持ったままだと、
            // 閉じた後に一覧のホストが開いてしまう）。
            val latestOnLink by rememberUpdatedState(onLink)
            LaunchedEffect(link) { link?.let { latestOnLink(it, false) } }
        }
        // 読み込み中に届いた URL は持っておき、骨格が届いたら JsonUITabHost が最初に出たときに開く。
        else -> LoadingIndicator()
    }
}

/**
 * タブのラベル・バッジの式の `env`（型で書く。iOS の `AppEnv` と同じ形）。見本では未読の件数を固定で入れ、カートの点数を
 * [AppCounts] から入れる（本物のアプリでは、サーバの未読の件数・カートの点数などを入れる）。
 * 数と文字だけなので JSON にできる（できない値を入れると、jsonUIValue が投げる）。
 */
@Serializable
private data class AppEnv(val unread: Int, val locale: String, val cartCount: Int)

/** 名前付きのテーマ（[rememberPublishedTheme] の名前付き）。骨格の `theme` が変わったら取り直す。 */
@Composable
private fun rememberNamedTheme(name: String): JsonUITheme? = rememberPublishedTheme(name)
