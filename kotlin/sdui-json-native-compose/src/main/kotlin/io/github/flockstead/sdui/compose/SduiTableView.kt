package io.github.flockstead.sdui.compose

import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.rememberScrollableState
import androidx.compose.foundation.gestures.scrollable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.CollectionInfo
import androidx.compose.ui.semantics.CollectionItemInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.ScrollAxisRange
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.collectionInfo
import androidx.compose.ui.semantics.collectionItemInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.horizontalScrollAxisRange
import androidx.compose.ui.semantics.scrollBy
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.component.SduiAlignment
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiTableCellAppearance
import io.github.flockstead.sdui.core.component.SduiTableGridLines
import io.github.flockstead.sdui.core.component.SduiTableLayout
import io.github.flockstead.sdui.core.component.SduiTableSort
import io.github.flockstead.sdui.core.component.lines
import io.github.flockstead.sdui.core.style.SduiColorScheme
import io.github.flockstead.sdui.core.style.SduiTextAlign
import io.github.flockstead.sdui.core.style.SduiTextDecoration
import kotlin.math.roundToInt

/**
 * `table`（行と列のある表。仕様 13 節）。SwiftUI の `SduiTableView` と同じ並べ方。
 *
 * - 列の幅はコアの [SduiTableLayout.columnWidths] が決める。ここはセル（余白を含む）を 1 行で描いた幅を測って渡すだけ。
 * - 行の高さは、その行のセルを列の幅で折り返したときの高さのうち最も高いもの。セルの文字は縦に中央、横は列の `align`。
 * - 幅は親いっぱい（上限の無い横の中では中身の幅）。中身が入らなければ列を縮めて文字を折り返し、下限でも入らなければ
 *   親には使える幅を伝えて、中身は書き終わり側へはみ出す。
 * - ノードの `maxLines`・`minimumScaleFactor` はセルに効かせない（行を切らずに全部出す。仕様 13 節）。
 * - 1 つのセルの幅・高さは [MAX_CONSTRAINT_PX] で抑える（それより大きい固定の制約は作れず落ちる。超えた分は切る）。
 * - セルの塗り・文字の色・太さ・線・アイコンはコアの `Table.lines()` が決めたものを描くだけ（見出しの行・縞・列・セルの塗りを重ねる）。
 *   アイコンは文字の前に、文字の大きさの [SduiTableCellAppearance.ICON_SCALE] 倍で置き、文字とは
 *   [SduiTableCellAppearance.ICON_SPACING] 空ける。アイコンの色はセルの文字の色。
 * - 区切りの線（太さ 1）は `gridLines` に従い、行の下（最後の行を除く）と、`all` なら列の終わりの側（最後の列を除く）に引く。
 * - `frozenColumns` があり、中身の幅の和が使える幅に収まらないときは、列を中身の幅にして表が自分で横にスクロールし
 *   （[TableScroll]）、書き始め側の列を止めて上に重ねる（止めた列には地を敷き、書き終わり側に線を引く）。収まるときは今までどおり。
 * - 読み上げでは表（collectionInfo）として読み、見出しのセルは見出しとして読む。セルの `alt` があれば文字の代わりに読む。
 * - [tapRow] があれば、データの行のセルを押すとその行で呼ぶ（見出しの行は押せない）。行のセルは 1 つの押した状態を分け合い、
 *   押すと行全体に波紋が出る（フォーカスの表示も行全体）。読み上げではセルごとのボタン。
 * - [tapHeader] があれば、`sortable` の列の見出しを押すとその列で呼ぶ（並べ替え）。並べ替えた列（[sort]）の見出しは文字の後ろに
 *   向きの印（小さい順は chevronUp、大きい順は chevronDown）を出し、読み上げでは選ばれたものとして読む。印の場所は並べ替えて
 *   いなくても空けておく（押しても列の幅が変わらない）。[table] は並べ替えたあとのものを渡す（`Table.sorted`）。
 *
 * @param textStyle ノードの文字の見た目（セルに使う）。
 * @param propsLocation `props` の場所（登録の無いアイコンの名前の報告に使う）。
 * @param tapRow データの行（`rows` の位置。見出しを数えない）を押したとき（`onRowTap`）。`null` なら行は押せない。
 * @param sort 今の並べ替え（`bind` の先を読んだもの。並べ替えていなければ `null`）。
 * @param tapHeader `sortable` の列の見出しを押したとき（列の番号）。`null` なら見出しは押せない（`bind` が無い表）。
 */
