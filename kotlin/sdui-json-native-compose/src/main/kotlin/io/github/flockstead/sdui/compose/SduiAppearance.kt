package io.github.flockstead.sdui.compose

import android.content.res.Configuration
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalConfiguration
import io.github.flockstead.sdui.core.style.SduiAppearance
import io.github.flockstead.sdui.core.style.SduiColorScheme
import io.github.flockstead.sdui.core.style.SduiTheme

/** 外側の [SduiConfiguration] で渡したテーマ（無ければ `null`）。ホストが見た目の固定（仕様 15.3 節）を読むときに使う。 */
@Composable
public fun currentSduiTheme(): SduiTheme? = LocalSduiSettings.current.theme

/**
 * テーマの `appearance`（仕様 15.3 節）で決めた、今描く見た目。テーマが無ければ端末の見た目。
 * [isSystemInDarkTheme] を読むので、[SduiFixedAppearance] の中では固定した見た目になる。
 */
@Composable
internal fun sduiColorScheme(theme: SduiTheme?): SduiColorScheme {
    val system = if (isSystemInDarkTheme()) SduiColorScheme.DARK else SduiColorScheme.LIGHT
    return theme?.colorScheme(system) ?: system
}

/**
 * [appearance] が `light` / `dark` なら、[content] の中の端末の見た目（[LocalConfiguration] の `uiMode`。[isSystemInDarkTheme]
 * が読む）をその見た目にする。`system`・`null` なら何もしない（仕様 15.3 節）。
 *
 * [SduiView] はテーマの `appearance` で自分の中にこれを掛ける（文字・スイッチなどの既定の色を固定した見た目に合わせる）。
 * アプリが自分で画面の背景・バーを描くときは、その外側に `SduiFixedAppearance(currentSduiTheme()?.appearance) { … }` を
 * 置くと、アプリの [isSystemInDarkTheme] も同じ見た目になる。Activity 全体（View のダイアログを含む）を固定するなら、
 * アプリが Activity の構成（`uiMode`）を上書きする。
 */
@Composable
public fun SduiFixedAppearance(appearance: SduiAppearance?, content: @Composable () -> Unit) {
    val night = when (appearance) {
        SduiAppearance.LIGHT -> Configuration.UI_MODE_NIGHT_NO
        SduiAppearance.DARK -> Configuration.UI_MODE_NIGHT_YES
        SduiAppearance.SYSTEM, null -> null
    }
    val current = LocalConfiguration.current
    val fixed = remember(current, night) {
        night?.let { mode ->
            Configuration(current).apply { uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or mode }
        }
    }
    CompositionLocalProvider(LocalConfiguration provides (fixed ?: current), content = content)
}

/**
 * 今描いている見た目（端末の見た目か、外側の [SduiFixedAppearance] が固定した見た目）。
 *
 * 別の窓（`Dialog`・`Popup`・`ModalBottomSheet`）の中の Compose は [LocalConfiguration] を端末のものに戻すので、固定した見た目が
 * 窓の中に届かない（ライト固定の画面から開いたシートが、端末のダークで描かれる）。窓の外でこれを読み、窓の中で
 * [SduiFixedAppearance] に渡して引き継ぐ。
 */
@Composable
internal fun sduiWindowAppearance(): SduiAppearance = if (isSystemInDarkTheme()) SduiAppearance.DARK else SduiAppearance.LIGHT
