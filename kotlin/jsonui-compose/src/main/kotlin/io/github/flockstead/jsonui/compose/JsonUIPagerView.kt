package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIListEntry
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.style.JsonUIStyle
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filterNotNull

/**
 * `pager`（仕様 14.3 節）。1 項目を 1 ページとして、`template` を `item`・`index` を足したスコープで描き、空なら `empty`。
 * 枠いっぱいのページを横にめくる。今のページは `bind` の値（[JsonUIComponent.Pager.page]）で、値が変わればそのページへ動かし、
 * めくって止まったページが値と違えば [commit] で書く（`onChange` も [commit] の側で実行する）。
 * 点（ページの印）は行き先のページを濃くし、下の中央に重ねる（ページが 2 つ以上で `showsIndicator` のとき）。
 */
@Composable
internal fun JsonUIPagerView(
    node: JsonUINode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: JsonUIRenderContext,
    pager: JsonUIComponent.Pager,
    propsLocation: String,
    style: JsonUIStyle,
    slot: JsonUIChildSlot,
    modifier: Modifier,
    commit: (Int) -> Unit,
) {
    val entries = pager.entries
    if (entries.isEmpty()) {
        val empty = node.slots["empty"] ?: return
        EmptySlot(empty, "$location.empty", locals, itemKeys, context, modifier)
        return
    }
    // template が無いのはパースの問題（報告済み）なので何も描かない。
    val template = node.slots["template"] ?: return
    val drawEntry: @Composable (JsonUIListEntry) -> Unit = { entry ->
        JsonUINodeView(template, "$location.template", locals + entry.locals, itemKeys + entry.key, context)
    }
    val store = context.model.store
    val value = pager.bind?.let { store.value(it) } ?: JsonValue.Null
    val page = JsonUIComponent.Pager.page(value, entries.size, "$propsLocation.bind", context.report)
    // 保存しない（rememberPagerState は保存するが、Store は保存しないので、戻したページを Store と違う値として書いてしまう）。
    val latestCount by rememberUpdatedState(entries.size)
    val state = remember { PagerState(currentPage = page) { latestCount } }
    val latestCommit by rememberUpdatedState(commit)
    // 今の Store の値から決めたページ（描き直しを待たずに読む）。
    val latestValue by rememberUpdatedState { pager.bind?.let { store.value(it) } ?: JsonValue.Null }
    val bound = pager.bind != null
    // Store の値が変わったら、そのページへ動かす。
    LaunchedEffect(state, page) {
        if (state.currentPage != page) state.animateScrollToPage(page)
    }
    // めくって止まったページを書くか、コアの settle で決める（Store から動かしたときは同じなので書かない）。
    // 動いている間（setState が続いて途中で止められたときを含む）の値は見ず、止まったページが変わったときだけ見る。
    // 1 つ目の値は始めのページなので捨てる（settledPage は止まる直前に変わりうるので、動いているかと組で読む）。
    LaunchedEffect(state, bound) {
        val settledPages = snapshotFlow { if (state.isScrollInProgress) null else state.settledPage }
        settledPages.filterNotNull().distinctUntilChanged().drop(1).collect { settled ->
            val write = JsonUIComponent.Pager.settle(settled, latestValue(), latestCount, bound) ?: return@collect
            latestCommit(write)
            // onChange が同じ値を書き戻したとき・書けなかったときは、Store の値のページへ戻す（表示と Store をずらさない）。
            val now = JsonUIComponent.Pager.page(latestValue(), latestCount, "", null)
            if (now != write && bound) state.animateScrollToPage(now)
        }
    }
    BoxWithConstraints(modifier.then(slot.crossFill())) {
        val bounded = constraints.hasBoundedWidth
        if (bounded) {
            HorizontalPager(state, Modifier.fillMaxSize(), key = { entries.getOrNull(it)?.key ?: it }) { index ->
                Box(Modifier.fillMaxSize()) { entries.getOrNull(index)?.let { drawEntry(it) } }
            }
        } else {
            // 幅に上限が無い（横の scroll の中など。仕様では置かないもの）ときは、めくれないので今のページだけを描く（壊れても落ちない）。
            entries.getOrNull(page)?.let { drawEntry(it) }
        }
        if (pager.showsIndicator && entries.size >= 2) {
            // 濃くする点は行き先のページ（動いている間も。SwiftUI の選択と同じ）。めくれない描き方では Store の値のページ。
            val active = if (bounded) state.targetPage else page
            Row(
                Modifier.align(Alignment.BottomCenter).padding(bottom = INDICATOR_MARGIN.dp).clearAndSetSemantics {},
                horizontalArrangement = Arrangement.spacedBy(INDICATOR_GAP.dp),
            ) {
                for (i in entries.indices) {
                    val color = if (i == active) pager.indicatorActiveColor else pager.indicatorColor
                    Box(Modifier.size(INDICATOR_DOT.dp).background(color.compose, CircleShape))
                }
            }
        }
    }
}

/** 点の直径・間隔・下の余白（pt / dp。SwiftUI と同じ）。 */
private const val INDICATOR_DOT = 8
private const val INDICATOR_GAP = 8
private const val INDICATOR_MARGIN = 8
