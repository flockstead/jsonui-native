package io.github.flockstead.sdui.compose

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiScrollRequest
import io.github.flockstead.sdui.core.component.SduiAlignment
import io.github.flockstead.sdui.core.component.SduiAsyncPhase
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiFlowLayout
import io.github.flockstead.sdui.core.component.SduiListAnchor
import io.github.flockstead.sdui.core.component.SduiListEntry
import io.github.flockstead.sdui.core.component.SduiListSection
import io.github.flockstead.sdui.core.component.SduiSwipeSide
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.document.SduiMenuItem
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.document.SduiScrollAlign
import io.github.flockstead.sdui.core.document.SduiSwipeActions
import io.github.flockstead.sdui.core.style.SduiStyle
import kotlinx.coroutines.launch

/** `list` / `grid` の並べ方。 */
internal sealed interface SduiCollectionLayout {
    /** [anchor] は並べ始める端（コアが横なら `top` にする）。 */
    data class List(val axis: SduiAxis, val spacing: Double, val anchor: SduiListAnchor = SduiListAnchor.TOP) : SduiCollectionLayout

    /** [minColumnWidth] があれば、列の数を幅から決める（幅が決まらない所では [columns]）。 */
    data class Grid(val columns: Int, val spacing: Double, val minColumnWidth: Double? = null) : SduiCollectionLayout
}

/**
 * スロットの `visible` を、並びの外のスコープ（[locals] を足したもの）で評価して見えるか（無ければ見える）。報告はノードを描くときに出すので、
 * ここでは出さない。並びの文脈の `state`・`data`・`env` は並びのノードが描き始めたときの値のことがあるので、子の出入りと同じく
 * スロットが読む範囲を Store の今の値にしてから評価する（data が届く前の偽が残って末尾が出ないままにならないように。仕様 14.1 節）。
 */
private fun SduiRenderContext.slotShown(slotNode: SduiNode, locals: Map<String, JsonValue>): Boolean {
    val visible = slotNode.visible ?: return true
    val fresh = refreshing(model.document.readsNow && slotNode.readsNow, slotNode.stateReads, slotNode.dataReads, slotNode.envReads)
    val scope = if (locals.isEmpty()) fresh.scope else fresh.scope.adding(locals)
    return visible.evaluate(scope, null).isTruthy
}

/** 項目どうしの間隔（頭・末尾と項目の間も同じ。仕様 14.1 節）。 */
private val SduiCollectionLayout.spacing: Double
    get() = when (this) {
        is SduiCollectionLayout.List -> spacing
        is SduiCollectionLayout.Grid -> spacing
    }

/**
 * Lazy の並びで描けるか。Lazy の並びは、スクロールする向き（grid は列を割る幅も）に大きさの上限が無いと例外を投げる。
 * 描けないとき（`scroll` の中・横の `list` の項目の中など。仕様では置かないもの）は、スクロールさせずに全部を並べる（壊れても落ちない）。
 */
internal fun SduiCollectionLayout.canBeLazy(boundedWidth: Boolean, boundedHeight: Boolean): Boolean = when (this) {
    is SduiCollectionLayout.List -> if (axis == SduiAxis.HORIZONTAL) boundedWidth else boundedHeight
    is SduiCollectionLayout.Grid -> boundedWidth && boundedHeight
}

