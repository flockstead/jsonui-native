package io.github.flockstead.jsonui.example

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat
import io.github.flockstead.jsonui.compose.JsonUIConfiguration
import io.github.flockstead.jsonui.compose.map.JsonUIGoogleMap
import io.github.flockstead.jsonui.compose.navigation.JsonUINavigationHost
import io.github.flockstead.jsonui.compose.navigation.JsonUITopAppBar
import io.github.flockstead.jsonui.compose.video.JsonUIMedia3Video
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIActionHandler
import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.action.JsonUIError
import io.github.flockstead.jsonui.core.document.JsonUIAction
import io.github.flockstead.jsonui.core.document.JsonUIDeepLinks
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.style.JsonUITheme
import io.github.flockstead.jsonui.serialization.JsonUIAppRoute
import io.github.flockstead.jsonui.serialization.JsonUIAppRouteMatch
import io.github.flockstead.jsonui.serialization.jsonUIAppActions
import io.github.flockstead.jsonui.serialization.jsonUIAppRoutes
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** Web エディタで公開した画面（配信）の一覧の名前。 */
private const val PUBLISHED = "Web エディタで公開した画面"

/**
 * サンプルアプリ。最初の画面は区切りの一覧（[HOME_SECTIONS]）で、選んだら、その画面・アプリを描く（戻るで一覧に戻る）。
 * 遷移はライブラリ標準の `JsonUINavigationHost`（Navigation 3）に任せる。進む・戻るは Material の標準のアニメーションと
 * 予測型の戻るジェスチャー、`presentation: "modal"` の画面は下から出して × で閉じる。JSON の `navigate` も一覧のタップも、
 * 同じ履歴に積む。
 *
 * [link] は OS から届いた URL（`jsonui-example://…`。[MainActivity] が渡す）。公開したアプリを開いていればそのアプリの骨格の
 * `links` で、開いていなければ一覧の対応（同梱の `links.json`）で引いて開き、終わったら [onLink] を呼ぶ（開けなければトーストも出す）。
 */
