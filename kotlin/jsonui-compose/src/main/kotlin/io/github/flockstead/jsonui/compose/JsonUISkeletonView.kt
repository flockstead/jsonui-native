package io.github.flockstead.jsonui.compose

import android.provider.Settings
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUISkeletonShape

/**
 * `skeleton`（読み込み中の形だけの仮の表示。仕様 13 節）。大きさ・明滅の明るさはコアの [JsonUIComponent.Skeleton] が決める
 * （SwiftUI と同じ）。
 *
 * - `text`: 高さ 12 の角の丸い帯を、間を 8 空けて `lines` 本、幅いっぱいに並べる（2 本以上なら最後の帯は 6 割の幅）。
 * - `rect`: 枠いっぱいの角の丸い箱（高さを書かなければ 16）。幅は、書かなければいっぱい。
 * - `circle`: 枠に収まる丸（大きさを書かなければ 40×40。幅だけ書けば、その幅の丸）。
 * - 明滅は 1.6 秒で 1 周。数え始めは端末の時計（起動からの時間）なので、出た時刻の違うスケルトンもそろって明滅する（iOS と同じ）。
 *   端末の「アニメーションを削除」（アニメーションの速度が 0）なら止める。無限の動きを止める UI のテストでは不透明度 1 のまま。
 * - 読み上げでは読まない（`accessibilityLabel` を書けば、その名前で読む。12.1 節）。
 *
 * @param sizedHeight 高さを共通のスタイル（`height`・`aspectRatio`）で決めているか。
 * @param sized 幅か高さを共通のスタイルで決めているか。
 */
@Composable
internal fun JsonUISkeletonView(skeleton: JsonUIComponent.Skeleton, sizedHeight: Boolean, sized: Boolean, modifier: Modifier) {
    val fill = (skeleton.color ?: JsonUIComponent.Skeleton.DEFAULT_COLOR).compose
    val opacity = skeletonOpacity()
    val pulse = Modifier.graphicsLayer { alpha = opacity() }
    when (skeleton.shape) {
        JsonUISkeletonShape.TEXT -> Column(
            modifier.fillMaxWidth().then(pulse),
            verticalArrangement = Arrangement.spacedBy(JsonUIComponent.Skeleton.LINE_SPACING.dp),
        ) {
            for (index in 0 until skeleton.lines) {
                val fraction = skeleton.lineWidthFraction(index).toFloat()
                Canvas(Modifier.fillMaxWidth().height(JsonUIComponent.Skeleton.LINE_HEIGHT.dp)) {
                    val radius = JsonUIComponent.Skeleton.LINE_CORNER_RADIUS.dp.toPx()
                    // 書き始め側から伸ばす（右から左の書字方向なら右から）。
                    val w = size.width * fraction
                    val x = if (layoutDirection == LayoutDirection.Rtl) size.width - w else 0f
                    drawRoundRect(fill, topLeft = Offset(x, 0f), size = Size(w, size.height), cornerRadius = CornerRadius(radius, radius))
                }
            }
        }
        JsonUISkeletonShape.RECT -> Canvas(
            modifier.fillMaxWidth()
                .then(if (sizedHeight) Modifier.fillMaxHeight() else Modifier.height(JsonUIComponent.Skeleton.RECT_HEIGHT.dp))
                .then(pulse),
        ) {
            val radius = JsonUIComponent.Skeleton.RECT_CORNER_RADIUS.dp.toPx()
            drawRoundRect(fill, cornerRadius = CornerRadius(radius, radius))
        }
        JsonUISkeletonShape.CIRCLE -> Canvas(
            (if (sized) modifier.aspectRatio(1f) else modifier.size(JsonUIComponent.Skeleton.CIRCLE_SIZE.dp)).then(pulse),
        ) {
            // 枠が正方形でなければ、短い辺の丸を上の書き始め側に置く（iOS と同じ）。
            val radius = minOf(size.width, size.height) / 2f
            val x = if (layoutDirection == LayoutDirection.Rtl) size.width - radius else radius
            drawCircle(fill, radius = radius, center = Offset(x, radius))
        }
    }
}

/** 今の明滅の不透明度を返す関数（描く段で読み、組み立て直しを毎フレーム起こさない）。 */
@Composable
private fun skeletonOpacity(): () -> Float {
    val context = LocalContext.current
    val reduceMotion = remember(context) {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }
    if (reduceMotion) return { 1f }
    val phase = jsonUIClockPhase(PULSE_PERIOD_MILLIS)
    return { JsonUIComponent.Skeleton.pulseOpacity(phase() / 1000.0, reduceMotion = false).toFloat() }
}

/** 明滅の 1 周（ミリ秒）。 */
private val PULSE_PERIOD_MILLIS = (JsonUIComponent.Skeleton.PULSE_PERIOD * 1000).toLong()