/**
 * `list`・`grid`（仕様 14.1 節）。項目ごとに `template` を `item`・`index` を足したスコープで描き、空なら `empty`。
 * 自分でスクロールし、見えている項目だけを描く（Lazy の並び。描けないときは [canBeLazy]）。
 * 項目の同一性はコアが決めたキー（重ならない）。縦は start 揃え、横は上揃え。
 * [refresh] があれば、縦に Lazy で描くときに引っ張って更新できる（項目が無く `empty` を描くときは引っ張れない。仕様 14.1 節）。
 * [endReached] があれば、末尾に近づいたとき（`onEndReached`）の列を、[startReached] があれば先頭に近づいたとき
 * （`onStartReached`）の列を実行する。
 * 縦の `list` を Lazy で描くとき、[sections] が空でなくスロット `sectionHeader` があれば、かたまりごとに `stickyHeader` と
 * `items` にする（見出しを上端に貼り付ける。仕様 14.1 節。`stickyHeader` は Compose の版によっては試験的な API なので印を付けておく）。
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun SduiCollectionView(
    node: SduiNode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
    entries: List<SduiListEntry>,
    layout: SduiCollectionLayout,
    style: SduiStyle,
    slot: SduiChildSlot,
    modifier: Modifier,
    refresh: SduiRefresh? = null,
    endReached: SduiEndReached? = null,
    startReached: SduiEndReached? = null,
    sections: List<SduiListSection> = emptyList(),
    scrollState: SduiScrollStateSink? = null,
    reorder: SduiReorder? = null,
) {
    // ノードの padding は、項目の並びの外側に、スクロールする範囲の内側として付ける（項目は枠の端までスクロールする。仕様 14.1 節）。
    // [modifier] には padding を入れずに来る。empty を描くときは、その周りに付ける。
    val padding = style.padding?.let { PaddingValues(start = it.start.dp, top = it.top.dp, end = it.end.dp, bottom = it.bottom.dp) }
        ?: PaddingValues(0.dp)
    // 頭・末尾（仕様 14.1 節）。項目と一緒にスクロールし、grid では全部の列にまたがる。項目の item・index は持たない。
    // 隠れている（visible が偽の）ものは置かない（Lazy の並びは大きさ 0 の要素の前後にも間隔を入れるので、要素ごと外す。SwiftUI と同じ）。
    val head = node.slots[HEADER]?.takeIf { context.slotShown(it, locals) }
    val foot = node.slots[FOOTER]?.takeIf { context.slotShown(it, locals) }
    val drawSlot: @Composable (SduiNode, String) -> Unit = { slotNode, name ->
        SduiNodeView(slotNode, "$location.$name", locals, itemKeys, context)
    }
    if (entries.isEmpty()) {
        val empty = node.slots["empty"]
        if (head == null && foot == null) {
            if (empty != null) EmptySlot(empty, "$location.empty", locals, itemKeys, context, modifier.padding(padding))
            return
        }
        // 頭・末尾があれば、empty の上と下に置く（絞り込みの行などが、項目が無くなっても消えないように。SwiftUI と同じ）。
        Column(modifier.padding(padding), verticalArrangement = Arrangement.spacedBy(layout.spacing.dp)) {
            head?.let { drawSlot(it, HEADER) }
            // 頭・末尾を先に測り、empty は残りまで（高さが fill でも末尾を押し出さない。SwiftUI の VStack と同じ）。
            empty?.let { EmptySlot(it, "$location.empty", locals, itemKeys, context, Modifier.weight(1f, fill = false)) }
            foot?.let { drawSlot(it, FOOTER) }
        }
        return
    }
    // template が無いのはパースの問題（報告済み）なので何も描かない。
    val template = node.slots["template"] ?: return
    val count = entries.size
    // 縦の list の行に swipeActions があれば、払うとボタンを出す（仕様 14.1 節）。開いている行は 1 つにする。
    val swipeActions = template.swipeActions.takeIf { layout is SduiCollectionLayout.List && layout.axis == SduiAxis.VERTICAL }
    val swipe = remember { SduiSwipeCoordinator() }
    val drawEntry: @Composable (SduiListEntry) -> Unit = { entry ->
        if (swipeActions != null) {
            SwipeableRow(template, swipeActions, swipe, entry, location, locals, itemKeys, context)
        } else {
            SduiNodeView(template, "$location.template", locals + entry.locals, itemKeys + entry.key, context)
        }
        // 項目が描かれた・消えたことを伝え、末尾に近づいたら onEndReached を実行する（仕様 14.1 節）。
        if (endReached != null) SduiEndReachedEffect(endReached, entry.index, count)
        if (startReached != null) SduiEndReachedEffect(startReached, entry.index, count)
    }
    // 区切って描くときの、かたまり（範囲外の添字は念のため除く。添字はコアが同じ項目から作る）と、項目の Lazy の並びの中の位置
    // （見出しも 1 つの並びの要素になるので、scrollTo は項目の番号をこの位置に直して動かす）。
    val header = node.slots["sectionHeader"]
    // 項目の数に比例するので、項目・かたまりが変わらない間は使い回す（コアは同じ項目なら同じ実体を返す）。
    val vertical = layout is SduiCollectionLayout.List && layout.axis == SduiAxis.VERTICAL
    val groups = remember(entries, sections, header != null, vertical) {
        if (header == null || !vertical) {
            emptyList()
        } else {
            sections.mapNotNull { section ->
                val rows = section.rows.filter { it in entries.indices }.map { entries[it] }
                if (rows.isEmpty()) null else SectionGroup(section.header?.let { entries.getOrNull(it) }, rows)
            }
        }
    }
    val lazyIndex = remember(groups, entries) { lazyIndices(groups, entries) }
    // 頭は Lazy の並びの先頭の要素になるので、項目の位置はその分ずれる（scrollTo・下端に付けたままにする位置）。
    val headOffset = if (head != null) 1 else 0
    val scope = rememberCoroutineScope()
    // 下から並べる縦の list（仕様 14.1 節）は、並びを末尾の項目から作る（最初のフレームから下端が見える）。
    val bottom = vertical && (layout as? SduiCollectionLayout.List)?.anchor == SduiListAnchor.BOTTOM
    val lastLazyIndex = (lazyIndex[entries.last().key] ?: entries.lastIndex) + headOffset
    val listState = rememberLazyListState(initialFirstVisibleItemIndex = initialBottomIndex(bottom, lastLazyIndex))
    val gridState = rememberLazyGridState()
    // 読むデータソースの 1 ページ目が別の `request` の結果に替わったら（並べ替え・絞り込みを変えた）、先頭に戻す
    // （仕様 14.1 節。前の位置のままだと、新しい並びの先頭が隠れる）。下から並べる並びは下端に付けたままなので戻さない。
    val reset = if (bottom || node.dataReads.isEmpty) 0 else context.model.dataResets.read(node.dataReads)
    val drawnReset = remember { reset }
    val bottomRunner = remember(listState) { SduiBottomAnchorRunner() }
    val echoDispatcher = rememberSduiScrollEcho()
    // key で動かすとき、前の側の余白を枠の外へ出して、項目を枠の端に合わせる（SwiftUI と同じ）。
    val horizontalList = layout is SduiCollectionLayout.List && layout.axis == SduiAxis.HORIZONTAL
    val layoutDirection = LocalLayoutDirection.current
    val before = with(LocalDensity.current) {
        (if (horizontalList) padding.calculateStartPadding(layoutDirection) else padding.calculateTopPadding()).roundToPx()
    }
    BoxWithConstraints(modifier.then(slot.crossFill())) {
        val lazy = layout.canBeLazy(constraints.hasBoundedWidth, constraints.hasBoundedHeight)
        // 自分でスクロールする（Lazy で描く）ときだけ戻す（同じ向きの scroll の中では外の scroll が動く。SwiftUI と同じ）。
        LaunchedEffect(reset) {
            if (reset == drawnReset || !lazy) return@LaunchedEffect
            if (layout is SduiCollectionLayout.Grid) gridState.scrollToItem(0) else listState.scrollToItem(0)
        }
        // scrollTo の動きを外（大きなタイトルのバー・scrollEdge）へ伝える。自分でスクロールする縦の並びだけ。
        val echo = echoDispatcher.takeIf { lazy && !horizontalList }
        // scrollState にスクロールの様子を書く（自分でスクロールする縦の list・grid だけ。仕様 13 節）。
        val lazyOffset = rememberSduiLazyOffset()
        // 上端に貼り付けて描く見出し（stickyHeader）のキー。位置・scrollTo の距離を測るのに使わない。
        val pinned: Set<Any> = remember(groups, header) {
            if (header == null) emptySet() else groups.mapNotNull { group -> group.header?.let { "h" + it.key } }.toSet()
        }
        SduiScrollStateEffect(scrollState.takeIf { lazy && !horizontalList }) {
            if (layout is SduiCollectionLayout.Grid) lazyOffset.of(gridState) else lazyOffset.of(listState, pinned)
        }
        // scrollTo の target になる（仕様 9 節）。自分でスクロールする（Lazy で描く）ときだけ。項目が無い間は入らない。
        SduiScrollTarget(node.id.takeIf { lazy }) { position, animated ->
            val index = when (position) {
                SduiScrollRequest.Position.Top -> 0
                SduiScrollRequest.Position.Bottom -> entries.lastIndex
                is SduiScrollRequest.Position.Key -> SduiScrollRequest.entryIndex(position.key, entries) ?: return@SduiScrollTarget false
            }
            val toEnd = position == SduiScrollRequest.Position.Bottom
            // 先頭へは並びの本当の先頭（最初の見出し）へ動かす。ほかは項目の位置を、見出しを含む並びの位置に直す。
            // 末尾へは末尾のスロットまで動かす（あれば）。
            val target = when (position) {
                SduiScrollRequest.Position.Top -> 0
                SduiScrollRequest.Position.Bottom -> lastLazyIndex + (if (foot != null) 1 else 0)
                else -> (lazyIndex[entries[index].key] ?: index) + headOffset
            }
            val offset = if (position is SduiScrollRequest.Position.Key) before else 0
            val center = (position as? SduiScrollRequest.Position.Key)?.align == SduiScrollAlign.CENTER
            scope.launch {
                if (layout is SduiCollectionLayout.Grid) {
                    gridState.sduiScrollTo(target, offset, toEnd, animated, echo, center)
                } else {
                    // 下から並べる並びは、動き終わった位置で下端にいるかを覚え直す（下端へなら追い直し、ほかへなら追うのをやめる）。
                    bottomRunner.programmatic { listState.sduiScrollTo(target, offset, toEnd, animated, echo, pinned, center) }
                }
            }
            true
        }
        // 下端に付けたままにする。自分でスクロールするとき（Lazy で描くとき）だけ。
        if (bottom && lazy) SduiBottomAnchorEffect(listState, bottomRunner, lastLazyIndex, entries.last().key, count, echo)
        // onStartReached の無い並びは、先頭にいる間に前へ項目が入っても先頭に留める（SwiftUI と同じ）。
        if (lazy && startReached == null) {
            val firstKey = entries.firstOrNull()?.key
            if (layout is SduiCollectionLayout.Grid) {
                SduiKeepAtStart(firstKey, { gridState.firstVisibleItemIndex == 0 && gridState.firstVisibleItemScrollOffset == 0 }, gridState::requestScrollToItem)
            } else if (!bottom) {
                SduiKeepAtStart(firstKey, { listState.firstVisibleItemIndex == 0 && listState.firstVisibleItemScrollOffset == 0 }, listState::requestScrollToItem)
            }
        }
        // Lazy の並びは枠いっぱいに置く（項目の外をなぞってもスクロールする。SwiftUI の ScrollView と同じ）。
        val full = Modifier.fillMaxSize()
        when (layout) {
            is SduiCollectionLayout.List -> {
                val gap = Arrangement.spacedBy(layout.spacing.dp)
                if (layout.axis == SduiAxis.HORIZONTAL) {
                    if (lazy) {
                        LazyRow(full, state = listState, contentPadding = padding, horizontalArrangement = gap, verticalAlignment = Alignment.Top) {
                            head?.let { item(key = HEADER_KEY, contentType = HEADER) { drawSlot(it, HEADER) } }
                            items(entries, key = { it.key }) { drawEntry(it) }
                            foot?.let { item(key = FOOTER_KEY, contentType = FOOTER) { drawSlot(it, FOOTER) } }
                        }
                    } else {
                        Row(Modifier.padding(padding), horizontalArrangement = gap, verticalAlignment = Alignment.Top) {
                            head?.let { drawSlot(it, HEADER) }
                            entries.forEach { key(it.key) { drawEntry(it) } }
                            foot?.let { drawSlot(it, FOOTER) }
                        }
                    }
                } else {
                    if (lazy) {
                        // 位置を保つのは onStartReached のある list だけ（仕様 14.1 節。SwiftUI と同じ。頭の並べ替えのボタンなどで
                        // 先頭が替わったときは、頭を見せたままにする）。
                        if (head != null && startReached != null) {
                            SduiKeepUnderHead(
                                listState,
                                entries.first().key,
                                isSlot = { it == HEADER_KEY || it == FOOTER_KEY || (groups.isNotEmpty() && (it as? String)?.startsWith("h") == true) },
                                indexOf = { key ->
                                    val text = key as? String
                                    val index = when {
                                        text == null -> null
                                        groups.isNotEmpty() -> lazyIndex[text.removePrefix("r")]
                                        else -> entries.indexOfFirst { it.key == text }.takeIf { it >= 0 }
                                    }
                                    index?.plus(headOffset)
                                },
                            )
                        }
                        val moving = rememberSduiReorderState(reorder, entries, listState, echo, bottomRunner.takeIf { bottom })
                        SduiRefreshBox(refresh, full) {
                            LazyColumn(full.sduiScrollEcho(echo).sduiReorder(moving, reorder, entries), state = listState, contentPadding = padding, verticalArrangement = gap, horizontalAlignment = Alignment.Start) {
                                head?.let { item(key = HEADER_KEY, contentType = HEADER) { drawSlot(it, HEADER) } }
                                if (header != null && groups.isNotEmpty()) {
                                    groups.forEach { group ->
                                        // 見出しと項目のキーは、頭の 1 文字で分ける（項目のキーはどんな文字列でもよいので、そのままだと重なりうる）。
                                        // Lazy の並びのキーは Android では保存できる型（文字列）にする。
                                        group.header?.let { entry ->
                                            stickyHeader(key = "h" + entry.key, contentType = SECTION_HEADER) {
                                                SduiNodeView(header, "$location.sectionHeader", locals + entry.locals, itemKeys + entry.key, context)
                                            }
                                        }
                                        items(group.rows, key = { "r" + it.key }, contentType = { SECTION_ROW }) { drawEntry(it) }
                                    }
                                } else if (moving != null && reorder != null) {
                                    // 指で並べ替えている間は、その間だけの並びで描く（仕様 14.1 節）。
                                    items(moving.order ?: entries, key = { it.key }) { entry ->
                                        SduiReorderRow(moving, reorder, entry, count, "$location.template") { drawEntry(entry) }
                                    }
                                } else {
                                    items(entries, key = { it.key }) { drawEntry(it) }
                                }
                                foot?.let { item(key = FOOTER_KEY, contentType = FOOTER) { drawSlot(it, FOOTER) } }
                            }
                        }
                    } else {
                        Column(Modifier.padding(padding), verticalArrangement = gap, horizontalAlignment = Alignment.Start) {
                            head?.let { drawSlot(it, HEADER) }
                            if (header != null && groups.isNotEmpty()) {
                                // Lazy で描けないとき（置き場所を決めていない所）も、見出しは貼り付けずに描く（SwiftUI と同じ）。
                                groups.forEach { group ->
                                    group.header?.let { entry ->
                                        key("h" + entry.key) {
                                            SduiNodeView(header, "$location.sectionHeader", locals + entry.locals, itemKeys + entry.key, context)
                                        }
                                    }
                                    group.rows.forEach { key("r" + it.key) { drawEntry(it) } }
                                }
                            } else {
                                entries.forEach { key(it.key) { drawEntry(it) } }
                            }
                            foot?.let { drawSlot(it, FOOTER) }
                        }
                    }
                }
            }
            is SduiCollectionLayout.Grid -> {
                // columns はコアが 1〜12 に収める。ここの max は、0 列の並びを作らないための念のため。
                val columns = maxOf(layout.columns, 1)
                val gap = Arrangement.spacedBy(layout.spacing.dp)
                if (lazy) {
                    // list と同じく、onStartReached のある grid だけ、頭が見えていても頭の次の項目の位置を保つ。
                    if (head != null && startReached != null) {
                        SduiKeepUnderHead(
                            gridState,
                            entries.first().key,
                            isSlot = { it == HEADER_KEY || it == FOOTER_KEY },
                            indexOf = { key -> entries.indexOfFirst { it.key == key }.takeIf { it >= 0 }?.plus(headOffset) },
                        )
                    }
                    SduiRefreshBox(refresh, full) {
                        LazyVerticalGrid(layout.cells(columns), full.sduiScrollEcho(echo), state = gridState, contentPadding = padding, verticalArrangement = gap, horizontalArrangement = gap) {
                            head?.let { item(key = HEADER_KEY, span = { GridItemSpan(maxLineSpan) }, contentType = HEADER) { drawSlot(it, HEADER) } }
                            items(entries, key = { it.key }) { Box(Modifier.fillMaxWidth()) { drawEntry(it) } }
                            foot?.let { item(key = FOOTER_KEY, span = { GridItemSpan(maxLineSpan) }, contentType = FOOTER) { drawSlot(it, FOOTER) } }
                        }
                    }
                } else {
                    // 幅に上限があれば列の幅をそろえる。無ければ（等分できないので）中身の幅のまま並べる。
                    val even = constraints.hasBoundedWidth
                    Column(Modifier.padding(padding), verticalArrangement = gap) {
                        head?.let { drawSlot(it, HEADER) }
                        if (even && layout.minColumnWidth != null) {
                            // 列の数を幅から決める。升は列の幅いっぱい（欠けた最後の行も同じ幅）。
                            SduiWrapLayout(
                                Modifier,
                                layout.spacing.dp,
                                layout.spacing.dp,
                                SduiAlignment.START,
                                minColumnWidth = layout.minColumnWidth,
                                limitsColumnsToChildren = false,
                            ) {
                                entries.forEach { entry -> key(entry.key) { Box(Modifier.fillMaxWidth()) { drawEntry(entry) } } }
                            }
                        } else {
                            entries.chunked(columns).forEach { row ->
                                Row(horizontalArrangement = gap, verticalAlignment = Alignment.Top) {
                                    row.forEach { entry ->
                                        key(entry.key) { Box(if (even) Modifier.weight(1f) else Modifier) { drawEntry(entry) } }
                                    }
                                    // 最後の行が欠けても、1 列の幅は同じにする。
                                    if (even) repeat(columns - row.size) { Box(Modifier.weight(1f)) }
                                }
                            }
                        }
                        foot?.let { drawSlot(it, FOOTER) }
                    }
                }
            }
        }
    }
}

/** 自分でスクロールする `grid` の列。`minColumnWidth` があれば、幅からコアが決めた数にする（仕様 14.1 節）。 */
private fun SduiCollectionLayout.Grid.cells(columns: Int): GridCells = minColumnWidth?.let { SduiMinWidthCells(it, spacing) } ?: GridCells.Fixed(columns)