@Composable
internal fun SduiTableView(
    table: SduiComponent.Table,
    textStyle: TextStyle,
    modifier: Modifier,
    propsLocation: String = "props",
    report: SduiIssueReporter? = null,
    tapRow: ((Int) -> Unit)? = null,
    sort: SduiTableSort? = null,
    tapHeader: ((Int) -> Unit)? = null,
) {
    val columns = table.columns
    if (columns.isEmpty()) {
        Layout({}, modifier) { _, _ -> layout(0, 0) {} }
        return
    }
    val layoutDirection = LocalLayoutDirection.current
    val lineColor = table.dividerColor?.compose ?: DEFAULT_DIVIDER_COLOR
    val lines = remember(table) { table.lines() }
    // 書いた止める列（列の数 − 1 まで）。実際に止める数は測る時に幅から決める（[TableScroll.frozen]）。
    val frozen = table.frozenColumns.coerceIn(0, columns.size - 1)
    // 別の画面・一覧の外から戻っても、端末を回転しても、横に送った所のまま（SwiftUI の ScrollView と同じ）。
    val scroll = rememberSaveable(columns, saver = TABLE_SCROLL_SAVER) { TableScroll() }
    // 地の既定は画面の見た目（テーマの appearance で固定していればそれ）に合わせる。
    val dark = sduiColorScheme(currentSduiTheme()) == SduiColorScheme.DARK
    val frozenBase = table.frozenBackground?.compose ?: if (dark) Color.Black else Color.White
    val rtl = layoutDirection == LayoutDirection.Rtl
    val scrollableState = rememberScrollableState { delta -> scroll.consume(delta) }
    val active = scroll.active
    val scrolling = if (frozen > 0) {
        // 書き終わり側へ払うと中身が書き始め側へ動く（右から左の向きでは逆。horizontalScroll と同じ）。
        Modifier.clipToBounds()
            .scrollable(scrollableState, Orientation.Horizontal, enabled = active, reverseDirection = !rtl)
            .then(
                // 読み上げでも横に送れるようにする（horizontalScroll と同じ向きの値。iOS の ScrollView と同じく送れる）。
                if (active) {
                    Modifier.semantics {
                        horizontalScrollAxisRange = ScrollAxisRange(value = { scroll.offset }, maxValue = { scroll.max })
                        scrollBy { x, _ -> scroll.consume(x) != 0f }
                    }
                } else {
                    Modifier
                },
            )
    } else {
        Modifier
    }
    val padding = table.cellPadding
    // アイコンは文字と同じく端末の文字の大きさの設定に従う（sp を dp に直して比を掛ける）。
    // 行ごとの押した状態（行のセルで分け合い、押すと行全体に反応を描く）。
    val rowPress = if (tapRow != null) remember(lines.size) { List(lines.size) { MutableInteractionSource() } } else null
    val pressIndication = LocalIndication.current
    val iconSize = with(LocalDensity.current) { textStyle.fontSize.toDp().value.toDouble() } * SduiTableCellAppearance.ICON_SCALE
    Layout(
        content = {
            lines.forEachIndexed { r, line ->
                columns.forEachIndexed { c, column ->
                    val cell = line.getOrElse(c) { SduiTableCellAppearance("") }
                    val rowLine = table.gridLines != SduiTableGridLines.NONE && r < lines.size - 1
                    val columnLine = table.gridLines == SduiTableGridLines.ALL && c < columns.size - 1
                    val alt = cell.alt
                    val frozenCell = c < frozen
                    val dataRow = if (table.header) r - 1 else r
                    val sortable = tapHeader != null && dataRow < 0 && column.sortable
                    val sorted = sortable && sort?.column == c
                    Box(
                        Modifier
                            // 止めた列は、スクロールしているときだけ地を敷く（下を流れる列が透けないように）。
                            .then(if (frozenCell) Modifier.frozenBase(scroll, c, frozenBase) else Modifier)
                            .tableFills(cell)
                            .tableLines(rowLine, columnLine, lineColor, layoutDirection)
                            .then(if (frozenCell) Modifier.frozenEdge(scroll, c, lineColor, layoutDirection) else Modifier)
                            .then(
                                if (sortable && tapHeader != null) {
                                    // 並べ替える見出し（読み上げでは並べ替えた列を選ばれたものとして読む）。
                                    Modifier
                                        // iOS と同じく、並べ替えた列にだけ選ばれた印を付ける（ほかの見出しは「選ばれていない」と読まない）。
                                        .then(if (sorted) Modifier.semantics { selected = true } else Modifier)
                                        .clickable(role = Role.Button) { tapHeader(c) }
                                } else if (rowPress != null && tapRow != null && dataRow in table.rowSources.indices) {
                                    // 出どころの無い行（アプリが rowSources を渡さずに作った表など）は押せない。
                                    Modifier.clickable(interactionSource = rowPress[r], indication = pressIndication, role = Role.Button) {
                                        tapRow(dataRow)
                                    }
                                } else {
                                    Modifier
                                },
                            )
                            // 子の文字と 1 つにまとめて、見出し・行と列の位置を文字のノードに付ける（TalkBack が読む所）。
                            // alt があれば、子の文字を消して alt だけを読ませる。
                            .then(
                                if (alt == null) {
                                    Modifier.semantics(mergeDescendants = true) {
                                        collectionItemInfo = CollectionItemInfo(r, 1, c, 1)
                                        if (cell.header) heading()
                                    }
                                } else {
                                    Modifier.clearAndSetSemantics {
                                        collectionItemInfo = CollectionItemInfo(r, 1, c, 1)
                                        if (cell.header) heading()
                                        contentDescription = alt
                                    }
                                },
                            )
                            .padding(start = padding.start.dp, top = padding.top.dp, end = padding.end.dp, bottom = padding.bottom.dp),
                        contentAlignment = column.align.cellAlignment,
                    ) {
                        val style = textStyle.merge(
                            TextStyle(
                                color = cell.color?.compose ?: Color.Unspecified,
                                fontWeight = cell.fontWeight?.let { FontWeight(it) },
                                textDecoration = cell.textDecoration?.compose,
                                textAlign = column.align.textAlign.lineAlign(layoutDirection),
                            ),
                        )
                        if (sortable) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(SduiTableCellAppearance.ICON_SPACING.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                // 長い見出しは文字の方を折り返し、印の場所を残す。
                                Box(Modifier.weight(1f, fill = false)) { TableCellContent(cell, style, iconSize, propsLocation, report) }
                                // 印は飾り（向きは選ばれた見出しとして読む）。並べ替えていない列は同じ大きさの空きにする。
                                SduiIconView(
                                    SduiComponent.Icon(if (sorted && sort?.descending == true) "chevronDown" else "chevronUp", iconSize),
                                    style.color,
                                    Modifier.alpha(if (sorted) 1f else 0f).clearAndSetSemantics {},
                                    "$propsLocation.columns",
                                    null,
                                )
                            }
                        } else {
                            TableCellContent(cell, style, iconSize, propsLocation, report)
                        }
                    }
                }
            }
        },
        modifier = modifier.then(scrolling).semantics { collectionInfo = CollectionInfo(lines.size, columns.size) },
    ) { measurables, constraints ->
        val columnCount = columns.size
        val rowCount = measurables.size / columnCount
        // コアには dp で渡す（下限の 48 は dp。SwiftUI の pt と同じ）。
        val fixed = columns.map { it.width }
        val natural = DoubleArray(columnCount)
        // 途中で折り返さないセル（数・サイズなど）だけの幅。列をこれより狭くしない（コアの keepsOneLine・columnWidths）。
        val words = DoubleArray(columnCount)
        for (i in 0 until rowCount * columnCount) {
            val c = i % columnCount
            if (fixed[c] != null) continue
            val width = measurables[i].maxIntrinsicWidth(Constraints.Infinity) / density.toDouble()
            natural[c] = maxOf(natural[c], width)
            if (lines.getOrNull(i / columnCount)?.getOrNull(c)?.keepsOneLine == true) words[c] = maxOf(words[c], width)
        }
        val available = if (constraints.hasBoundedWidth) constraints.maxWidth / density.toDouble() else null
        // 止める表は、中身の幅（固定の列は固定の幅）の和が使える幅に収まらなければ、上限なしの幅で並べて横にスクロールする。
        // スクロールするか・何列止めるかはコアが決める（止めた列が幅の半分を超えるなら減らす。Swift と同じ）。
        val unboundedDp = SduiTableLayout.columnWidths(natural.toList(), fixed, null)
        val plan = if (frozen > 0) SduiTableLayout.frozenColumns(unboundedDp, available, frozen) else null
        val scrolls = plan != null
        val frozenCount = plan ?: 0
        val widthsDp = if (scrolls) unboundedDp else SduiTableLayout.columnWidths(natural.toList(), words.toList(), fixed, available)
        // 列の境目を画素に丸めてから幅にする（幅を 1 つずつ丸めると、和が 1 画素ずれる）。測った幅を切り捨てて折り返し直さないよう、
        // 境目は四捨五入する。境目が .5 のとき、割り算と掛け算の誤差で始まりと終わりの丸めが分かれて 1 画素細くならないよう、少し足す。
        var edge = 0.0
        val widths = widthsDp.map { w ->
            val start = (edge * density + 1e-6).roundToInt()
            edge += w
            ((edge * density + 1e-6).roundToInt() - start).coerceIn(0, MAX_CONSTRAINT_PX)
        }
        val heights = IntArray(rowCount) { r ->
            (0 until columnCount).maxOf { c -> measurables[r * columnCount + c].maxIntrinsicHeight(widths[c]) }
                .coerceIn(0, MAX_CONSTRAINT_PX)
        }
        val placeables = measurables.mapIndexed { i, m ->
            val r = i / columnCount
            val c = i % columnCount
            if (r < rowCount) m.measure(Constraints.fixed(widths[c], heights[r])) else m.measure(Constraints.fixed(0, 0))
        }
        // layout の大きさは 24 ビットまで（500 行 × 32766 は超えうる）。
        val contentWidth = minOf(widths.sumOf { it.toLong() }, MAX_LAYOUT_PX).toInt()
        val width = contentWidth.coerceIn(constraints.minWidth, maxOf(constraints.maxWidth, constraints.minWidth))
        val height = minOf(heights.sumOf { it.toLong() }, MAX_LAYOUT_PX).toInt()
            .coerceIn(constraints.minHeight, maxOf(constraints.maxHeight, constraints.minHeight))
        layout(width, height) {
            // 地・線・スクロールの可否と止める数は置く時に書く（固有の大きさを問う測り方では書かず、位置を 0 に戻さない）。
            // 書く値は画素の比べで決める（dp で超えても画素で収まれば払えないので、地も線も出さない）。
            scroll.update(active = scrolls && contentWidth > width, max = (contentWidth - width).toFloat(), frozen = frozenCount)
            val offset = if (scrolls) scroll.offset.roundToInt() else 0
            var y = 0
            for (r in 0 until rowCount) {
                var x = 0
                for (c in 0 until columnCount) {
                    // 書き終わり側の向きでは placeRelative が左右を入れ替える。止めた列は動かさず、流れる列の上に重ねる。
                    if (scrolls && c < frozenCount) {
                        placeables[r * columnCount + c].placeRelative(x, y, zIndex = 1f)
                    } else {
                        placeables[r * columnCount + c].placeRelative(x - offset, y)
                    }
                    x += widths[c]
                }
                y += heights[r]
            }
        }
    }
}

