package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import io.github.flockstead.jsonui.core.component.JsonUIAlignment
import io.github.flockstead.jsonui.core.component.JsonUIFlowLayout
import kotlin.math.ceil
import kotlin.math.roundToInt

/**
 * `row` の `wrap: true`（折り返しの並び。仕様 13 節）の並べ方。子を行の幅を上限として測り、置き方はコアの
 * [JsonUIFlowLayout.place] で決める（SwiftUI の `JsonUIWrapLayout` と同じ）。位置は dp で決め、置くときに px に丸める。
 * 右から左の画面では `placeRelative` が左右を入れ替える。`spacer` は描く側が渡さない。
 */
@Composable
internal fun JsonUIWrapLayout(
    modifier: Modifier,
    spacing: Dp,
    lineSpacing: Dp,
    alignment: JsonUIAlignment,
    content: @Composable () -> Unit,
) {
    Layout(content, modifier) { measurables, constraints ->
        val bounded = constraints.hasBoundedWidth
        val child = Constraints(maxWidth = if (bounded) constraints.maxWidth else Constraints.Infinity)
        val placeables = measurables.map { it.measure(child) }
        val placement =
            JsonUIFlowLayout.place(
                placeables.map { JsonUIFlowLayout.Size(it.width.toDp().value.toDouble(), it.height.toDp().value.toDouble()) },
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
