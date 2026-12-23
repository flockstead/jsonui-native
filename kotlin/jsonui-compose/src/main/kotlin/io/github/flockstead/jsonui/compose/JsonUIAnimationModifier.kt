package io.github.flockstead.jsonui.compose

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.slideIn
import androidx.compose.animation.slideOut
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import io.github.flockstead.jsonui.core.component.JsonUIAxis
import io.github.flockstead.jsonui.core.style.JsonUIAnimation
import io.github.flockstead.jsonui.core.style.JsonUIAnimationCurve
import io.github.flockstead.jsonui.core.style.JsonUIBorder
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.JsonUICornerRadii
import io.github.flockstead.jsonui.core.style.JsonUIEdge
import io.github.flockstead.jsonui.core.style.JsonUIEdgeInsets
import io.github.flockstead.jsonui.core.style.JsonUISize
import io.github.flockstead.jsonui.core.style.JsonUIStyle
import io.github.flockstead.jsonui.core.style.JsonUITransition
import io.github.flockstead.jsonui.core.style.JsonUITransitionKind
import kotlin.math.PI
import kotlin.math.roundToInt

/** 仕様 12 節の `curve` の減衰比（`spring`）。SwiftUI の `dampingFraction` と同じ値。 */
private const val SPRING_DAMPING_RATIO = 0.825f

/** `scale` の出入りの始まりと終わりの倍率（仕様 1.1 節）。 */
private const val TRANSITION_SCALE = 0.8f

/** Compose の動きの決まり。長さ 0 はすぐ切り替える。 */
internal fun <T> JsonUIAnimation.spec(): FiniteAnimationSpec<T> {
    // 1 ミリ秒に満たない長さは、すぐ切り替える（ばねの硬さが無限大にならないように）。
    val millis = duration.roundToInt()
    if (millis <= 0) return snap()
    return when (curve) {
        JsonUIAnimationCurve.EASE_IN_OUT -> tween(millis, easing = CubicBezierEasing(0.42f, 0f, 0.58f, 1f))
        JsonUIAnimationCurve.EASE_IN -> tween(millis, easing = CubicBezierEasing(0.42f, 0f, 1f, 1f))
        JsonUIAnimationCurve.EASE_OUT -> tween(millis, easing = CubicBezierEasing(0f, 0f, 0.58f, 1f))
        JsonUIAnimationCurve.LINEAR -> tween(millis, easing = LinearEasing)
        // SwiftUI の response（ばねの周期）に合わせる。質量 1 のばねの周期 T は 2π / √硬さ なので、硬さ = (2π / T)²。
        JsonUIAnimationCurve.SPRING -> {
            val omega = 2 * PI / (millis / 1000.0)
            spring(dampingRatio = SPRING_DAMPING_RATIO, stiffness = (omega * omega).toFloat())
        }
    }
}

/** `slide` で、自分の大きさだけ辺の側にずらした位置。`start` / `end` は画面の向きで左右を決める。 */
private fun JsonUIEdge.offset(size: IntSize, rightToLeft: Boolean): IntOffset = when (this) {
    JsonUIEdge.TOP -> IntOffset(0, -size.height)
    JsonUIEdge.BOTTOM -> IntOffset(0, size.height)
    JsonUIEdge.START -> IntOffset(if (rightToLeft) size.width else -size.width, 0)
    JsonUIEdge.END -> IntOffset(if (rightToLeft) -size.width else size.width, 0)
}

/**
 * 現れるときの動き（仕様 1.1 節）。[axis] は親が並べる向きで、その向きに場所を広げながら現れる（周りの子が同じ動きで移る）。
 * `stack` の中（`null`）では場所を広げない。
 */
internal fun JsonUITransition.enter(axis: JsonUIAxis?, rightToLeft: Boolean): EnterTransition {
    var t = fadeIn(animation.spec())
    t += when (kind) {
        JsonUITransitionKind.FADE -> EnterTransition.None
        JsonUITransitionKind.SCALE -> scaleIn(animation.spec(), initialScale = TRANSITION_SCALE)
        JsonUITransitionKind.SLIDE -> slideIn(animation.spec()) { edge.offset(it, rightToLeft) }
    }
    t += when (axis) {
        JsonUIAxis.VERTICAL -> expandVertically(animation.spec(), clip = false)
        JsonUIAxis.HORIZONTAL -> expandHorizontally(animation.spec(), clip = false)
        null -> EnterTransition.None
    }
    return t
}

/** 消えるときの動き（[enter] の逆）。 */
internal fun JsonUITransition.exit(axis: JsonUIAxis?, rightToLeft: Boolean): ExitTransition {
    var t = fadeOut(animation.spec())
    t += when (kind) {
        JsonUITransitionKind.FADE -> ExitTransition.None
        JsonUITransitionKind.SCALE -> scaleOut(animation.spec(), targetScale = TRANSITION_SCALE)
        JsonUITransitionKind.SLIDE -> slideOut(animation.spec()) { edge.offset(it, rightToLeft) }
    }
    t += when (axis) {
        JsonUIAxis.VERTICAL -> shrinkVertically(animation.spec(), clip = false)
        JsonUIAxis.HORIZONTAL -> shrinkHorizontally(animation.spec(), clip = false)
        null -> ExitTransition.None
    }
    return t
}

