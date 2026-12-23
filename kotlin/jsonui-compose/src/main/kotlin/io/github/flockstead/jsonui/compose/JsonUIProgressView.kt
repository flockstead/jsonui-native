package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIProgressShape

/**
 * `progress`（進み具合のバー・円。仕様 13 節）。Android の標準（Material 3 の LinearProgressIndicator・
 * CircularProgressIndicator）の形にそろえ、Material のライブラリには依存せずに描く。色は Material 3 の既定の配色
 * （baseline）の primary と secondaryContainer を写し、端末のダークモードに合わせる。大きさは決まっていて（バーは高さ 4 で
 * 幅いっぱい、円は 40×40）、`width`・`height` を書いても中の絵は変わらない（枠の左上に置く。SwiftUI と同じ）。
 *
 * - バー: 高さ 4dp の角の丸い溝に、進んだ分を書き始め側から塗る。終わりの見えない形は、溝の 3 割の塗りが 1.2 秒で流れ続ける（端末の時計で数え、iOS と同じ動き）。
 * - 円: 直径 40dp・線の太さ 4dp の輪を 12 時から時計回りに塗る。終わりの見えない形は、弧が回り続ける。
 * - 読み上げは TalkBack の進み具合（`progressBarRangeInfo`）。値があれば「何パーセント」、無ければ処理中として読む。
 */
@Composable
internal fun JsonUIProgressView(progress: JsonUIComponent.Progress, modifier: Modifier) {
    val dark = isSystemInDarkTheme()
    val tint = progress.color?.compose ?: jsonUIAccent() ?: if (dark) PRIMARY_DARK else PRIMARY_LIGHT
    val track = progress.trackColor?.compose ?: if (dark) TRACK_DARK else TRACK_LIGHT
    val value = progress.value?.toFloat()
    val semantics = Modifier.semantics { progressBarRangeInfo = progress.rangeInfo }
    // 動きの値は描く段で読む（組み立て直しを毎フレーム起こさない）。
    val moving = if (value == null) indeterminatePhase() else null
    // aspectRatio の枠は中身を枠ちょうどの大きさで測るので、絵は決まった大きさのまま枠の左上に置く（width・height の枠と同じ。
    // SwiftUI と同じ。仕様 13 節）。
    val frame = modifier.wrapContentSize(Alignment.TopStart)
    when (progress.shape) {
        JsonUIProgressShape.BAR -> {
            val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
            Canvas(frame.fillMaxWidth().height(BAR_HEIGHT.dp).then(semantics)) {
                val radius = CornerRadius(size.height / 2, size.height / 2)
                drawRoundRect(track, cornerRadius = radius)
                // 流れる塗りは溝の丸みの外に出さない。
                val groove = Path().apply { addRoundRect(RoundRect(0f, 0f, size.width, size.height, radius)) }
                clipPath(groove) {
                    if (value != null) {
                        val w = size.width * value
                        drawRoundRect(tint, topLeft = Offset(if (rtl) size.width - w else 0f, 0f), size = Size(w, size.height), cornerRadius = radius)
                    } else {
                        // 溝の左の外から右の外へ流す（右から左の書字方向なら逆向き）。
                        val length = size.width * SEGMENT
                        val x = -length + (size.width + length) * (moving?.invoke() ?: 0f)
                        drawRoundRect(tint, topLeft = Offset(if (rtl) size.width - x - length else x, 0f), size = Size(length, size.height), cornerRadius = radius)
                    }
                }
            }
        }
        JsonUIProgressShape.CIRCLE -> Canvas(frame.size(RING_SIZE.dp).then(semantics)) {
            val stroke = RING_STROKE.dp.toPx()
            if (value != null) {
                ring(track, 0f, 360f, stroke)
                // 0 のときは何も塗らない（丸い線端の点を出さない。SwiftUI の trim(0, 0) と同じ）。
                if (value > 0f) ring(tint, -90f, 360f * value, stroke)
            } else {
                ring(tint, -90f + 360f * (moving?.invoke() ?: 0f), SPIN_SWEEP, stroke)
            }
        }
    }
}

/** 読み上げの進み具合（値が無ければ処理中）。ラベルで意味づけを作り直すときも、これを付け直す（JsonUIAccessibilityModifier）。 */
internal val JsonUIComponent.Progress.rangeInfo: ProgressBarRangeInfo
    get() = value?.let { ProgressBarRangeInfo(it.toFloat(), 0f..1f) } ?: ProgressBarRangeInfo.Indeterminate

/**
 * 終わりの見えない形の動き（0 から 1 へ繰り返す）。値は描く段で読む。端末の時計で数えるので、並べたバーもそろって流れる
 * （iOS が時刻から位置を決めるのと同じ。[jsonUIClockPhase]）。
 */
@Composable
private fun indeterminatePhase(): () -> Float {
    val phase = jsonUIClockPhase(CYCLE_MILLIS.toLong())
    return { (phase() / CYCLE_MILLIS).toFloat() }
}

/** 線の太さの半分だけ内側に、[start] 度から [sweep] 度の弧を描く（枠からはみ出さないように）。 */
private fun DrawScope.ring(color: Color, start: Float, sweep: Float, stroke: Float) {
    drawArc(
        color = color,
        startAngle = start,
        sweepAngle = sweep,
        useCenter = false,
        topLeft = Offset(stroke / 2, stroke / 2),
        size = Size(size.width - stroke, size.height - stroke),
        style = Stroke(width = stroke, cap = StrokeCap.Round),
    )
}

private const val BAR_HEIGHT = 4
private const val RING_SIZE = 40
private const val RING_STROKE = 4
private const val SEGMENT = 0.3f
private const val CYCLE_MILLIS = 1200
private const val SPIN_SWEEP = 270f

// Material 3 の baseline の primary・secondaryContainer。
private val PRIMARY_LIGHT = Color(0xFF6750A4)
private val PRIMARY_DARK = Color(0xFFD0BCFF)
private val TRACK_LIGHT = Color(0xFFE8DEF8)
private val TRACK_DARK = Color(0xFF4A4458)