/** [minColumnWidth]（dp）以上の同じ幅の列。列の数は、画素に丸める前の間隔 [gap]（dp）で決める（スクロールしない `grid`・`row` と同じ数にする）。余りの画素は前の列から 1 つずつ配る（`GridCells.Fixed` と同じ）。 */
internal data class SduiMinWidthCells(val minColumnWidth: Double, val gap: Double) : GridCells {
    override fun Density.calculateCrossAxisCellSizes(
        availableSize: Int,
        spacing: Int,
    ): List<Int> {
        val width = availableSize.toDp().value.toDouble()
        val count = SduiFlowLayout.columns(width, gap, minColumnWidth)?.count ?: 1
        val cells = maxOf(0, availableSize - spacing * (count - 1))
        return List(count) { cells / count + if (it < cells % count) 1 else 0 }
    }
}

/** 区切った項目のひとかたまり。[header] は見出しを描く項目（値の無いかたまりは `null`）。[rows] は空にしない。 */
private class SectionGroup(val header: SduiListEntry?, val rows: List<SduiListEntry>)

private const val SECTION_HEADER = "sectionHeader"
private const val HEADER = "header"
private const val FOOTER = "footer"

// 頭・末尾の Lazy の並びのキー。項目のキーは文字列なので、数にして重ならないようにする（数は Android で保存できる型）。
private const val HEADER_KEY = -1
private const val FOOTER_KEY = -2
private const val SECTION_ROW = "row"