@Composable
fun SampleApp(link: String? = null, onLink: (url: String, opened: Boolean) -> Unit = { _, _ -> }) {
    val context = LocalContext.current
    // toast などの短い知らせは、アプリの中の画面の上端に出す（#765）。
    val messages = remember { SampleMessages() }
    val links = remember(context) { exampleLinks(context) }
    val linkHandled: (String, Boolean) -> Unit = { url, opened ->
        onLink(url, opened)
        if (!opened) toast(messages, "開けない URL です: $url")
    }
    val fetcher = remember { demoFetcher(context.applicationContext) }
    // alert は Material 3 のダイアログ・シートで出す（ホストの上に重ねる）。
    val alerts = remember { SampleAlertHost() }
    // 公開画面のバーの色（画面のいちばん外のノードの background。読み込んだら分かる）。履歴の項目ごと。
    val barColors = remember { mutableStateMapOf<Long, Color>() }
    // 型で宣言したアプリの処理（DemoAction）。出した知らせの文言を、画面の onSuccess の result に返す。ほかは demoHandler へ。
    val handler = remember(context, alerts, messages) {
        jsonUIAppActions<DemoAction>(
            result = { action ->
                toast(messages, action.message)
                JsonValue.Str(action.message)
            },
            next = demoHandler(context, alerts, messages),
            report = { issue -> Log.w("JsonUI", issue.toString()) },
        )
    }
    // Web エディタで公開したテーマ。公開画面だけに使う（同梱のサンプルはテーマなし）。
    val publishedTheme = rememberPublishedTheme()
    // 下のジェスチャーの帯の色。公開したアプリを開いている間は、そのタブのバーの背景（骨格の tabBar.background）にする。
    // 状態バーは空けない（画面ごとにライブラリのホストが扱う。バーのある画面はバーが空け、バーを透かす画面は状態バーの下まで敷き、
    // バーを隠した画面は中身を下げる）。ホストのバーを出さない一覧などは自分で空ける。
    // 履歴の項目ごとに覚え、いちばん上の項目の色を塗る。戻るときは履歴から外れた時点で切り替わる
    // （画面が消えるのを待つと、戻る動きの間だけ前のアプリの色が残る）。
    val edgeColors = remember { mutableStateMapOf<Long, Color>() }
    var topEntryId by remember { mutableStateOf<Long?>(null) }
    // いちばん上が公開したアプリか（URL をそのアプリに渡すか、一覧のホストで引くか）。
    var appOnTop by remember { mutableStateOf(false) }
    val edgeColor = topEntryId?.let { edgeColors[it] }
    val base = MaterialTheme.colorScheme.background
    val mapsKey = remember(context) { hasMapsApiKey(context) }
    SystemBarIcons(light = (edgeColor?.compositeOver(base) ?: base).luminance() > 0.5f)
    JsonUIConfiguration(
        dataFetcher = fetcher,
        actionHandler = handler,
        issueReporter = { issue -> Log.w("JsonUI", issue.toString()) },
        imageProvider = { image -> SampleImage(image) },
        // 動画は同梱の Media3 のプロバイダで再生する（選んだときだけ取得する）。
        videoProvider = { state -> JsonUIMedia3Video(state) },
        // 地図は、ビルドで API キーを渡したときだけ同梱の Google の地図で描く（無ければライブラリの代わりの絵）。
        mapProvider = if (mapsKey) ({ state -> JsonUIGoogleMap(state) }) else null,
    ) {
        Box(Modifier.fillMaxSize().then(edgeColor?.let { Modifier.background(it) } ?: Modifier).windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom))) {
            JsonUINavigationHost(
                root = HOME,
                // アプリの画面・公開画面の名前（エディタの矢印の行き先）・公開したアプリだけを開く。ほかはハンドラ（トースト）へ。
                canOpen = { route -> SAMPLE_ROUTES.contains(route) || isPublishedScreenName(route) || isPublishedAppRoute(route) },
                links = links,
                link = if (appOnTop) null else link,
                onLink = linkHandled,
                topBar = { entry, state, icon, onIcon ->
                    // 一覧には出さない。公開画面は本文の背景に合わせ、本文から浮かないようにする（文字は明るさで黒か白）。
                    // 公開したアプリは、タブごとの画面が自分のバーを出す（ここでは出さない）。
                    if (entry.route != HOME && !isPublishedAppRoute(entry.route)) {
                        val background = barColors[entry.id]
                        JsonUITopAppBar(
                            state,
                            navigationIcon = icon,
                            onNavigationIcon = onIcon,
                            containerColor = background ?: Color.Unspecified,
                            contentColor = background?.let { if (it.luminance() > 0.5f) Color(0xFF1C1B1F) else Color.White } ?: Color.Unspecified,
                        )
                    }
                },
            ) { entry, navigator ->
                // 履歴から消えた画面の色を捨てる。バーの色は上に積んで隠れている画面の分も残す
                // （帯の色は、公開したアプリの画面が合成から外れたときにもその画面が消す）。
                val ids = navigator.stack.entries.map { it.id }.toSet()
                LaunchedEffect(ids) {
                    barColors.keys.filter { it !in ids }.forEach(barColors::remove)
                    edgeColors.keys.filter { it !in ids }.forEach(edgeColors::remove)
                }
                val topEntry = navigator.stack.entries.lastOrNull()
                val top = topEntry?.id
                // 予測型の戻るでは、引いている間は前のままで、戻るが確定した時点で切り替わる。
                SideEffect {
                    topEntryId = top
                    appOnTop = topEntry?.route?.let(::isPublishedAppRoute) == true
                }
                SampleScreen(
                    entry.route,
                    entry.params,
                    publishedTheme,
                    link = if (appOnTop && entry.id == top) link else null,
                    onLink = linkHandled,
                    open = { navigator.navigate(it) },
                    onEdgeColor = { color -> if (color == null) edgeColors.remove(entry.id) else edgeColors[entry.id] = color },
                ) { color -> color?.let { barColors[entry.id] = it } }
            }
            alerts.Content()
            messages.Content()
        }
    }
}

/**
 * アプリが自分で描く画面（JsonUI でない画面）の行き先を型で宣言したもの（iOS の `SampleRoute` と同じ宣言）。
 * JSON の `navigate` の `route` はクラスの名前（先頭を小文字。`@SerialName` で変えたものはその名前）。配信の画面は型に並べず、
 * 名前の文字のまま開く。
 */
@Serializable
private sealed interface SampleRoute : JsonUIAppRoute {
    /** 一覧の画面（履歴のいちばん下）。`navigate` の `home`（`presentation: "root"` でログアウトのあとなど）もここ。 */
    @Serializable
    data object Home : SampleRoute

    /** Web エディタで公開した画面の一覧。 */
    @Serializable
    @SerialName(PUBLISHED)
    data object Published : SampleRoute
}

/** サンプルのアプリの画面の型。`params` の形が合わない行き先は、ログに出す。 */
private val SAMPLE_ROUTES = jsonUIAppRoutes<SampleRoute> { issue -> Log.w("JsonUI", issue.toString()) }

/** 一覧の画面の名前（履歴のいちばん下）。型は sealed で名前が重ならないので、target は投げない。 */
private val HOME = SAMPLE_ROUTES.target(SampleRoute.Home).route

