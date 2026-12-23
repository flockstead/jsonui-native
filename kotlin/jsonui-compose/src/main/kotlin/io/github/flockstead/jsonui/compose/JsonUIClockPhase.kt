package io.github.flockstead.jsonui.compose

import android.os.SystemClock
import androidx.compose.animation.core.withInfiniteAnimationFrameNanos
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.remember

/**
 * 繰り返す動き（`skeleton` の明滅・`progress` の終わりの見えない形）の、1 周の中の今の位置（ミリ秒。0 以上 [periodMillis] 未満）を
 * 返す関数。値は描く段で読む（組み立て直しを毎フレーム起こさない）。
 *
 * 数え始めは端末の時計（起動からの時間）で、部品が出た時刻を使わないので、後から出た部品も先に出た部品とそろって動く
 * （iOS が時刻から位置を決めるのと同じ）。無限の動きを止める所（UI のテスト・スクショ）では最初のコマを待たずに止まるので、
 * 0 のまま（動く前の絵）。
 */
@Composable
internal fun jsonUIClockPhase(periodMillis: Long): () -> Double {
    val millis = remember { mutableDoubleStateOf(0.0) }
    LaunchedEffect(periodMillis) {
        while (true) {
            withInfiniteAnimationFrameNanos { millis.doubleValue = jsonUIClockPhaseMillis(SystemClock.uptimeMillis(), periodMillis) }
        }
    }
    return { millis.doubleValue }
}

/**
 * 時計 [uptimeMillis] の、1 周 [periodMillis] の中の位置（ミリ秒）。1 周に収めてから倍精度にするので、長く動いた端末でも桁を落とさない。
 * [periodMillis] が 0 以下なら 0（動かさない）。
 */
internal fun jsonUIClockPhaseMillis(uptimeMillis: Long, periodMillis: Long): Double =
    if (periodMillis <= 0) 0.0 else Math.floorMod(uptimeMillis, periodMillis).toDouble()
