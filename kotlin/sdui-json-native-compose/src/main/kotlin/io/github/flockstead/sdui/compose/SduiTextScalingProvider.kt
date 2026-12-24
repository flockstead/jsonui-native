package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.style.SduiTextScaling
import io.github.flockstead.sdui.core.style.SduiTheme

/** `textScaling` を当てる前の（端末の設定の）[Density]。外側に `textScaling` が無ければ `null`。 */
internal val LocalSduiSystemDensity = staticCompositionLocalOf<Density?> { null }

/**
 * [content] の中の文字の拡大を [scaling] にする（仕様 12 節の `textScaling`）。`null` なら外側のまま。
 *
 * 文字の大きさ・行の高さ・文字の間隔はどれも sp なので、`LocalDensity` の sp の拡大だけを替える（dp は変えない）。倍率の上限は、
 * その倍率の設定の端末と同じ拡大にする（Android 14 以降の、大きい文字ほど控えめな拡大も、Compose の [Density] が倍率から決める）。
 */
@Composable
internal fun SduiTextScalingProvider(scaling: SduiTextScaling?, content: @Composable () -> Unit) {
    val outer = LocalDensity.current
    val outerSystem = LocalSduiSystemDensity.current
    val system = outerSystem ?: outer
    val limit = (scaling as? SduiTextScaling.UpTo)?.scale?.toFloat()?.takeIf { system.fontScale > it }
    val density = when {
        scaling == null -> outer
        scaling == SduiTextScaling.Fixed -> remember(system) { Density(system.density, 1f) }
        limit != null -> remember(system, limit) { Density(system.density, limit) }
        else -> system
    }
    CompositionLocalProvider(
        LocalDensity provides density,
        LocalSduiSystemDensity provides if (scaling == null) outerSystem else system,
        content = content,
    )
}

/**
 * 描く間に `textScaling` を持ちうるノードか。値の有無で包んだり外したりすると中身が作り直される（`onAppear` がもう一度走る）ので、
 * 名前付きのスタイル（`props.style`）を書いたノードは、テーマのどれかのスタイルが `textScaling` を持てば、いつも包む。
 */
internal fun writesTextScaling(node: SduiNode, props: Map<String, JsonValue>, theme: SduiTheme?): Boolean =
    SduiTextScaling.KEY in props ||
        (theme != null && (node.propsBinding as? SduiBinding.Object)?.fields?.containsKey("style") == true && theme.styles.values.any { SduiTextScaling.KEY in it })

/**
 * 別の窓（`Dialog`）の中へ、開いた所の `textScaling` を引き継ぐ。窓は `LocalDensity` を端末の設定に戻すので、開いた所の [density] を
 * もう一度渡す。`textScaling` の外なら何もしない（窓の設定のまま）。
 */
@Composable
internal fun SduiKeepTextScaling(density: Density, content: @Composable () -> Unit) {
    if (LocalSduiSystemDensity.current == null) content() else CompositionLocalProvider(LocalDensity provides density, content = content)
}