/** 履歴の 1 項目の画面。公開したアプリ（`app:<名前>`）・アプリの画面（型にある名前）・公開画面（それ以外の名前）。 */
@Composable
private fun SampleScreen(
    route: String,
    params: JsonValue,
    publishedTheme: JsonUITheme?,
    link: String?,
    onLink: (String, Boolean) -> Unit,
    open: (String) -> Unit,
    onEdgeColor: (Color?) -> Unit,
    onBackground: (Color?) -> Unit,
) {
    // 公開したアプリ（下のタブ）。タブの画面は公開画面として描く。URL はアプリの骨格の links で引く。
    if (isPublishedAppRoute(route)) {
        PublishedApp(route.removePrefix(APP_ROUTE_PREFIX), publishedTheme, link = link, onLink = onLink, onEdgeColor = onEdgeColor)
        return
    }
    // 当てるのは行き先が変わったときだけ（形が合わない行き先の報告を、描き直すたびに出さない）。
    when (val match = remember(route, params) { SAMPLE_ROUTES.match(route, params) }) {
        is JsonUIAppRouteMatch.Route -> when (match.route) {
            SampleRoute.Home -> {
                val context = LocalContext.current
                // Fragment のアプリの見本は、別の Activity で開く（JsonUI の履歴には積まない）。
                SampleList(HOME_SECTIONS) { route ->
                    if (route == EMBEDDED_FRAGMENT) context.startActivity(Intent(context, EmbeddedCampaignActivity::class.java)) else open(route)
                }
            }
            SampleRoute.Published -> PublishedScreenList(open)
        }
        // アプリの画面の名前だが params の形が合わない（JSON の誤り。報告はログに出した）。
        is JsonUIAppRouteMatch.Invalid -> Text(match.reason, Modifier.statusBarsPadding().padding(16.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
        // 公開画面。タイトルとボタンは画面の navigation を、ライブラリのトップバーに出す（無ければタイトルは出さない。
        // 画面名を代わりに出すと、読み込みの間だけ画面名が見えてしまう）。
        // `navigate` の `params` は、画面の式から `env.route.<名前>` で読める。
        JsonUIAppRouteMatch.Other -> {
            // バーの色は画面とテーマの両方から決める（テーマが後から届いても、取り直して変わっても引き直す）。
            var loaded by remember(route) { mutableStateOf<JsonUIDocument?>(null) }
            val dark = isSystemInDarkTheme()
            LaunchedEffect(loaded, publishedTheme, dark) { loaded?.let { onBackground(rootBackground(it, publishedTheme, dark)) } }
            PublishedScreen(route, params, publishedTheme) { loaded = it }
        }
    }
}

/** 一覧のホストが URL から開く画面の対応（アセットの `links.json`。iOS のサンプルと同じ表）。読めなければログに出して空。 */
private fun exampleLinks(context: Context): JsonUIDeepLinks = try {
    JsonUIDeepLinks.parse(context.assets.open("links.json").use { it.readBytes() })
        .also { links -> links.issues.forEach { Log.w("JsonUI", "links: $it") } }
} catch (e: Exception) {
    Log.w("JsonUI", "cannot read links.json", e)
    JsonUIDeepLinks.EMPTY
}

/** 一覧の「Fragment のアプリに 1 画面」の行き先（履歴には積まず、[EmbeddedCampaignActivity] を開く）。 */
private const val EMBEDDED_FRAGMENT = "embedded:fragment"

/** 一覧の 1 行。[route] は開く履歴の名前（公開画面の名前・`app:<アプリ名>`・アプリの画面）。 */
private data class HomeItem(val title: String, val subtitle: String, val route: String)

/**
 * 最初の画面の区切り。部品カタログ（部品ごとに 1 画面）・既存のアプリに入れる見本・エディタで公開した画面など。
 * カタログなどの画面は、配信（Web エディタで公開したもの）から読む。
 */
private val HOME_SECTIONS: List<Pair<String, List<HomeItem>>> = listOf(
    "部品カタログ" to listOf(
        HomeItem("部品カタログ", "組み込みの部品とアクションを 1 つずつ", APP_ROUTE_PREFIX + "catalog"),
    ),
    "既存のアプリに入れる" to listOf(
        HomeItem("Fragment のアプリに 1 画面", "Fragment の履歴に JSON の画面を積み、バーと戻る結果をつなぐ", EMBEDDED_FRAGMENT),
    ),
    "Web エディタ" to listOf(
        HomeItem(PUBLISHED, "エディタで公開した画面・アプリをすぐ確かめる", SAMPLE_ROUTES.target(SampleRoute.Published).route),
    ),
)

@Composable
private fun SampleList(sections: List<Pair<String, List<HomeItem>>>, open: (String) -> Unit) {
    LazyColumn(Modifier.fillMaxSize().statusBarsPadding()) {
        sections.forEach { (header, rows) ->
            item(key = "header:$header") {
                Text(
                    text = header,
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 24.dp, bottom = 8.dp),
                )
            }
            items(rows, key = { it.route }) { row ->
                Column(Modifier.fillMaxWidth().clickable { open(row.route) }.padding(horizontal = 16.dp, vertical = 12.dp)) {
                    Text(row.title, style = MaterialTheme.typography.bodyLarge)
                    Text(row.subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                HorizontalDivider()
            }
        }
    }
}

/** `openURL` で開いてよい URL のスキーム。 */
private val OPENABLE_SCHEMES = setOf("http", "https", "mailto", "tel")

/**
 * ライブラリが処理しないアクションを、サンプルでは知らせ（トースト）・ブラウザに写す。`navigate`・`back` は
 * `JsonUINavigationHost` が処理し、開かない行き先と最初の画面での `back` だけがここに来る。型で宣言した `custom` は
 * [DemoAction] が受け、ここには型に無い名前の `custom`（エディタで公開した画面のものなど）だけが来る。
 */
private fun demoHandler(context: Context, alerts: SampleAlertHost, messages: SampleMessages): JsonUIActionHandler = JsonUIActionHandler { action ->
    when (action) {
        is JsonUIAction.Navigate -> toast(messages, "navigate: ${action.route.stringValue ?: action.route.canonicalJson}")
        is JsonUIAction.OpenURL -> {
            // URL はサーバの JSON が決めるので、開けなくても落とさない。
            val url = action.url.stringValue ?: return@JsonUIActionHandler JsonUIActionResult.Failed(JsonUIError("bad url"))
            val target = Uri.parse(url)
            // 開いてよいスキームだけにする（ほかのアプリを勝手に起こす URL を通さない）。本番のアプリではホストも確かめる。
            if (target.scheme?.lowercase() !in OPENABLE_SCHEMES) return@JsonUIActionHandler JsonUIActionResult.Failed(JsonUIError("bad url"))
            try {
                context.startActivity(Intent(Intent.ACTION_VIEW, target))
                JsonUIActionResult.Handled()
            } catch (e: ActivityNotFoundException) {
                JsonUIActionResult.Failed(JsonUIError("cannot open: $url"))
            }
        }
        // 一覧で戻ったときはアプリを閉じない（ハンドラが処理しない）。
        is JsonUIAction.Back -> JsonUIActionResult.NotHandled
        is JsonUIAction.Toast -> toast(messages, action.message.stringValue ?: "")
        is JsonUIAction.Alert -> alerts.show(action)
        is JsonUIAction.Track -> {
            Log.i("JsonUI", "track ${action.name.canonicalJson} ${action.params.canonicalJson}")
            JsonUIActionResult.Handled()
        }
        is JsonUIAction.Custom -> toast(messages, action.params["message"]?.stringValue ?: action.name)
        else -> JsonUIActionResult.NotHandled
    }
}

private fun toast(messages: SampleMessages, message: String): JsonUIActionResult {
    messages.show(message)
    return JsonUIActionResult.Handled()
}

/**
 * 状態バーと下のジェスチャーの帯のアイコンを、[light] なら暗い色（明るい背景向け）、そうでなければ明るい色にする。
 * Activity は端から端まで描き、帯の背景は透明（[MainActivity]）なので、帯の色は下に塗った色になる。
 * [light] が変わったときだけ掛ける（描き直すたびに掛けると、見た目を固定した画面（`navigation.appearance`）の間に
 * ライブラリのホストが決めた状態バーの色を上書きする）。
 */
@Composable
private fun SystemBarIcons(light: Boolean) {
    val view = LocalView.current
    if (view.isInEditMode) return
    LaunchedEffect(light) {
        val window = (view.context as? Activity)?.window ?: return@LaunchedEffect
        WindowCompat.getInsetsController(window, view).apply {
            isAppearanceLightStatusBars = light
            isAppearanceLightNavigationBars = light
        }
    }
}

/** マニフェストに Google の地図の API キーが入っているか（ビルドで渡さなければ空）。 */
private fun hasMapsApiKey(context: Context): Boolean {
    val info =
        runCatching {
            @Suppress("DEPRECATION")
            context.packageManager.getApplicationInfo(context.packageName, android.content.pm.PackageManager.GET_META_DATA)
        }.onFailure { Log.w("JsonUI", "could not read the maps API key", it) }.getOrNull()
    return !info?.metaData?.getString("com.google.android.geo.API_KEY").isNullOrBlank()
}
