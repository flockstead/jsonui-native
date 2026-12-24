package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.key
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.SubcomposeLayout
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.constrainWidth
import io.github.flockstead.sdui.core.component.SduiAxis

/**
 * 大きさを測るためだけに組み立てた写しの中か（[SduiFirstFitView]）。写しは置かない（描かない・読み上げない・押せない）うえ、
 * 出たことにもしない: イベント・`data` の取得は [SduiScreenVisibility.HIDDEN] で、欄やスクロール先の登録・動画などはこの印で止める。
 */
internal val LocalSduiMeasureOnly = staticCompositionLocalOf { false }

/**
 * 残りを分け合う子を「いちばん長い子 × 数」で数える向き（`firstFit` が入るかを測っている向き。仕様 13 節）。その向きに上限なしで
 * 並べるもの（同じ向きに動く `scroll`・`list`・`grid`・`marquee`）の中では外し、中身の長さで数える（SwiftUI の `fitAxes` と同じ）。
 */
internal val LocalSduiFitAxes = staticCompositionLocalOf { emptySet<SduiAxis>() }

/** 外側に重なった `firstFit` の数（[SduiComponent.FirstFit.MAX_DEPTH] を超えたら測らない）。 */
internal val LocalSduiFitDepth = staticCompositionLocalOf { 0 }

/**
 * `firstFit`（仕様 13 節）。候補（[candidates] の番号）を前から順に、[axis] の向きに上限なしで測り、使ってよい長さに入った最初の 1 つを描く。
 * どれも入らなければ最後の候補を描く（最後は測らない）。上限が無ければ最初の候補を描く。[measures] が偽なら測らずに最後の候補を描く。SwiftUI は `ViewThatFits` で同じにする。
 *
 * Compose は同じ子を 2 回測れないので、測る写しと描くものを別に組み立てる。写しは出たことにしない（[LocalSduiMeasureOnly]）。
 */
@Composable
internal fun SduiFirstFitView(axis: SduiAxis, candidates: List<Int>, measures: Boolean, modifier: Modifier, content: @Composable (Int) -> Unit) {
    Box(modifier) {
        val last = candidates.lastOrNull() ?: return@Box
        SubcomposeLayout { constraints ->
            val horizontal = axis == SduiAxis.HORIZONTAL
            val limit = if (horizontal) constraints.maxWidth else constraints.maxHeight
            val unlimited = if (horizontal) {
                Constraints(maxHeight = constraints.maxHeight)
            } else {
                Constraints(maxWidth = constraints.maxWidth)
            }
            val chosen = candidates.firstOrNull { index ->
                if (!measures) return@firstOrNull index == last
                if (index == last || limit == Constraints.Infinity) return@firstOrNull true
                val measured = subcompose("measure:$index") { MeasureOnly(axis) { content(index) } }.map { it.measure(unlimited) }
                (measured.maxOfOrNull { if (horizontal) it.width else it.height } ?: 0) <= limit
            } ?: last
            val placeables = subcompose("draw:$chosen") { key(chosen) { content(chosen) } }.map { it.measure(constraints.copy(minWidth = 0, minHeight = 0)) }
            val width = (placeables.maxOfOrNull { it.width } ?: 0).coerceIn(constraints.minWidth, constraints.maxWidth)
            val height = (placeables.maxOfOrNull { it.height } ?: 0).coerceIn(constraints.minHeight, constraints.maxHeight)
            layout(width, height) { placeables.forEach { it.placeRelative(0, 0) } }
        }
    }
}

/** 中身を、[axis] の向きに上限の無い、測るだけの写しとして組み立てる。同じ向きに動く `scroll` などは、スクロールさせずに中身の大きさで並べる。 */
@Composable
private fun MeasureOnly(axis: SduiAxis, content: @Composable () -> Unit) {
    CompositionLocalProvider(
        LocalSduiMeasureOnly provides true,
        LocalSduiFitAxes provides LocalSduiFitAxes.current + axis,
        LocalSduiScreenVisibility provides SduiScreenVisibility.HIDDEN,
        LocalSduiUnboundedAxes provides LocalSduiUnboundedAxes.current + axis,
        LocalSduiScrollingAxes provides LocalSduiScrollingAxes.current + axis,
        LocalSduiScrollTargets provides null,
        LocalSduiFrameRecorder provides null,
        LocalSduiLayoutRecorder provides null,
    ) {
        Box(Modifier.clearAndSetSemantics {}, propagateMinConstraints = true) { content() }
    }
}

/** [SduiFitLinear] の子に渡す並べ方。残りを分け合う子に [huggingWeight] の印を付ける（主軸に上限が無くても、分け合う子として扱う）。 */
internal fun fitLinearSlot(axis: SduiAxis, overflow: Alignment): SduiChildSlot =
    SduiChildSlot(Modifier.huggingWeight(), axis, overflow, inRow = axis == SduiAxis.HORIZONTAL)

/**
 * 測るだけの写しの中の、主軸に上限の無い `column` / `row`。残りを分け合う子は、描くときに同じ長さになるので、いちばん長い子の長さを
 * 分け合う子の数だけ取る（どの子も中身が切れずに入る長さ。SwiftUI の `SduiLinearLayout` の `sharesEvenly` と同じ）。
 */
@Composable
internal fun SduiFitLinear(modifier: Modifier, axis: SduiAxis, spacing: Dp, content: @Composable () -> Unit) {
    val horizontal = axis == SduiAxis.HORIZONTAL
    Layout(content, modifier) { measurables, constraints ->
        val loose = constraints.copy(minWidth = 0, minHeight = 0)
        val placeables = measurables.map { it.measure(loose) }
        val shares = measurables.map { (it.parentData as? HuggingChild)?.weighted == true }
        val lengths = placeables.map { if (horizontal) it.width else it.height }
        val longest = lengths.filterIndexed { index, _ -> shares[index] }.maxOrNull() ?: 0
        val gaps = spacing.roundToPx() * (placeables.size - 1).coerceAtLeast(0)
        // Compose の大きさの上限を超える長さは、上限に収める（どのみち入らない）。
        val total = lengths.filterIndexed { index, _ -> !shares[index] }.sumOf { it.toLong() } + longest.toLong() * shares.count { it } + gaps
        val main = total.coerceAtMost(MAX_LENGTH).toInt()
        val cross = placeables.maxOfOrNull { if (horizontal) it.height else it.width } ?: 0
        layout(constraints.constrainWidth(if (horizontal) main else cross), constraints.constrainHeight(if (horizontal) cross else main)) {}
    }
}

/** 測る長さの上限（px）。Compose の `Constraints` で表せる範囲に収める。 */
private const val MAX_LENGTH = 1L shl 17