/**
 * `animation`（仕様 12 節）があれば、`opacity`・`background` の色・`cornerRadius`・`border`・数の `width` / `height`・
 * `padding` を、前の値から動かした途中の値にしたスタイルを返す。無ければそのまま返す。指定なしは、描かない値
 * （不透明・透明・0）として動かし、動き終わったら指定なしに戻す。`width` / `height` は、数から数へ変えたときだけ値を動かす
 * （指定なし・`fill` と数の間は、[jsonUISizeKindAnimation] が外枠を今の大きさから動かす）。`spring` は目標を少し行き過ぎるので、描ける範囲に収める
 * （`padding` などは負にしない。`opacity` は 0〜1）。
 */
@Composable
internal fun animatedStyle(style: JsonUIStyle): JsonUIStyle {
    val animation = style.animation ?: return style
    val opacity by animateFloatAsState((style.opacity ?: 1.0).toFloat(), animation.spec(), label = "opacity")
    val background by animateColorAsState(style.background?.compose ?: Color.Transparent, animation.spec(), label = "background")
    val corners = style.cornerRadii
    val cornerTopStart by animateFloatAsState((corners?.topStart ?: 0.0).toFloat(), animation.spec(), label = "cornerTopStart")
    val cornerTopEnd by animateFloatAsState((corners?.topEnd ?: 0.0).toFloat(), animation.spec(), label = "cornerTopEnd")
    val cornerBottomStart by animateFloatAsState((corners?.bottomStart ?: 0.0).toFloat(), animation.spec(), label = "cornerBottomStart")
    val cornerBottomEnd by animateFloatAsState((corners?.bottomEnd ?: 0.0).toFloat(), animation.spec(), label = "cornerBottomEnd")
    val borderWidth by animateFloatAsState((style.border?.width ?: 0.0).toFloat(), animation.spec(), label = "borderWidth")
    val borderColor by animateColorAsState(style.border?.color?.compose ?: Color.Transparent, animation.spec(), label = "borderColor")
    val fixedWidth = (style.width as? JsonUISize.Fixed)?.value
    val fixedHeight = (style.height as? JsonUISize.Fixed)?.value
    // 数でなくなったら動きを作り直す（次に数になったとき、前の数や 0 から伸ばさない）。
    val width by key(fixedWidth != null) { animateFloatAsState((fixedWidth ?: 0.0).toFloat(), animation.spec(), label = "width") }
    val height by key(fixedHeight != null) { animateFloatAsState((fixedHeight ?: 0.0).toFloat(), animation.spec(), label = "height") }
    val padding = style.padding
    val top by animateFloatAsState((padding?.top ?: 0.0).toFloat(), animation.spec(), label = "paddingTop")
    val start by animateFloatAsState((padding?.start ?: 0.0).toFloat(), animation.spec(), label = "paddingStart")
    val bottom by animateFloatAsState((padding?.bottom ?: 0.0).toFloat(), animation.spec(), label = "paddingBottom")
    val end by animateFloatAsState((padding?.end ?: 0.0).toFloat(), animation.spec(), label = "paddingEnd")
    val paddingMoving = padding != null || top != 0f || start != 0f || bottom != 0f || end != 0f
    fun length(value: Float): Double = value.coerceAtLeast(0f).toDouble()
    val cornersAtZero = cornerTopStart == 0f && cornerTopEnd == 0f && cornerBottomStart == 0f && cornerBottomEnd == 0f
    val animatedCorners = if (corners == null && cornersAtZero) {
        null
    } else {
        JsonUICornerRadii(length(cornerTopStart), length(cornerTopEnd), length(cornerBottomStart), length(cornerBottomEnd))
    }
    return style.copy(
        opacity = if (style.opacity == null && opacity == 1f) null else opacity.coerceIn(0f, 1f).toDouble(),
        // グラデーションのときは色の背景を描かない（同時には値を持たない）。
        background = if (style.backgroundGradient != null || (style.background == null && background.alpha == 0f)) null else background.jsonUI,
        // 4 つ同じ値なら cornerRadius、違えば corners（どちらか一方だけ。パースした値と同じ形）。
        corners = animatedCorners?.takeUnless { it.isUniform },
        cornerRadius = animatedCorners?.takeIf { it.isUniform }?.topStart,
        border = if (style.border == null && (borderWidth == 0f || borderColor.alpha == 0f)) {
            null
        } else {
            JsonUIBorder(length(borderWidth), borderColor.jsonUI)
        },
        width = if (style.width is JsonUISize.Fixed) JsonUISize.Fixed(length(width)) else style.width,
        height = if (style.height is JsonUISize.Fixed) JsonUISize.Fixed(length(height)) else style.height,
        padding = if (paddingMoving) JsonUIEdgeInsets(length(top), length(start), length(bottom), length(end)) else null,
    )
}

/** Compose の色を JsonUI の色（sRGB の 0〜255）に戻す。 */
private val Color.jsonUI: JsonUIColor
    get() = JsonUIColor((red * 255).roundToInt(), (green * 255).roundToInt(), (blue * 255).roundToInt(), (alpha * 255).roundToInt())
