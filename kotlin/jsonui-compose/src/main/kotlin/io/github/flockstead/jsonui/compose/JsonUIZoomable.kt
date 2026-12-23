package io.github.flockstead.jsonui.compose

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntSize
import io.github.flockstead.jsonui.core.component.JsonUIImageZoom
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/**
 * `zoomable` の `image`（仕様 13 節）。その場でピンチ・ダブルタップで拡大し、拡大している間は指でずらせる。
 * 倍率・ずらしの決め方はコアの [JsonUIImageZoom]（iOS と同じ値。長さは dp で渡す）。元の大きさの間は 1 本指のドラッグを
 * 受けない（`pager` の横のめくりに渡す）。押す操作は拡大に使い、外の `onTap` には届けない。拡大した絵は、外側の枠で切る
 * （呼ぶ側が `clipToBounds` を掛ける）。[key] が変わったら（別の画像になったら）元の大きさに戻す。
 * ダブルタップは 0.25 秒、ピンチの後に元の大きさへ戻すのは 0.2 秒かけて動かす（長さはコアの [JsonUIImageZoom.DOUBLE_TAP_MILLIS]・[JsonUIImageZoom.SETTLE_MILLIS]。曲線は easeOut。SwiftUI と同じ）。
 * ピンチ・ずらしは指に付いてすぐ動かす。
 */
@Composable
internal fun Modifier.jsonUIZoomable(enabled: Boolean, key: Any?): Modifier {
    if (!enabled) return this
    // zoom は押す操作が読む行き先、shown は描く値（動かしている間だけ zoom と違う）。
    var zoom by remember(key) { mutableStateOf(JsonUIImageZoom.IDENTITY) }
    var shown by remember(key) { mutableStateOf(Shown(1.0, 0.0, 0.0)) }
    var size by remember { mutableStateOf(IntSize.Zero) }
    val density = LocalDensity.current.density.toDouble()
    val scope = rememberCoroutineScope()
    var motion by remember(key) { mutableStateOf<Job?>(null) }

    // すぐ切り替える（ピンチ・ずらし・枠の大きさの変化）。動かしている途中なら止める。
    fun jump(to: JsonUIImageZoom) {
        motion?.cancel()
        zoom = to
        shown = Shown(to)
    }

    // 今描いている所から [to] まで、[millis] ミリ秒かけて動かす。
    fun glide(to: JsonUIImageZoom, millis: Int) {
        motion?.cancel()
        zoom = to
        val from = shown
        val target = Shown(to)
        if (from == target) return
        motion = scope.launch {
            animate(0f, 1f, animationSpec = tween(millis, easing = EASE_OUT)) { t, _ -> shown = from.lerp(target, t.toDouble()) }
        }
    }

    // 枠の大きさ（dp）。押す操作の中では、そのときの大きさを読む（作ったときの値を握らない）。
    fun width() = size.width / density
    fun height() = size.height / density
    val state = rememberTransformableState { zoomChange, panChange, _ ->
        jump(
            zoom.pinched(zoomChange.toDouble(), width(), height())
                .panned(panChange.x / density, panChange.y / density, width(), height()),
        )
    }
    // ピンチを終えたとき、1 の近くで止めていたら元の大きさに戻す（めくれなくならないように）。
    LaunchedEffect(state) {
        snapshotFlow { state.isTransformInProgress }.collect { active -> if (!active) glide(zoom.settled(), JsonUIImageZoom.SETTLE_MILLIS) }
    }
    return this
        .onSizeChanged {
            size = it
            // 枠の大きさが変わったら（回転など）、ずらしを新しい大きさに収め直す。
            jump(JsonUIImageZoom.of(zoom.scale, zoom.offsetX, zoom.offsetY, width(), height()))
        }
        // ダブルタップで拡大・元に戻す。1 回だけの押しも受け止め、外の onTap に届けない。
        .pointerInput(key, density) {
            detectTapGestures(
                onDoubleTap = { point ->
                    glide(zoom.doubleTapped(point.x / density, point.y / density, width(), height()), JsonUIImageZoom.DOUBLE_TAP_MILLIS)
                },
                onTap = {},
            )
        }
        // 拡大している間だけ 1 本指でずらす（元の大きさでは pager のめくりに渡す）。2 本指のピンチはいつも受ける。
        .transformable(state, canPan = { zoom.isZoomed })
        .graphicsLayer {
            scaleX = shown.scale.toFloat()
            scaleY = shown.scale.toFloat()
            translationX = (shown.offsetX * density).toFloat()
            translationY = (shown.offsetY * density).toFloat()
        }
}

/** 描く倍率とずらし（dp）。動かす途中の値は、倍率とずらしをそれぞれまっすぐ間を取る（SwiftUI の `scaleEffect`・`offset` と同じ）。 */
private data class Shown(val scale: Double, val offsetX: Double, val offsetY: Double) {
    constructor(zoom: JsonUIImageZoom) : this(zoom.scale, zoom.offsetX, zoom.offsetY)

    fun lerp(to: Shown, t: Double): Shown =
        Shown(scale + (to.scale - scale) * t, offsetX + (to.offsetX - offsetX) * t, offsetY + (to.offsetY - offsetY) * t)
}

/** SwiftUI の `easeOut`（3 次ベジェ 0, 0, 0.58, 1）。 */
private val EASE_OUT = CubicBezierEasing(0f, 0f, 0.58f, 1f)
