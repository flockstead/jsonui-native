package io.github.flockstead.sdui.compose

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.VisibilityThreshold
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.spring
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitLongPressOrCancellation
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.lazy.LazyItemScope
import androidx.compose.foundation.lazy.LazyListItemInfo
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.NestedScrollDispatcher
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.zIndex
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.component.SduiListEntry
import io.github.flockstead.sdui.core.component.SduiListReorder
import io.github.flockstead.sdui.core.document.SduiNode
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.collectLatest

/** 縦の `list` の行の並べ替え（仕様 14.1 節の `reorder`）。[SduiNodeView] が作り、[SduiCollectionView] が指の動きにつなぐ。 */
internal class SduiReorder(
    val rule: SduiListReorder,
    /** 描いている項目と `bind` が同じ並びか（違えば報告して偽。行をつかませない）。 */
    val ready: () -> Boolean,
    /** `from` 番を `to` 番へ動かした配列を書いて `onReorder` を実行する。書けたか。 */
    val commit: (from: Int, to: Int) -> Boolean,
)

/** `list` のノードの [SduiReorder]（`reorder` が無ければ `null`）。 */
internal fun reorderAction(
    rule: SduiListReorder?,
    entries: List<SduiListEntry>,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
): SduiReorder? {
    if (rule == null) return null
    val at = "$propsLocation.reorder"
    val current = { context.model.store.value(rule.bind) }
    val items by lazy(LazyThreadSafetyMode.NONE) { entries.map { it.item } }
    fun ready(): Boolean {
        if (!SduiListReorder.mismatched(current(), items)) return true
        context.report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, "$at.bind", "'bind' is not the same array as 'items'; the rows cannot be reordered"))
        return false
    }
    return SduiReorder(rule, ::ready) { from, to ->
        val value = SduiListReorder.moved(current(), items, from, to) ?: return@SduiReorder false
        val written = context.model.commitInput(
            value, rule.bind, null, location, gateKey(location, itemKeys, "onReorder"), at, locals, context.runner, context.report,
        )
        // onReorder では、動かした項目と新しい番号を item・index で読める。
        if (written) fireEvent(node, "onReorder", location, itemKeys, locals + SduiListEntry(to, items[from], "").locals, context)
        written
    }
}

/**
 * 動かしている行と、その間だけの並び。指の位置・行の枠は px（枠は Lazy の並びの座標で、見える範囲の上端が 0）。どこに置くか・流れる速さは
 * コアの [SduiListReorder] が決める。
 */
@Stable
internal class SduiReorderState(private val listState: LazyListState) {
    /** 動かしている間（と、書いた値が並びに届くまで）の並び。無ければ [SduiCollectionView] の項目のまま。 */
    var order: List<SduiListEntry>? by mutableStateOf(null)
        private set

    /** つかんでいる行のキー。 */
    var held: String? by mutableStateOf(null)
        private set

    /** 離した後、置いた所へ戻る動きの途中の行のキー。 */
    var settling: String? by mutableStateOf(null)
        private set

    /** 指の位置。 */
    var finger by mutableFloatStateOf(0f)

    /** [settling] の行を離した位置（上端）と、置いた所までの残り（1 → 0）。 */
    private var released = 0f
    private var rest by mutableFloatStateOf(0f)

    /** つかんだときの指の位置。 */
    private var picked = 0f

    /** 指から、つかんだ行の上端まで。 */
    private var grab = 0f

    /** つかんだ行の高さ。一度に大きく流れて行が見える範囲から外れても、置く番号を決められるように覚える。 */
    private var height = 0
    private var from = 0

    /** 離して書いた番号。 */
    private var placed = 0

    /** 離した・やめた回数。戻る動きを 1 回ずつ始める合図。 */
    var releases by mutableIntStateOf(0)
        private set

    /** 書いた並びでは行のキーが変わる（`key` が無くキーが番号）か。ほかの行を、キーを追って動かさない。 */
    var rekeyed by mutableStateOf(false)
        private set

    private fun rowAt(y: Float): LazyListItemInfo? = listState.layoutInfo.visibleItemsInfo.firstOrNull { y >= it.top && y < it.top + it.size && it.key is String }

    /** [y] に、つかめる行があるか。 */
    fun hasRow(y: Float, entries: List<SduiListEntry>): Boolean = rowAt(y)?.let { row -> entries.any { it.key == row.key } } == true
    private var base: List<SduiListEntry> = emptyList()

    /** [y] にある行をつかむ。行の上でなければ偽。 */
    fun pickUp(y: Float, entries: List<SduiListEntry>): Boolean {
        val item = rowAt(y) ?: return false
        val index = entries.indexOfFirst { it.key == item.key }
        if (index < 0) return false
        base = entries
        from = index
        order = entries
        finger = y
        picked = y
        grab = y - item.top
        height = item.size
        settling = null
        rekeyed = false
        held = entries[index].key
        return true
    }

