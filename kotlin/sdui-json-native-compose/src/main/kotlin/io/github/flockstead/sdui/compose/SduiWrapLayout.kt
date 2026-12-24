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
 * [minColumnWidth]（dp）があれば同じ幅の列に並べ、子は列の幅を上限として測る（`grid` が自分でスクロールしないときもこれで並べる）。
 * [limitsColumnsToChildren] は、列の数を子の数までにする（少ない子が行を分け合う。`row`）。
 * 右から左の画面では `placeRelative` が左右を入れ替える。`spacer` は描く側が渡さない。
 */
@Composable
internal fun SduiWrapLayout(
    modifier: Modifier,
    spacing: Dp,
    lineSpacing: Dp,
    alignment: SduiAlignment,
    lineAlignment: SduiAlignment = SduiAlignment.START,
    minColumnWidth: Double? = null,
    limitsColumnsToChildren: Boolean = true,
    content: @Composable () -> Unit,
) {
    Layout(content, modifier) { measurables, constraints ->
        val bounded = constraints.hasBoundedWidth
        val available = if (bounded) constraints.maxWidth.toDp().value.toDouble() else null
        val columns =
            minColumnWidth?.let {
                SduiFlowLayout.columns(available, spacing.value.toDouble(), it, measurables.size.takeIf { limitsColumnsToChildren })
            }
        val placeables =
            measurables.mapIndexed { index, measurable ->
                val maxWidth =
                    if (columns == null) {
                        if (bounded) constraints.maxWidth else Constraints.Infinity
                    } else {
                        // 列の左右の端を画素に丸めてから引く（最後の列の右の端が、行の右の端にそろう）。
                        val start = (columns.width + spacing.value) * (index % columns.count)
                        Dp((start + columns.width).toFloat()).toPx().roundToInt() - Dp(start.toFloat()).toPx().roundToInt()
                    }
                measurable.measure(Constraints(maxWidth = maxOf(0, maxWidth)))
            }
        val placement =
            SduiFlowLayout.place(
                placeables.map { SduiFlowLayout.Size(it.width.toDp().value.toDouble(), it.height.toDp().value.toDouble()) },
                available,
                spacing.value.toDouble(),
                lineSpacing.value.toDouble(),
                alignment,
                lineAlignment,
                columns,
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
