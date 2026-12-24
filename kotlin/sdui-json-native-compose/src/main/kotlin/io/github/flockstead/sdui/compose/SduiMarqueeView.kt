package io.github.flockstead.sdui.compose

import android.provider.Settings
import androidx.compose.animation.core.withInfiniteAnimationFrameNanos
import androidx.compose.foundation.layout.Row
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.component.SduiAlignment
import io.github.flockstead.sdui.core.component.SduiComponent

/**
 * `marquee`（中身を横に流し続ける帯。仕様 13 節）。中身の位置はコアの [SduiComponent.Marquee.offset] が決める（SwiftUI と同じ）。
 *
 * - 帯の幅は、親が出した幅いっぱい（上限が無ければ中身の幅）。高さは中身の高さ。中身は `row` と同じに並べ、横は上限なしで測る
 *   （[children] の側で、`scroll` の横の中と同じ扱いにする）。
 * - 中身は 1 つだけ描き、帯の端の外へ出切ったら反対の端の外から入る（子を 2 度描かないので、`onAppear` なども 1 度だけ）。
 * - 端末の「アニメーションを削除」（アニメーションの速度が 0）では止め、先頭に置く。UI のテスト（無限のアニメーションを止める）では
 *   先頭のまま。裏にいる間は描き直さない（戻ると、経過時間の分だけ進んだ位置から続く。SwiftUI と同じ）。出るたびに先頭から流し始める。
 * - 位置は置く段（placement）でだけ読む（毎フレームの組み立て直しを起こさない）。帯の外にはみ出した分は切る。
 */
@Composable
internal fun SduiMarqueeView(marquee: SduiComponent.Marquee, modifier: Modifier, children: @Composable () -> Unit) {
    val context = LocalContext.current
    val reduceMotion = remember(context) {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }
    val elapsedNanos = remember { mutableLongStateOf(0L) }
    // 大きさを測るだけの写し（firstFit）は描かないので、流さない。
    if (!reduceMotion && !LocalSduiMeasureOnly.current) {
        LaunchedEffect(Unit) {
            val start = withInfiniteAnimationFrameNanos { it }
            while (true) {
                withInfiniteAnimationFrameNanos { elapsedNanos.longValue = it - start }
            }
        }
    }
    Layout(
        content = {
            Row(horizontalArrangement = spacing(marquee.spacing), verticalAlignment = marquee.alignment.vertical) { children() }
        },
        modifier = modifier.clipToBounds(),
    ) { measurables, constraints ->
        val placeable = measurables.firstOrNull()?.measure(Constraints(maxHeight = constraints.maxHeight))
        val contentWidth = placeable?.width ?: 0
        val width = if (constraints.hasBoundedWidth) constraints.maxWidth else contentWidth.coerceAtLeast(constraints.minWidth)
        val height = (placeable?.height ?: 0).coerceIn(constraints.minHeight, constraints.maxHeight)
        layout(width, height) {
            placeable ?: return@layout
            val offset = marquee.offset(
                seconds = elapsedNanos.longValue / 1e9,
                contentWidth = contentWidth.toDp().value.toDouble(),
                frameWidth = width.toDp().value.toDouble(),
                paused = reduceMotion,
            )
            // 書き終わりの向きが正（右から左の書字方向なら placeRelative が左右を返す）。枠が中身より高ければ、縦は `alignment` に従う
            // （`row` と同じ。SwiftUI は外の枠の揃えで同じ所に置く）。
            val y = when (marquee.alignment) {
                SduiAlignment.START -> 0
                SduiAlignment.CENTER -> (height - placeable.height) / 2
                SduiAlignment.END -> height - placeable.height
            }
            placeable.placeRelative(offset.dp.roundToPx(), y)
        }
    }
}