    /** 見えている行の枠と指の位置から、置く番号を決めて並びを替える。 */
    fun arrange(density: Float) {
        val key = held ?: return
        val now = order ?: return
        val visible = listState.layoutInfo.visibleItemsInfo.filter { it.key is String }
        // 並びを替えた直後は、枠がまだ前の並びのもの。測り直されてから決める。
        val first = visible.firstOrNull() ?: return
        val start = now.indexOfFirst { it.key == first.key }
        if (start < 0 || visible.withIndex().any { (i, item) -> now.getOrNull(start + i)?.key != item.key }) return
        val index = now.indexOfFirst { it.key == key }
        visible.firstOrNull { it.key == key }?.let { height = it.size }
        val rows = visible.mapIndexed { i, item -> SduiListReorder.Row(start + i, (item.top / density).toDouble(), ((item.top + item.size) / density).toDouble()) }
        val top = finger - grab
        val target = SduiListReorder.target(index, (top / density).toDouble(), ((top + height) / density).toDouble(), rows)
        if (target == index || target !in now.indices) return
        // Lazy の並びは見えている先頭の項目の位置を保とうとするので、その項目が動くと並びごと流れる。今の位置に留める。
        listState.requestScrollToItem(listState.firstVisibleItemIndex, listState.firstVisibleItemScrollOffset)
        order = now.toMutableList().apply { add(target, removeAt(index)) }
    }

    /** 今の流れる速さ（dp 毎秒）。つかんでいない・その向きにもう流れないなら 0。 */
    fun speed(density: Float): Double {
        if (held == null) return 0.0
        val height = listState.layoutInfo.viewportSize.height / density
        val speed = SduiListReorder.edgeSpeed((finger / density).toDouble(), (picked / density).toDouble(), 0.0, height.toDouble())
        val flows = if (speed < 0) listState.canScrollBackward else listState.canScrollForward
        return if (flows) speed else 0.0
    }

    /** 離す。[commit] で書けたら、値が並びに届くまで今の並びのままにする。書かなければ元に戻す。 */
    fun drop(commit: (Int, Int) -> Boolean) {
        val key = held ?: return
        released = finger - grab
        rest = 1f
        val to = order?.indexOfFirst { it.key == key } ?: from
        held = null
        settling = key
        releases++
        placed = to
        if (to == from || to < 0 || !commit(from, to)) order = null
    }

    /** 動かすのをやめ、元の並びに戻す。 */
    fun cancel() {
        val key = held ?: return
        released = finger - grab
        rest = 1f
        held = null
        settling = key
        releases++
        order = null
    }

    /** 項目が替わったら、動かしている間だけの並びをやめる（つかんでいれば取り消す）。 */
    fun sync(entries: List<SduiListEntry>) {
        if (order == null || entries == base) return
        if (held == null) {
            // 書いた並びが届いた。キーが番号なら、置いた行の新しいキーに持ち替える。
            val now = entries.getOrNull(placed)?.takeIf { it.item == base[from].item }
            if (now != null && now.key != settling) {
                rekeyed = true
                settling = now.key
            }
        }
        cancel()
        order = null
    }

    /** 離した行を、置いた所へ動かす。 */
    suspend fun settle() {
        animate(1f, 0f) { value, _ -> rest = value }
        // 終わる間際に次の行をつかんでいたら、そちらの並びに触らない。
        if (held != null) return
        settling = null
        rekeyed = false
        // 書いた値で並びが替わらなかった（onReorder がすぐに元へ戻したなど）ら、項目のままに戻す。
        order = null
    }

    /** 行 [key] を、並びの中の位置から何 px ずらして描くか。 */
    fun shift(key: String): Float {
        val top = listState.layoutInfo.visibleItemsInfo.firstOrNull { it.key == key }?.top ?: return 0f
        return when (key) {
            held -> finger - grab - top
            settling -> (released - top) * rest
            else -> 0f
        }
    }

    /** 見える範囲の上端からの位置（`offset` は上の余白の内側から数える）。 */
    private val LazyListItemInfo.top: Int get() = offset - listState.layoutInfo.viewportStartOffset
}

/**
 * 並べ替えの状態と、つかんでいる間の動き（置く番号・端での流れ・離した後）。[reorder] が無ければ `null`。
 *
 * 端で流れた量は [echo] で外へ伝え（大きなタイトルが縮む。`scrollTo` と同じ）、下から並べる並びには [bottom] で、つかんでいる間は
 * 下端へ動かさず、離したら今の位置で下端にいるかを覚え直すように伝える。
 */