/** セルの文字（とその前のアイコン）。 */
@Composable
private fun TableCellContent(
    cell: SduiTableCellAppearance,
    style: TextStyle,
    iconSize: Double,
    propsLocation: String,
    report: SduiIssueReporter?,
) {
    val icon = cell.icon
    if (icon == null) {
        BasicText(cell.text, style = style)
    } else {
        // セルの読み上げは文字か alt にするので、アイコンは飾り（alt なし）。
        Row(
            horizontalArrangement = Arrangement.spacedBy(SduiTableCellAppearance.ICON_SPACING.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            SduiIconView(
                SduiComponent.Icon(icon, iconSize),
                style.color,
                Modifier,
                // 描く行は読めない行を飛ばし、オブジェクトの行は key で引くので、場所は rows までにする（仕様 13 節）。
                "$propsLocation.rows",
                report?.let { inner -> { issue: SduiIssue -> inner(issue.copy(location = issue.location.removeSuffix(".name"))) } },
            )
            if (cell.text.isNotEmpty()) BasicText(cell.text, Modifier.weight(1f, fill = false), style = style)
        }
    }
}

/**
 * 止める表の横のスクロール。[offset] は書き始め側へ動かした量（px、0〜[max]）。[active] は今スクロールしているか（中身が収まらない）、
 * [frozen] は今止めている列の数。どれも置く時に書き、置く時・描く時・読み上げが読む。
 */
internal class TableScroll(offset: Float = 0f) {
    private val offsetState = mutableFloatStateOf(offset)
    private val activeState = mutableStateOf(false)
    private val maxState = mutableFloatStateOf(0f)
    private val frozenState = mutableIntStateOf(0)

    val offset: Float get() = offsetState.floatValue
    val active: Boolean get() = activeState.value
    val max: Float get() = maxState.floatValue
    val frozen: Int get() = frozenState.intValue

    /** 置く時に呼ぶ。比べるための読み取りは記録しない（スクロールのたびに表を測り直さない）。 */
    fun update(active: Boolean, max: Float, frozen: Int) {
        Snapshot.withoutReadObservation {
            val limit = if (active) maxOf(max, 0f) else 0f
            if (activeState.value != active) activeState.value = active
            if (maxState.floatValue != limit) maxState.floatValue = limit
            if (frozenState.intValue != frozen) frozenState.intValue = frozen
            if (offsetState.floatValue > limit) offsetState.floatValue = limit
        }
    }

    /** 指の動き [delta]（書き終わり側へ正）を受け、使った量を返す。 */
    fun consume(delta: Float): Float {
        val old = offsetState.floatValue
        val new = (old + delta).coerceIn(0f, maxState.floatValue)
        offsetState.floatValue = new
        return new - old
    }
}

/** 横に送った量だけを残す（幅などは置く時に決まり、送りすぎは [TableScroll.update] が収める）。 */
internal val TABLE_SCROLL_SAVER: Saver<TableScroll, Float> = Saver(save = { it.offset }, restore = { TableScroll(it) })

/** 止めた列の地（スクロールしていて、[column] が今止めている列のときだけ）。 */
private fun Modifier.frozenBase(scroll: TableScroll, column: Int, color: Color): Modifier = drawBehind {
    if (scroll.active && column < scroll.frozen) drawRect(color)
}

/** 止めた列の書き終わり側の線（スクロールしていて、[column] が今止めている最後の列のときだけ。太さ 1）。 */
private fun Modifier.frozenEdge(scroll: TableScroll, column: Int, color: Color, layoutDirection: LayoutDirection): Modifier = drawBehind {
    if (!scroll.active || column != scroll.frozen - 1) return@drawBehind
    val stroke = 1.dp.toPx()
    val x = if (layoutDirection == LayoutDirection.Rtl) 0f else size.width - stroke
    drawRect(color, Offset(x, 0f), Size(stroke, size.height))
}

/** `layout` に渡せる大きさの上限（24 ビット）。 */
internal const val MAX_LAYOUT_PX: Long = 0xFFFFFF

/** セルの塗りを下から重ねる（行・列・セル）。 */
private fun Modifier.tableFills(cell: SduiTableCellAppearance): Modifier =
    cell.fills.fold(this) { m, fill -> m.background(fill.compose) }

private val SduiTextDecoration.compose: TextDecoration
    get() = when (this) {
        SduiTextDecoration.UNDERLINE -> TextDecoration.Underline
        SduiTextDecoration.STRIKETHROUGH -> TextDecoration.LineThrough
        SduiTextDecoration.NONE -> TextDecoration.None
    }

/** セルの下（[bottom]）と書き終わり側（[end]）に、太さ 1 の線を引く。 */
internal fun Modifier.tableLines(bottom: Boolean, end: Boolean, color: Color, layoutDirection: LayoutDirection): Modifier {
    if (!bottom && !end) return this
    return drawBehind {
        val stroke = 1.dp.toPx()
        if (bottom) drawRect(color, Offset(0f, size.height - stroke), Size(size.width, stroke))
        if (end) {
            val x = if (layoutDirection == LayoutDirection.Rtl) 0f else size.width - stroke
            drawRect(color, Offset(x, 0f), Size(stroke, size.height))
        }
    }
}

private val SduiAlignment.cellAlignment: Alignment
    get() = when (this) {
        SduiAlignment.START -> Alignment.CenterStart
        SduiAlignment.CENTER -> Alignment.Center
        SduiAlignment.END -> Alignment.CenterEnd
    }

internal val SduiAlignment.textAlign: SduiTextAlign
    get() = when (this) {
        SduiAlignment.START -> SduiTextAlign.START
        SduiAlignment.CENTER -> SduiTextAlign.CENTER
        SduiAlignment.END -> SduiTextAlign.END
    }
