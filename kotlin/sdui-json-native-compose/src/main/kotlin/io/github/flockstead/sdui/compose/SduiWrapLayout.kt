package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import io.github.flockstead.sdui.core.component.SduiAlignment
import io.github.flockstead.sdui.core.component.SduiFlowLayout
import kotlin.math.ceil
import kotlin.math.roundToInt

/**
 * `row` の `wrap: true`（折り返しの並び。仕様 13 節）の並べ方。子を行の幅を上限として測り、置き方はコアの
 * [SduiFlowLayout.place] で決める（SwiftUI の `SduiWrapLayout` と同じ）。位置は dp で決め、置くときに px に丸める。
 * 右から左の画面では `placeRelative` が左右を入れ替える。`spacer` は描く側が渡さない。
 */
@Composable
internal fun SduiWrapLayout(
    modifier: Modifier,
    spacing: Dp,
    lineSpacing: Dp,
    alignment: SduiAlignment,
    content: @Composable () -> Unit,
) {
    Layout(content, modifier) { measurables, constraints ->
        val bounded = constraints.hasBoundedWidth
        val child = Constraints(maxWidth = if (bounded) constraints.maxWidth else Constraints.Infinity)
        val placeables = measurables.map { it.measure(child) }
        val placement =
            SduiFlowLayout.place(
                placeables.map { SduiFlowLayout.Size(it.width.toDp().value.toDouble(), it.height.toDp().value.toDouble()) },
                if (bounded) constraints.maxWidth.toDp().value.toDouble() else null,
                spacing.value.toDouble(),
                lineSpacing.value.toDouble(),
                alignment,
            )
        val width = if (bounded) constraints.maxWidth else ceil(Dp(placement.size.width.toFloat()).toPx()).toInt()
        val height = ceil(Dp(placement.size.height.toFloat()).toPx()).toInt()
        layout(width.coerceIn(constraints.minWidth, constraints.maxWidth), height.coerceIn(constraints.minHeight, constraints.maxHeight)) {
            placeables.forEachIndexed { index, placeable ->
                val point = placement.positions.getOrNull(index) ?: return@forEachIndexed
                placeable.placeRelative(Dp(point.x.toFloat()).toPx().roundToInt(), Dp(point.y.toFloat()).toPx().roundToInt())
            }
        }
    }
}