/** 項目のキーから、Lazy の並び（見出しを含む）の中の位置を引く表。区切らないなら空（項目の番号のまま）。 */
private fun lazyIndices(groups: List<SectionGroup>, entries: List<SduiListEntry>): Map<String, Int> {
    if (groups.isEmpty()) return emptyMap()
    val result = HashMap<String, Int>(entries.size)
    var position = 0
    groups.forEach { group ->
        if (group.header != null) position += 1
        group.rows.forEach { entry ->
            result[entry.key] = position
            position += 1
        }
    }
    return result
}

/**
 * `async`（仕様 14.2 節）: `data.<source>` から描くスロットを決める。`loading` / `error` のスロットが無ければ
 * アプリの既定のプレースホルダ（無ければ `loading` はくるくる、`error` は何も描かない）。
 * `content` が無いのはパースの問題（報告済み）なので何も描かない。
 *
 * 状態ごとに別のノードとして描く（`content` に替わったら `onAppear` が実行され、`loading` 側の状態は引き継がない）。
 */
@Composable
internal fun SduiAsyncView(
    node: SduiNode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
    /** `source` を引く範囲（`async` の場所の範囲。自分の data は子孫だけに見えるので、外側。仕様 11.1 節）。 */
    sourceScope: SduiDataScope,
    style: SduiStyle,
    slot: SduiChildSlot,
    modifier: Modifier,
    /**
     * 枠の大きさを決めるスタイルが無いときに中身の外側に掛ける、`async` の飾り（測る外枠・読み上げ・scroll の目印と、背景・枠線などの
     * 見た目のスタイル。[SduiChildSlot.around]）。
     */
    decoration: Modifier,
) {
    // その名前のデータソースが変わったら、ここ（状態のスロットの選び直し）を描き直す。Store を直に読むので、呼んだ側の再コンポーズ
    // （引数が変わること）には頼らない（仕様 2.2 節）。
    if (!node.dataReads.isEmpty) context.model.dataRevisions.read(node.dataReads)
    // 名前はコアの target で引く（コードポイントの完全一致。Swift と同じ）。
    val target = node.fields["source"]?.stringValue?.let { sourceScope.target(it) }
    val phase = SduiAsyncPhase.of(target?.let { context.model.store.value(it.path) })
    val slotNode = node.slots[phase.rawValue]
    key(phase) {
        when {
            // 高さを合わせる判定は row のすぐ中の子だけ（仕様 14.4 節）。async の中の山には渡さない。
            // 枠の大きさを決めるスタイル（[ownsFrame]）が無ければ、async は自分の枠を持たず、中身は親の並びに直に置いたように
            // 大きさを決める（背景・枠線などの見た目は [decoration] に入っていて、中身の外枠に描く。仕様 14.2 節）。
            // あれば、そのスタイルの枠で包む（Swift の ZStack と同じ）。
            slotNode != null -> if (style.ownsFrame) {
                Box(modifier) { SduiNodeView(slotNode, "$location.${phase.rawValue}", locals, itemKeys, context) }
            } else {
                SduiNodeView(slotNode, "$location.${phase.rawValue}", locals, itemKeys, context, slot.copy(hugsCross = false, inRow = false, around = decoration))
            }
            phase == SduiAsyncPhase.CONTENT -> Unit
            else -> {
                val placeholder = context.asyncPlaceholder
                if (placeholder != null) {
                    val model = context.model
                    val source = node.fields["source"]?.stringValue
                    val retry = remember(model, source, sourceScope) {
                        { if (source != null) model.retry(source, sourceScope) }
                    }
                    Box(modifier) { placeholder(phase, retry) }
                } else if (phase == SduiAsyncPhase.LOADING) {
                    Box(modifier) { SduiSpinner() }
                }
            }
        }
    }
}

