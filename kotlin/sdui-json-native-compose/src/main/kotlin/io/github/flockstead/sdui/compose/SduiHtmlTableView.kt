package io.github.flockstead.sdui.compose

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.rememberScrollableState
import androidx.compose.foundation.gestures.scrollable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.CollectionInfo
import androidx.compose.ui.semantics.CollectionItemInfo
import androidx.compose.ui.semantics.ScrollAxisRange
import androidx.compose.ui.semantics.collectionInfo
import androidx.compose.ui.semantics.collectionItemInfo
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.horizontalScrollAxisRange
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.scrollBy
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.traversalIndex
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.constrainWidth
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiAlignment
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiHtmlTableLayout
import io.github.flockstead.sdui.core.component.SduiMarkdownBlock
import io.github.flockstead.sdui.core.style.SduiTextAlign
import io.github.flockstead.sdui.core.style.SduiTextStyle
import kotlin.math.roundToInt

/**
 * `html` の中の表（仕様 13.7.1 節）。SwiftUI の `SduiHtmlTableView` と同じ並べ方。
 *
 * 列の幅・行の高さはコアの [SduiHtmlTableLayout] が決め、ここはマス（余白を含む）を測って渡すだけ。どの列も読める幅を取れない表は、
 * 表だけを横にスクロールさせる（部品 `table` と同じ [TableScroll]。収まる表は横の動きを取らないので、`swipeActions` の行やカードの中でも
 * 払える）。読み上げでは表（collectionInfo）として、マスを行の順に読む。マスの中のリンクは表の外と同じに選べる。
 */
@Composable
internal fun SduiHtmlTableView(
    source: SduiMarkdownBlock.Table,
    markdown: SduiComponent.Markdown,
    style: SduiTextStyle,
    defaultColor: Color,
    modifier: Modifier,
    onLink: ((JsonValue) -> Unit)?,
) {
    // 描き直すたびに HTML を読み直すので、中身が同じなら前のものを使う（変わらないマスを組み立て直さない）。
    val table = remember(source) { source }
    val layoutDirection = LocalLayoutDirection.current
    // 別の画面・一覧の外から戻っても、横に送った所のまま。
    val scroll = rememberSaveable(saver = TABLE_SCROLL_SAVER) { TableScroll() }
    val scrollable = rememberScrollableState { delta -> scroll.consume(delta) }
    Layout(
        content = {
            table.cells.forEachIndexed { index, cell ->
                val align = cell.align?.textAlign ?: style.textAlign ?: SduiTextAlign.START
                Box(
                    Modifier
                        .then(if (cell.header) Modifier.background(markdown.codeBackground.compose) else Modifier)
                        .tableLines(
                            bottom = cell.row + cell.rowSpan < table.rowCount,
                            end = cell.column + cell.columnSpan < table.columnCount,
                            DEFAULT_DIVIDER_COLOR,
                            layoutDirection,
                        )
                        .padding(horizontal = SduiHtmlTableLayout.HORIZONTAL_PADDING.dp, vertical = SduiHtmlTableLayout.VERTICAL_PADDING.dp),
                    contentAlignment = align.cellAlignment,
                ) {
                    SduiSpanText(
                        cell.spans,
                        markdown.linkColor,
                        style.copy(textAlign = align, minimumScaleFactor = null),
                        defaultColor,
                        // 文字のノードに付ける（TalkBack が読む所。リンクは子の要素のまま残す）。
                        Modifier.semantics {
                            collectionItemInfo = CollectionItemInfo(cell.row, cell.rowSpan, cell.column, cell.columnSpan)
                            if (cell.header) heading()
                            // 読む順は文字の位置でなくマスの順にする（またぐマスの文字は縦の中央にあり、1 行目の文字より下に来る）。
                            traversalIndex = index.toFloat()
                        },
                        Int.MAX_VALUE,
                        onLink,
                    )
                }
            }
        },
        modifier = modifier
            .clipToBounds()
            .scrollable(scrollable, Orientation.Horizontal, enabled = scroll.active, reverseDirection = layoutDirection == LayoutDirection.Ltr)
            .semantics {
                collectionInfo = CollectionInfo(table.rowCount, table.columnCount)
                isTraversalGroup = true
                if (scroll.active) {
                    horizontalScrollAxisRange = ScrollAxisRange(value = { scroll.offset }, maxValue = { scroll.max })
                    scrollBy { x, _ -> scroll.consume(x) != 0f }
                }
            },
    ) { measurables, constraints ->
        // コアには dp で渡す（SwiftUI の pt と同じ）。
        val scale = density.toDouble()
        val natural = measurables.map { it.maxIntrinsicWidth(Constraints.Infinity) / scale }
        val available = if (constraints.hasBoundedWidth) constraints.maxWidth / scale else null
        val columns = edges(SduiHtmlTableLayout.columnWidths(table, natural, available), scale)
        val widths = table.cells.map { (columns[it.column + it.columnSpan] - columns[it.column]).coerceIn(0, MAX_CONSTRAINT_PX) }
        val heights = measurables.mapIndexed { i, m -> m.maxIntrinsicHeight(widths[i]).coerceIn(0, MAX_CONSTRAINT_PX) / scale }
        val rows = edges(SduiHtmlTableLayout.rowHeights(table, heights), scale)
        val placeables = measurables.mapIndexed { i, m ->
            val cell = table.cells[i]
            m.measure(Constraints.fixed(widths[i], (rows[cell.row + cell.rowSpan] - rows[cell.row]).coerceIn(0, MAX_CONSTRAINT_PX)))
        }
        val width = constraints.constrainWidth(if (constraints.hasBoundedWidth) constraints.maxWidth else columns.last())
        layout(width, constraints.constrainHeight(rows.last())) {
            // 送れるかは置く時に書く（固有の大きさを問う測り方では書かず、位置を 0 に戻さない）。
            scroll.update(active = columns.last() > width, max = (columns.last() - width).toFloat(), frozen = 0)
            val offset = scroll.offset.roundToInt()
            placeables.forEachIndexed { i, placeable -> placeable.placeRelative(columns[table.cells[i].column] - offset, rows[table.cells[i].row]) }
        }
    }
}

/** 列・行の境目の画素（0 から）。大きさでなく境目を丸めて、和が 1 画素ずれないようにする。`layout` に渡せる大きさ（24 ビット）で止める。 */
private fun edges(sizes: List<Double>, density: Double): List<Int> =
    sizes.runningFold(0.0) { sum, size -> sum + size }.map { minOf(it * density + 1e-6, MAX_LAYOUT_PX.toDouble()).roundToInt() }

private val SduiTextAlign.cellAlignment: Alignment
    get() = when (this) {
        SduiTextAlign.START -> Alignment.CenterStart
        SduiTextAlign.CENTER -> Alignment.Center
        SduiTextAlign.END -> Alignment.CenterEnd
    }
