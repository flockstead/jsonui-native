package io.github.flockstead.sdui.compose

import android.content.pm.ApplicationInfo
import android.util.Log
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.component.SduiAsyncPhase
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.expression.SduiFunctions
import io.github.flockstead.sdui.core.expression.SduiStrings
import io.github.flockstead.sdui.core.style.SduiTheme

/**
 * 画像を描く、アプリの Composable。ライブラリは HTTP を叩かないので、画像の取得・キャッシュはアプリが持つ。
 *
 * 渡さなければ画像を取得せず、場所だけを取る空の枠を描く（`alt` を読み上げのラベルにする）。
 */
public typealias SduiImageProvider = @Composable (image: SduiComponent.Image) -> Unit

/**
 * `video` を再生する、アプリの Composable（仕様 13 節）。ライブラリは動画を取得しないので、再生と取得はアプリが持つ。
 * `sdui-json-native-compose-video` の `SduiMedia3Video`（Media3 で再生する）を渡せば、そのまま再生できる。
 *
 * 渡さなければ再生せず、`poster` だけを描く。どの動画を再生するかはライブラリが決め（[SduiVideoState.shouldPlay]）、
 * プロバイダは利用者の操作・終わり・失敗を [SduiVideoState] の関数で知らせる。プロバイダは `poster` の上に重ねて描き、
 * 最初のコマを描けるまでは透明にする（`poster` が見えるように）。
 */
public typealias SduiVideoProvider = @Composable (state: SduiVideoState) -> Unit

/**
 * `async` の `loading` / `error` のスロットが無いときと、[SduiScreenView] に出すものが無いときに描く、アプリの既定の
 * プレースホルダ（仕様 14.2 節）。受け取るのは [SduiAsyncPhase.LOADING] / [SduiAsyncPhase.ERROR] だけ。
 * `retry` は取得し直す（「もう一度」のボタンが呼ぶ）。`async` ならその `source` のデータソース（`reload` アクションと同じ）、
 * [SduiScreenView] なら画面。何度呼んでもよく、結果は待たない。
 */
public typealias SduiAsyncPlaceholder = @Composable (phase: SduiAsyncPhase, retry: () -> Unit) -> Unit

/**
 * 下のタブのアイコンの画像（仕様 18 節の `iconImage`）を取る、アプリの実装。ライブラリは HTTP を叩かないので、取得・キャッシュは
 * アプリが持つ（[SduiImageProvider] と別なのは、iOS のタブのバーがビューでなく絵しか受け取らないため。両 OS でそろえる）。
 *
 * 返した絵の形（不透明な所）だけを使い、名前のアイコンと同じ色で塗って、24dp の正方形に収める（96px 以上の絵を返すと、
 * どの端末でもぼけない）。メインスレッドから呼ぶので、読み込みは中で別のスレッドに移す。
 * 取れないときは `null` を返すか、例外を投げる（報告して、`icon` の名前の絵のまま描く）。
 */
public typealias SduiTabIconLoader = suspend (url: String) -> ImageBitmap?

/** [SduiConfiguration] で渡した設定。入れ子にしたときは、渡さなかったものを外側から引き継ぐ。 */
internal data class SduiSettings(
    val dataFetcher: SduiDataFetcher? = null,
    val actionHandler: SduiActionHandler? = null,
    val strings: SduiStrings = SduiStrings(),
    val issueReporter: SduiIssueReporter? = null,
    val functions: SduiFunctions = SduiFunctions(),
    val theme: SduiTheme? = null,
    val imageProvider: SduiImageProvider? = null,
    val videoProvider: SduiVideoProvider? = null,
    val mapProvider: SduiMapProvider? = null,
    val asyncPlaceholder: SduiAsyncPlaceholder? = null,
    val components: SduiComponents = SduiComponents(),
    val fonts: Map<String, FontFamily> = emptyMap(),
    val icons: Map<String, ImageVector> = emptyMap(),
    val tabIconLoader: SduiTabIconLoader? = null,
) {
    /** データソースが使う設定だけ（画面のモデルに持たせる）。 */
    val dataServices: SduiDataServices get() = SduiDataServices(dataFetcher, strings, issueReporter)
}

internal val LocalSduiSettings = staticCompositionLocalOf { SduiSettings() }

/** 報告先を渡さなかったときの、開発のビルドの報告先。 */
private val LOG_REPORTER: SduiIssueReporter = { issue -> Log.w("SduiNative", issue.toString()) }

/**
 * 今の設定。報告先が渡されていなければ、開発のビルド（`debuggable` のアプリ）ではログに出すものを入れる
 * （渡し忘れても JSON の誤りに気づけるように。本番のビルドでは捨てる。Swift は `DEBUG`）。
 */
@Composable
internal fun settingsWithReporter(): SduiSettings {
    val settings = LocalSduiSettings.current
    val debuggable = LocalContext.current.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
    return remember(settings, debuggable) {
        if (settings.issueReporter == null && debuggable) settings.copy(issueReporter = LOG_REPORTER) else settings
    }
}

