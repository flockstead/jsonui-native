package io.github.flockstead.jsonui.compose

import androidx.compose.animation.core.Animatable
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.unit.LayoutDirection
import io.github.flockstead.jsonui.core.style.JsonUIAppear
import io.github.flockstead.jsonui.core.style.JsonUITransition

/**
 * ノードの `appear`（仕様 1.1 節「出現の動き」）。初めて窓の見える範囲に入るまで動き始めの見た目（[JsonUIAppear.start]）で描き、
 * 入ったら（判定は [JsonUIAppear.reached]。スクロールなどに切り取られずに見えている範囲は [JsonUIAppear.viewport]）`appear` の長さと速さの変わり方で
 * 元の見た目へ動かす。場所は動かす前から取る
 * （描く段だけで変え、並べ方は変えない）。同じ画面では一度動いたら繰り返さない（[JsonUIScreenModel.appeared] に覚える）。
 * 「アニメーションを削除」の設定では初めから元の見た目で描く。[appear] が無ければ何もしない（SwiftUI の `JsonUIAppearModifier` と同じ）。
 *
 * @param key 画面の中で一意な名前（ノードの場所と項目のキー）。
 */
@Composable
internal fun jsonUIAppear(
    appear: JsonUITransition?,
    key: String,
    model: JsonUIScreenModel,
): Modifier {
    if (appear == null) return Modifier
    val reduceMotion = jsonUIReduceMotion()
    // 0 が動き始め、1 が元の見た目。済ませたノード（作り直した一覧の項目など）は 1 から始める。
    val progress = remember(model, key) { Animatable(if (reduceMotion || key in model.appeared) 1f else 0f) }
    var reached by remember(model, key) { mutableStateOf(progress.value >= 1f) }
    LaunchedEffect(reached) {
        if (reached && progress.value < 1f) progress.animateTo(1f, appear.animation.spec())
    }
    val start = remember(appear) { JsonUIAppear.start(appear) }
    val density = LocalDensity.current.density
    val rightToLeft = LocalLayoutDirection.current == LayoutDirection.Rtl
    // 測るのは動かす前の枠（graphicsLayer より外側で測る）。
    val probe = jsonUIReachedProbe(!reached) {
        if (key !in model.appeared) {
            model.appeared += key
            reached = true
        }
    }
    return probe.graphicsLayer {
        // 描く段で読むので、動く間に組み立て直さない。spring の行き過ぎで不透明度が 1 を超えないように収める。
        val t = progress.value
        val rest = 1f - t
        alpha = (start.opacity.toFloat() + (1f - start.opacity.toFloat()) * t).coerceIn(0f, 1f)
        val scale = start.scale.toFloat() + (1f - start.scale.toFloat()) * t
        scaleX = scale
        scaleY = scale
        // 書き始め側から終わり側が正（右から左の画面では左が正）。
        translationX = start.offsetX.toFloat() * rest * density * (if (rightToLeft) -1f else 1f)
        translationY = start.offsetY.toFloat() * rest * density
    }
}

/**
 * 付けたノードが初めて窓の見える範囲に入ったら [onReached] を呼ぶ（判定は [JsonUIAppear.reached]。スクロールなどに切り取られずに
 * 見えている範囲は [JsonUIAppear.viewport]）。`appear` と、グラフの出たときの動き（`animate`）が使う。[enabled] が偽なら何もしない。
 * 窓の中の位置と大きさは pt / dp にそろえて渡す。SwiftUI の `JsonUIReachedProbe` と同じ。
 */
@Composable
internal fun jsonUIReachedProbe(enabled: Boolean, onReached: () -> Unit): Modifier {
    if (!enabled) return Modifier
    val window = LocalWindowInfo.current.containerSize
    val density = LocalDensity.current.density
    return Modifier.onGloballyPositioned { coordinates ->
        val position = coordinates.positionInWindow()
        val frame = JsonUIAppear.Rect(
            (position.x / density).toDouble(),
            (position.y / density).toDouble(),
            (coordinates.size.width / density).toDouble(),
            (coordinates.size.height / density).toDouble(),
        )
        // 窓の大きさが取れなければ、枠を窓とみなす（見えたことにする。描かないままにしない。iOS と同じ）。
        val bounds = if (window.width > 0 && window.height > 0) {
            JsonUIAppear.Rect(0.0, 0.0, (window.width / density).toDouble(), (window.height / density).toDouble())
        } else {
            frame
        }
        // 祖先（スクロールなど）に切り取られた後の見えている部分。タブのバーの上で切れるスクロールの外にいる間は見えたことにしない。
        val clipped = coordinates.boundsInWindow()
        val visible = JsonUIAppear.Rect(
            (clipped.left / density).toDouble(),
            (clipped.top / density).toDouble(),
            (clipped.width / density).toDouble(),
            (clipped.height / density).toDouble(),
        )
        if (JsonUIAppear.reached(frame, JsonUIAppear.viewport(frame, visible, bounds))) onReached()
    }
}
