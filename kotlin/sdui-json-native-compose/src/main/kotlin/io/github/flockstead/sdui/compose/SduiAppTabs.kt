package io.github.flockstead.sdui.compose

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.graphics.vector.ImageVector
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiAppDocument
import io.github.flockstead.sdui.core.document.SduiAppNavigationBar
import io.github.flockstead.sdui.core.document.SduiAppTab
import io.github.flockstead.sdui.core.document.SduiAppTabBar
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.style.SduiAppearance
import io.github.flockstead.sdui.core.style.SduiColorScheme

/**
 * [app] のタブのラベルとバッジを、[env] と外側の [SduiConfiguration] の関数・文言の表で評価したもの（仕様 18 節）。
 * 評価の誤りは [SduiConfiguration] の `issueReporter` に流す。[app]・[env]・関数・文言の表が変わったときだけ評価し直す
 * （報告先が描き直しのたびに作り直されても、評価と報告はくり返さない）。
 * タブの入れ物（`sdui-json-native-compose-navigation` の `SduiTabHost`）のためのもの。モジュールをまたぐので公開しているが、
 * アプリが自前のタブを描くための API としては約束しない（iOS に同じものは無い）。
 */
@Composable
public fun rememberSduiAppTabs(app: SduiAppDocument, env: JsonValue = JsonValue.Object(emptyMap())): List<SduiAppTab> {
    val settings = settingsWithReporter()
    val report by rememberUpdatedState(settings.issueReporter)
    return remember(app, env, settings.functions, settings.strings) {
        val scope = SduiScope(values = mapOf("env" to env), functions = settings.functions, strings = settings.strings)
        app.resolve(scope) { issue -> report?.invoke(issue) }
    }
}

/**
 * [app] の下のタブのバーの色（仕様 18 節）。`@color/…` は外側の [SduiConfiguration] のテーマで、骨格の `appearance`
 * （無ければテーマの `appearance`、それも無ければ端末）の見た目の色を引く。引けない色は OS の既定にし、`issueReporter` に流す（テーマ・見た目が
 * 変わったときだけ引き直す）。[rememberSduiAppTabs] と同じく、タブの入れ物のための公開で、アプリ向けの API としては約束しない。
 */
@Composable
public fun rememberSduiAppTabBar(app: SduiAppDocument): SduiAppTabBar? {
    val settings = settingsWithReporter()
    val report by rememberUpdatedState(settings.issueReporter)
    val scheme = appColorScheme(app)
    return remember(app.tabBar, settings.theme, scheme) {
        app.tabBar?.resolved(settings.theme, scheme) { issue -> report?.invoke(issue) }
    }
}

/**
 * [app] の上のバー（画面のタイトルのバー）の色（仕様 18 節）。引き方は [rememberSduiAppTabBar] と同じ。
 * [rememberSduiAppTabs] と同じく、タブの入れ物のための公開で、アプリ向けの API としては約束しない。
 */
@Composable
public fun rememberSduiAppNavigationBar(app: SduiAppDocument): SduiAppNavigationBar? {
    val settings = settingsWithReporter()
    val report by rememberUpdatedState(settings.issueReporter)
    val scheme = appColorScheme(app)
    return remember(app.navigationBar, settings.theme, scheme) {
        app.navigationBar?.resolved(settings.theme, scheme) { issue -> report?.invoke(issue) }
    }
}

// 骨格の appearance → テーマの appearance → 端末の順で決める（仕様 18 節。Swift の SduiTabHost と同じ）。
@Composable
private fun appColorScheme(app: SduiAppDocument): SduiColorScheme {
    val system = if (isSystemInDarkTheme()) SduiColorScheme.DARK else SduiColorScheme.LIGHT
    return when (app.appearance) {
        SduiAppearance.LIGHT -> SduiColorScheme.LIGHT
        SduiAppearance.DARK -> SduiColorScheme.DARK
        SduiAppearance.SYSTEM -> system
        null -> LocalSduiSettings.current.theme?.colorScheme(system) ?: system
    }
}

/**
 * アイコンの名前（仕様 13.5 節）から絵を引く関数。外側の [SduiConfiguration] の `icons`（アプリの絵）を先に引き、無ければ
 * 同梱の Material Symbols。どちらにも無ければ `null`。タブの入れ物が、`icon` の部品と同じ絵で描くために使う（上と同じく、
 * モジュールをまたぐための公開で、アプリ向けの API としては約束しない）。返す関数は Composable の外（判定の関数の中）でも呼べる。
 */
@Composable
public fun sduiIconLookup(): (name: String) -> ImageVector? {
    val icons = LocalSduiSettings.current.icons
    return remember(icons) { { name -> icons[name] ?: sduiBuiltInIcon(name) } }
}