/**
 * 項目の無い `list`・`grid`・`pager` の `empty` を描く。スタイルによらず、囲むノードの [modifier]（`id` の枠・読み上げ・タップ・
 * `padding`）を付けた枠で包む（SwiftUI では囲むノードの修飾が `empty` の外に付くのと同じ）。
 * スタイルが既定でも修飾を捨てない。親の並びの印は渡さない。残りを分け合うか（自分か empty の主軸が fill）は囲むノードが決め、
 * その weight は [modifier] に入っている（仕様 14 節。swipeCards の #481 と同じ形）。
 * 小さい `empty` は左上に置く（SwiftUI の既定の並べ方と同じ）。
 */
@Composable
internal fun EmptySlot(
    child: SduiNode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
    modifier: Modifier,
) {
    Box(modifier) { SduiNodeView(child, location, locals, itemKeys, context) }
}

/** 既定の読み込み中の表示。Material に依存しないので自分で描く（弧が回る。色はアプリの強調の色 [LocalSduiAccentColor]、無ければ灰色）。 */
@Composable
internal fun SduiSpinner() {
    val color = sduiAccent() ?: SPINNER_COLOR
    val transition = rememberInfiniteTransition(label = "spinner")
    val angle by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(SPIN_MILLIS, easing = LinearEasing), RepeatMode.Restart),
        label = "angle",
    )
    Canvas(
        Modifier
            .size(SPINNER_SIZE.dp)
            .semantics { progressBarRangeInfo = ProgressBarRangeInfo.Indeterminate },
    ) {
        val width = SPINNER_STROKE.dp.toPx()
        // 線の太さの半分だけ内側に描き、枠からはみ出さないようにする。
        drawArc(
            color = color,
            startAngle = angle,
            sweepAngle = SPINNER_SWEEP,
            useCenter = false,
            topLeft = Offset(width / 2, width / 2),
            size = Size(size.width - width, size.height - width),
            style = Stroke(width = width, cap = StrokeCap.Round),
        )
    }
}

