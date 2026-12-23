package io.github.flockstead.jsonui.compose.navigation

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.os.Build
import android.view.View
import android.view.Window
import android.view.WindowInsetsController
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.platform.LocalView
import io.github.flockstead.jsonui.core.style.JsonUIAppearance

/**
 * いちばん上の画面の `navigation.appearance`（仕様 1.4 節）。ホスト（[JsonUINavigationHost]・[JsonUITabHost]）が持ち、
 * 下の層（シートでない層）のいちばん上の画面が書く。ホストはこの見た目で、バー・タブのバー・状態バーの文字を描く
 * （iOS の `preferredColorScheme` がウィンドウ全体に効くのと同じ）。
 */
@Stable
internal class JsonUIScreenAppearance {
    /** 固定した見た目。`null`・`system` なら固定しない（骨格・テーマ・端末に従う）。 */
    var value: JsonUIAppearance? by mutableStateOf(null)

    /** 固定した見た目（`system` は `null`）。 */
    val fixed: JsonUIAppearance? get() = value?.takeIf { it != JsonUIAppearance.SYSTEM }
}

/** 画面が見た目を書くところ。シートの中・選んでいないタブでは `null`（書かない）。 */
internal val LocalJsonUIScreenAppearance = staticCompositionLocalOf<JsonUIScreenAppearance?> { null }

/**
 * [appearance] が `light` / `dark` の間、状態バーの文字（とアイコン）をその見た目の色にする（`dark` なら明るい文字）。
 * 外れたら（`system`・`null` になる・ホストが消える）、固定する前の色に戻す。
 */
@Composable
internal fun JsonUIStatusBarAppearance(appearance: JsonUIAppearance?) {
    val view = LocalView.current
    val light = when (appearance) {
        JsonUIAppearance.LIGHT -> true
        JsonUIAppearance.DARK -> false
        JsonUIAppearance.SYSTEM, null -> null
    }
    DisposableEffect(view, light) {
        if (light == null || view.isInEditMode) return@DisposableEffect onDispose {}
        val window = view.context.findActivity()?.window ?: return@DisposableEffect onDispose {}
        val before = window.lightStatusBar()
        window.setLightStatusBar(light)
        onDispose { window.setLightStatusBar(before) }
    }
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

private fun Window.lightStatusBar(): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val controller = insetsController
        controller != null && controller.systemBarsAppearance and WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS != 0
    } else {
        @Suppress("DEPRECATION")
        decorView.systemUiVisibility and View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR != 0
    }

/** Android 11 以降は `WindowInsetsController` で、それより前は `systemUiVisibility` で変える（androidx の WindowCompat と同じ分け方）。 */
private fun Window.setLightStatusBar(light: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val flag = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
        insetsController?.setSystemBarsAppearance(if (light) flag else 0, flag)
    } else {
        @Suppress("DEPRECATION")
        val flags = decorView.systemUiVisibility
        val flag = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
        @Suppress("DEPRECATION")
        decorView.systemUiVisibility = if (light) flags or flag else flags and flag.inv()
    }
}