@Composable
internal fun rememberSduiReorderState(
    reorder: SduiReorder?,
    entries: List<SduiListEntry>,
    listState: LazyListState,
    echo: NestedScrollDispatcher?,
    bottom: SduiBottomAnchorRunner?,
): SduiReorderState? {
    if (reorder == null) return null
    val state = remember(listState) { SduiReorderState(listState) }
    val density = LocalDensity.current.density
    LaunchedEffect(state, entries) { state.sync(entries) }
    LaunchedEffect(state, state.held, density) {
        if (state.held == null) return@LaunchedEffect
        val follow: suspend () -> Unit = { snapshotFlow { state.finger to listState.layoutInfo }.collect { state.arrange(density) } }
        if (bottom != null) bottom.programmatic(follow) else follow()
    }
    LaunchedEffect(state, density) {
        snapshotFlow { state.speed(density) != 0.0 }.collectLatest { flowing ->
            var last = if (flowing) withFrameNanos { it } else 0L
            while (flowing) {
                val now = withFrameNanos { it }
                val elapsed = minOf((now - last) / NANOS, LONGEST_FRAME)
                try {
                    val moved = listState.scrollBy((state.speed(density) * density * elapsed).toFloat())
                    echo?.echo(moved)
                } catch (_: CancellationException) {
                    // ほかのスクロール（マウスのホイールなど）に割り込まれただけなら、次のフレームから続ける。
                    currentCoroutineContext().ensureActive()
                }
                last = now
            }
        }
    }
    LaunchedEffect(state, state.releases) { if (state.settling != null) state.settle() }
    return state
}

/**
 * 長押しで行をつかみ、指に付ける。並び（Lazy の並び）の側に 1 つだけ付けるので、つかんだ行が画面の外へ流れて作り直されても続く。
 * つかんだ後の指の動きは先に使い切る（行の `onTap`・並びのスクロールに渡さない）。
 */
@Composable
internal fun Modifier.sduiReorder(state: SduiReorderState?, reorder: SduiReorder?, entries: List<SduiListEntry>): Modifier {
    if (state == null || reorder == null) return this
    val current by rememberUpdatedState(reorder)
    val items by rememberUpdatedState(entries)
    val haptics = LocalHapticFeedback.current
    return pointerInput(state) {
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false)
            val press = awaitLongPressOrCancellation(down.id) ?: return@awaitEachGesture
            // 行の上でなければ、並びの違いも知らせない。
            if (!state.hasRow(press.position.y, items) || !current.ready() || !state.pickUp(press.position.y, items)) return@awaitEachGesture
            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
            try {
                while (true) {
                    val event = awaitPointerEvent(PointerEventPass.Initial)
                    val change = event.changes.firstOrNull { it.id == press.id }
                    event.changes.forEach { it.consume() }
                    if (change == null) break
                    if (!change.pressed) {
                        state.arrange(density)
                        state.drop(current.commit)
                        break
                    }
                    state.finger = change.position.y
                }
            } finally {
                // 指の動きが途中で打ち切られた（画面が閉じた・ほかが指を取った）。離した後なら何もしない。
                state.cancel()
            }
        }
    }
}

/**
 * 並べ替えられる行 1 つ。つかんでいる行は指に付けて手前に描き、ほかの行は入れ替わる先へ動かす。読み上げでは、行の操作の一覧から
 * 「上へ」「下へ」を選べる（払って出すボタンの操作と一緒に並べる）。
 */
@Composable
internal fun LazyItemScope.SduiReorderRow(
    state: SduiReorderState,
    reorder: SduiReorder,
    entry: SduiListEntry,
    count: Int,
    rowLocation: String,
    content: @Composable () -> Unit,
) {
    val lifted = state.held == entry.key || state.settling == entry.key
    val current by rememberUpdatedState(reorder)
    val semantics = remember(rowLocation, entry.index, count, reorder.rule) {
        fun move(label: String, to: Int) = CustomAccessibilityAction(label) { current.ready() && current.commit(entry.index, to) }
        SduiSwipeSemantics(
            rowLocation,
            listOfNotNull(
                if (entry.index > 0) move(reorder.rule.moveUpLabel, entry.index - 1) else null,
                if (entry.index < count - 1) move(reorder.rule.moveDownLabel, entry.index + 1) else null,
            ),
        )
    }
    val modifier = if (lifted) {
        Modifier.zIndex(1f).graphicsLayer {
            translationY = state.shift(entry.key)
            if (state.held == entry.key) {
                scaleX = LIFTED_SCALE
                scaleY = LIFTED_SCALE
            }
        }
    } else {
        // 出入りは、並べ替えの無い list と同じくすぐに描く。位置だけを動かす。
        val placement = if (state.rekeyed) null else spring(stiffness = Spring.StiffnessMediumLow, visibilityThreshold = IntOffset.VisibilityThreshold)
        Modifier.animateItem(fadeInSpec = null, placementSpec = placement, fadeOutSpec = null)
    }
    Box(modifier, propagateMinConstraints = true) {
        CompositionLocalProvider(LocalSduiSwipeSemantics provides semantics, content = content)
    }
}

/** つかんでいる行の大きさ（iOS と同じ）。 */
private const val LIFTED_SCALE = 1.02f

/** 端で流すときに数える 1 コマの長さの上限（秒。iOS と同じ）。描画が止まった後に一度に遠くへ飛ばさない。 */
private const val LONGEST_FRAME = 0.1
private const val NANOS = 1_000_000_000.0
