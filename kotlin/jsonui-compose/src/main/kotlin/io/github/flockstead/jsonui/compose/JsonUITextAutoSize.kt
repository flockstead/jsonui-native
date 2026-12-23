package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.github.flockstead.jsonui.core.style.JsonUITextStyle
import kotlin.math.floor

/** 縮める字の大きさの刻み（sp。仕様 12 節の `minimumScaleFactor`）。 */
private const val AUTO_SIZE_STEP = 0.25f

/**
 * `minimumScaleFactor`（仕様 12 節）を Compose の [TextAutoSize] にする。`maxLines` が無い・割合が 1 以上・字の大きさが sp で
 * 決まっていなければ `null`（縮めない）。[compose] はこの文字の見た目を Compose の形にしたもの（字の大きさを読む。
 * `JsonUITextStyle.compose` は大きさを必ず sp で決めるので、sp でない道は来ない）。
 *
 * 最小の大きさは、最大から刻みの整数倍だけ下げた所にそろえる（`大きさ × 割合` 以上で、差は刻み未満）。StepBased は最小から刻みで
 * 上げていくので、そろえないと入る文字でも最大に届かず、縮めない iOS とずれる。行の高さ・文字の間隔は sp のまま縮めない。
 */
internal fun JsonUITextStyle.autoSize(compose: TextStyle): TextAutoSize? {
    val factor = minimumScaleFactor ?: return null
    val size = compose.fontSize
    if (maxLines == null || factor >= 1 || !size.isSp || size.value <= 0f) return null
    val steps = floor(size.value * (1 - factor) / AUTO_SIZE_STEP).toFloat()
    val min = (size.value - steps * AUTO_SIZE_STEP).sp
    return TextAutoSize.StepBased(minFontSize = min, maxFontSize = size, stepSize = AUTO_SIZE_STEP.sp)
}

/**
 * 縮めるときは、部分（`spans`）の字の大きさを全体の大きさ [base] に対する割合（em）にする。sp のままだと全体の大きさを
 * 縮めても部分が縮まない（仕様 12 節。ノード全体を同じ割合で縮める）。割合は px で求める（Android 14 以降は大きな文字の設定で
 * sp から px への換算が比例しないので、sp の比だと縮めないときの大きさまで変わる）。
 */
internal fun SpanStyle.relativeTo(base: TextUnit, density: Density): SpanStyle {
    if (!fontSize.isSp || !base.isSp || base.value <= 0f) return this
    val ratio = with(density) { fontSize.toPx() / base.toPx() }
    return if (ratio.isFinite() && ratio > 0f) copy(fontSize = ratio.em) else this
}
