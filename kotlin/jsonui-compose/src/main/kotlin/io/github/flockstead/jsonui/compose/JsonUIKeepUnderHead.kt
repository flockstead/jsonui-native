package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.snapshots.Snapshot

/**
 * `list` の頭（`header`）が最初に見えている間に、前へ項目が入ったら、見ていた項目の位置を保つ（仕様 14.1 節。#761）。
 *
 * Lazy の並びは、最初に見えている要素をキーで覚えて位置を保つ。頭は並びの先頭の要素なので、頭が見えていると頭の位置を保ち、
 * 前へ足した項目が頭の下に入って、見ていた項目が下へずれる。SwiftUI は頭を項目の並びの外に置き、項目の位置を保つ
 * （`JsonUIKeepPosition`）ので、ここでも頭の次に見えていた項目を、同じ位置へ置き直す（頭と足した項目は上の枠の外へ出る）。
 *
 * 描くたびに呼ぶ。項目の先頭のキー（[firstKey]）が変わった時だけ、前の並べ方（[state] の `layoutInfo`）から見ていた項目を探し、
 * 次の測りで置き直すよう頼む（`requestScrollToItem` は描く途中で呼べる）。[isSlot] は頭・末尾の要素のキーか、
 * [indexOf] は項目の要素のキーから、新しい並びの中の位置（頭を含む）を引く（無ければ `null`）。
 * 置き直すとき、スクロールの慣性は止まる（`requestScrollToItem` が止める。頭まで払い上げた所で読み足したとき）。
 */
@Composable
internal fun JsonUIKeepUnderHead(state: LazyListState, firstKey: String?, isSlot: (Any) -> Boolean, indexOf: (Any) -> Int?) {
    KeepUnderHead(
        firstKey,
        firstIndex = { state.firstVisibleItemIndex },
        // 要素の offset は並びの上端（contentPadding の内側）からの距離。
        seen = { state.layoutInfo.visibleItemsInfo.firstOrNull { !isSlot(it.key) }?.let { it.key to it.offset } },
        indexOf = indexOf,
        place = state::requestScrollToItem,
    )
}

/**
 * `grid` の頭（`header`。全部の列にまたがる）が見えている間に、前へ項目が入ったら、頭の次に見えていた項目の位置を保つ（#807）。
 * 頭の次に見えていた項目は、頭の下の行の最初の項目。その行の上端を同じ位置に置き直す。足した数が列の数の倍数でないと、
 * 列の割り付けがずれて、その項目は別の列に移り、同じ行に足した項目が並ぶ（SwiftUI の `LazyVGrid` も同じ割り付けで、項目の上端を保つ）。
 */
@Composable
internal fun JsonUIKeepUnderHead(state: LazyGridState, firstKey: String?, isSlot: (Any) -> Boolean, indexOf: (Any) -> Int?) {
    KeepUnderHead(
        firstKey,
        firstIndex = { state.firstVisibleItemIndex },
        // 升の offset は並びの上端（contentPadding の内側）からの位置。行の上端は縦の位置。
        seen = { state.layoutInfo.visibleItemsInfo.firstOrNull { !isSlot(it.key) }?.let { it.key to it.offset.y } },
        indexOf = indexOf,
        place = state::requestScrollToItem,
    )
}

/** [JsonUIKeepUnderHead] の中身（list と grid で同じ）。[seen] は見えている最初の項目のキーと、並びの上端からの距離。 */
@Composable
private fun KeepUnderHead(
    firstKey: String?,
    firstIndex: () -> Int,
    seen: () -> Pair<Any, Int>?,
    indexOf: (Any) -> Int?,
    place: (index: Int, offset: Int) -> Unit,
) {
    val last = remember { FirstKey(firstKey) }
    if (last.key == firstKey) return
    last.key = firstKey
    // 並びの位置は描く範囲で読まない（読むと、スクロールのたびにこの並びを描き直す）。
    Snapshot.withoutReadObservation {
        if (firstIndex() != 0) return@withoutReadObservation
        val (key, offset) = seen() ?: return@withoutReadObservation
        val index = indexOf(key) ?: return@withoutReadObservation
        // 置き直す位置は、上端より下なら負の量になる。
        place(index, -offset)
    }
}

/**
 * `onStartReached` の無い Lazy の並び（`list` の横・縦、`grid`）が先頭にいる間に、項目の先頭のキー（[firstKey]）が替わったら
 * （前に足した・並べ替えた）、先頭に留める（仕様 14.1 節。#1555）。Compose の Lazy の並びは見えていた先頭の項目をキーで追うので、
 * そのままだと前に入った項目が枠の外へ置かれる。SwiftUI はスクロールの位置（先頭）を保つ。先頭にいなければ何もしない。
 *
 * 描くたびに呼ぶ。[atStart] は描き直す前の並べ方で先頭（添字 0・ずれ 0）にいるか（描く途中で読むので、まだ測り直していない）。
 */
@Composable
internal fun JsonUIKeepAtStart(firstKey: String?, atStart: () -> Boolean, place: (index: Int, offset: Int) -> Unit) {
    val last = remember { FirstKey(firstKey) }
    if (last.key == firstKey) return
    last.key = firstKey
    // 並びの位置は描く範囲で読まない（読むと、スクロールのたびにこの並びを描き直す）。
    Snapshot.withoutReadObservation { if (atStart()) place(0, 0) }
}

/** 前に描いたときの項目の先頭のキー（変化を知らせない箱）。 */
private class FirstKey(var key: String?)