/**
 * [content] の中の [SduiView] に、アプリの設定を渡す（SwiftUI の `.sduiActionHandler(…)` などに当たる）。
 *
 * ```kotlin
 * SduiConfiguration(
 *     dataFetcher = remember(apiClient) { MyFetcher(apiClient) },
 *     actionHandler = MyActionHandler(navController),
 *     strings = remember { SduiStrings { key -> stringsOf(context)[key] } },
 *     issueReporter = { issue -> logger.report(issue) },
 *     imageProvider = { image -> MyImage(image) },
 * ) {
 *     SduiView(document)
 * }
 * ```
 *
 * @param dataFetcher `data` のデータソースと `request` アクションのリクエストを送る fetcher（ライブラリは HTTP を叩かない）。
 *   渡さなければ、データソースは `no fetcher` の失敗、`request` は `actionNotHandled` になる（仕様 9・11 節）。
 * @param actionHandler `navigate`・`openURL`・`custom` などをアプリが処理するハンドラ。
 * @param issueReporter 報告（パースの問題・式のエラー・読めない props・アクションの失敗）を受け取る。メインスレッドから呼ばれる。
 *   渡さなければ、開発のビルド（`debuggable`）ではログに出し、本番のビルドでは捨てる。
 * @param strings 式の `t(key, 値…)` が引く文言の表（仕様 16 節）。言語を切り替えるアプリは、今の言語の文言を引く関数で作る。
 *   `SduiStrings` は中身で比べないので、`remember` して渡す（描くたびに作ると、下の木がすべて描き直される）。
 * @param functions 式から呼べるアプリの関数。
 * @param theme `@color/…`・`@space/…`・`@radius/…`・`@typography/…`・`@style/…` が引くテーマ。
 * @param imageProvider `image` を描く Composable（画像の取得はアプリが行う）。
 * @param videoProvider `video` を再生する Composable（動画の取得と再生はアプリが行う。`sdui-json-native-compose-video` の `SduiMedia3Video` も使える）。
 * @param mapProvider `map` を描く Composable（地図の絵の取得はプロバイダの地図が行う。渡さなければピンだけを置いた代わりの絵。`sdui-json-native-compose-map` の `SduiGoogleMap` も使える）。
 * @param asyncPlaceholder `async` の `loading` / `error` のスロットが無いときに描くもの。
 * @param components 組み込みでない `type` を描く Composable（仕様 13.3 節）。外側で渡したものに足す（同じ `type` は内側が優先する）。
 * @param fonts `fontFamily: "@font/<名前>"` が引く書体（名前 → [FontFamily]。仕様 12 節）。外側で渡したものに足す（同じ名前は内側が優先する）。
 *   登録の無い名前は標準の書体で描く。内容で比べるので、描くたびに作り直して渡してもよい。
 * @param icons `icon` の名前で引く絵（名前 → [ImageVector]。仕様 13.5 節）。組み込みの絵を上書きし、新しい名前を足す。
 *   外側で渡したものに足す（同じ名前は内側が優先する）。絵は `color` で塗り替える。内容で比べるので、作り直して渡してもよい。
 * @param tabIconLoader 下のタブのアイコンの画像（骨格の `iconImage`）を取る関数。渡さなければ `icon` の名前の絵で描く。
 */
@Composable
public fun SduiConfiguration(
    dataFetcher: SduiDataFetcher? = null,
    actionHandler: SduiActionHandler? = null,
    strings: SduiStrings? = null,
    issueReporter: SduiIssueReporter? = null,
    functions: SduiFunctions? = null,
    theme: SduiTheme? = null,
    imageProvider: SduiImageProvider? = null,
    asyncPlaceholder: SduiAsyncPlaceholder? = null,
    components: SduiComponents? = null,
    fonts: Map<String, FontFamily>? = null,
    icons: Map<String, ImageVector>? = null,
    videoProvider: SduiVideoProvider? = null,
    mapProvider: SduiMapProvider? = null,
    tabIconLoader: SduiTabIconLoader? = null,
    content: @Composable () -> Unit,
) {
    val outer = LocalSduiSettings.current
    val outerComponents = outer.components
    // 足し合わせた表を覚えておく（毎回作り直すと設定が毎回別物になり、下の木全体が描き直される）。
    val mergedComponents = remember(outerComponents, components) {
        components?.let { outerComponents + it } ?: outerComponents
    }
    val outerFonts = outer.fonts
    val mergedFonts = remember(outerFonts, fonts) { fonts?.let { outerFonts + it } ?: outerFonts }
    val outerIcons = outer.icons
    val mergedIcons = remember(outerIcons, icons) { icons?.let { outerIcons + it } ?: outerIcons }
    val settings = SduiSettings(
        dataFetcher = dataFetcher ?: outer.dataFetcher,
        actionHandler = actionHandler ?: outer.actionHandler,
        strings = strings ?: outer.strings,
        issueReporter = issueReporter ?: outer.issueReporter,
        functions = functions ?: outer.functions,
        theme = theme ?: outer.theme,
        imageProvider = imageProvider ?: outer.imageProvider,
        videoProvider = videoProvider ?: outer.videoProvider,
        mapProvider = mapProvider ?: outer.mapProvider,
        asyncPlaceholder = asyncPlaceholder ?: outer.asyncPlaceholder,
        components = mergedComponents,
        fonts = mergedFonts,
        icons = mergedIcons,
        tabIconLoader = tabIconLoader ?: outer.tabIconLoader,
    )
    CompositionLocalProvider(LocalSduiSettings provides settings, content = content)
}

/**
 * 外側の [SduiConfiguration] で渡したアクションのハンドラ（無ければ `null`）。ハンドラを包んで一部のアクションだけを
 * 引き受けるもの（`sdui-json-native-compose-navigation` の画面の遷移など）が、残りを回す先に使う。
 */
@Composable
public fun currentSduiActionHandler(): SduiActionHandler? = LocalSduiSettings.current.actionHandler
