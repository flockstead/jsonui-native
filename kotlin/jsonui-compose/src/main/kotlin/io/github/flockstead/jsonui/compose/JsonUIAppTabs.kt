package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.graphics.vector.ImageVector
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIAppDocument
import io.github.flockstead.jsonui.core.document.JsonUIAppNavigationBar
import io.github.flockstead.jsonui.core.document.JsonUIAppTab
import io.github.flockstead.jsonui.core.document.JsonUIAppTabBar
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import io.github.flockstead.jsonui.core.style.JsonUIAppearance
import io.github.flockstead.jsonui.core.style.JsonUIColorScheme

/**
 * [app] のタブのラベルとバッジを、[env] と外側の [JsonUIConfiguration] の関数・文言の表で評価したもの（仕様 18 節）。
 * 評価の誤りは [JsonUIConfiguration] の `issueReporter` に流す。[app]・[env]・関数・文言の表が変わったときだけ評価し直す
 * （報告先が描き直しのたびに作り直されても、評価と報告はくり返さない）。
 * タブの入れ物（`jsonui-compose-navigation` の `JsonUITabHost`）のためのもの。モジュールをまたぐので公開しているが、
 * アプリが自前のタブを描くための API としては約束しない（iOS に同じものは無い）。
 */
@Composable
public fun rememberJsonUIAppTabs(app: JsonUIAppDocument, env: JsonValue = JsonValue.Object(emptyMap())): List<JsonUIAppTab> {
    val settings = settingsWithReporter()
    val report by rememberUpdatedState(settings.issueReporter)
    return remember(app, env, settings.functions, settings.strings) {
        val scope = JsonUIScope(values = mapOf("env" to env), functions = settings.functions, strings = settings.strings)
        app.resolve(scope) { issue -> report?.invoke(issue) }
    }
}

/**
 * [app] の下のタブのバーの色（仕様 18 節）。`@color/…` は外側の [JsonUIConfiguration] のテーマで、骨格の `appearance`
 * （無ければテーマの `appearance`、それも無ければ端末）の見た目の色を引く。引けない色は OS の既定にし、`issueReporter` に流す（テーマ・見た目が
 * 変わったときだけ引き直す）。[rememberJsonUIAppTabs] と同じく、タブの入れ物のための公開で、アプリ向けの API としては約束しない。
 */
@Composable
public fun rememberJsonUIAppTabBar(app: JsonUIAppDocument): JsonUIAppTabBar? {
    val settings = settingsWithReporter()
    val report by rememberUpdatedState(settings.issueReporter)
    val scheme = appColorScheme(app)
    return remember(app.tabBar, settings.theme, scheme) {
        app.tabBar?.resolved(settings.theme, scheme) { issue -> report?.invoke(issue) }
    }
}

/**
 * [app] の上のバー（画面のタイトルのバー）の色（仕様 18 節）。引き方は [rememberJsonUIAppTabBar] と同じ。
 * [rememberJsonUIAppTabs] と同じく、タブの入れ物のための公開で、アプリ向けの API としては約束しない。
 */
@Composable
public fun rememberJsonUIAppNavigationBar(app: JsonUIAppDocument): JsonUIAppNavigationBar? {
    val settings = settingsWithReporter()
    val report by rememberUpdatedState(settings.issueReporter)
    val scheme = appColorScheme(app)
    return remember(app.navigationBar, settings.theme, scheme) {
        app.navigationBar?.resolved(settings.theme, scheme) { issue -> report?.invoke(issue) }
    }
}

// 骨格の appearance → テーマの appearance → 端末の順で決める（仕様 18 節。Swift の JsonUITabHost と同じ）。
@Composable
private fun appColorScheme(app: JsonUIAppDocument): JsonUIColorScheme {
    val system = if (isSystemInDarkTheme()) JsonUIColorScheme.DARK else JsonUIColorScheme.LIGHT
    return when (app.appearance) {
        JsonUIAppearance.LIGHT -> JsonUIColorScheme.LIGHT
        JsonUIAppearance.DARK -> JsonUIColorScheme.DARK
        JsonUIAppearance.SYSTEM -> system
        null -> LocalJsonUISettings.current.theme?.colorScheme(system) ?: system
    }
}

/**
 * アイコンの名前（仕様 13.5 節）から絵を引く関数。外側の [JsonUIConfiguration] の `icons`（アプリの絵）を先に引き、無ければ
 * 同梱の Material Symbols。どちらにも無ければ `null`。タブの入れ物が、`icon` の部品と同じ絵で描くために使う（上と同じく、
 * モジュールをまたぐための公開で、アプリ向けの API としては約束しない）。返す関数は Composable の外（判定の関数の中）でも呼べる。
 */
@Composable
public fun jsonUIIconLookup(): (name: String) -> ImageVector? {
    val icons = LocalJsonUISettings.current.icons
    return remember(icons) { { name -> icons[name] ?: jsonUIBuiltInIcon(name) } }
}