private const val SPIN_MILLIS = 900
private const val SPINNER_SIZE = 20
private const val SPINNER_STROKE = 2
private const val SPINNER_SWEEP = 270f
private val SPINNER_COLOR = Color.Gray

/**
 * 払える行（[SduiSwipeRow]）。見出しは行と同じく、読む `state`・`env`・画面の `data` を今の値にして評価する（変わると描き直す）。
 * ボタンの `onTap` のゲートのキー・報告の場所は行の `swipeActions.<側>.<i>.onTap`（Swift と同じ）。
 */
@Composable
private fun SwipeableRow(
    template: SduiNode,
    actions: SduiSwipeActions,
    coordinator: SduiSwipeCoordinator,
    entry: SduiListEntry,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
) {
    val rowLocation = "$location.template"
    val rowLocals = locals + entry.locals
    val keys = itemKeys + entry.key
    // 見出しは行と同じく、読む state・env・画面の data が変わったら描き直し、今の値で評価する（報告の場所は menu と同じ形）。
    val fresh = context.refreshing(context.model.document.readsNow && template.readsNow, template.stateReads, template.dataReads, template.envReads)
    val scope = fresh.scope.adding(rowLocals)
    fun titles(items: List<SduiMenuItem>, side: SduiSwipeSide): List<String> =
        items.mapIndexed { i, item -> item.title(scope, context.report, "$rowLocation.swipeActions.${side.rawValue}.$i") }
    SduiSwipeRow(
        actions = actions,
        rowKey = entry.key,
        rowLocation = rowLocation,
        titles = SwipeTitles(titles(actions.leading, SduiSwipeSide.LEADING), titles(actions.trailing, SduiSwipeSide.TRAILING)),
        coordinator = coordinator,
        select = { side, index ->
            val items = if (side == SduiSwipeSide.LEADING) actions.leading else actions.trailing
            val list = items.getOrNull(index)?.onTap
            if (list != null && !list.isEmpty) {
                val event = "swipeActions.${side.rawValue}.$index.onTap"
                context.model.trigger(list, "$rowLocation.$event", gateKey(rowLocation, keys, event), rowLocals, context.runner)
            }
        },
    ) {
        SduiNodeView(template, rowLocation, rowLocals, keys, context)
    }
}
