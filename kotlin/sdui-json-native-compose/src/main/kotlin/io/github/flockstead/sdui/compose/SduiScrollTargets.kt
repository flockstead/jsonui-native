package io.github.flockstead.sdui.compose

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.gestures.ScrollableState
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollDispatcher
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.unit.LayoutDirection
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiScrollRequest
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiScrollSection
import io.github.flockstead.sdui.core.component.SduiScrollSpy
import io.github.flockstead.sdui.core.document.SduiNode
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * 画面の中で `scrollTo`（仕様 9 節）が動かせる並び。自分でスクロールする `scroll`・`list`・`grid` が、出ている間 `id` で入る。
 * 画面のモデル（[SduiScreenModel]）が持つ（回転の後も続く列が、作り直した画面の並びを動かすように）。Swift の `SduiScrollTargets` と同じ。
 *
 * - 同じ `id` の並びが 2 つ以上出ていれば、後に出たものを動かす。それが消えたら、まだ出ている中で後に出たものに戻る。
 * - 行き先は次の描画の後に引く（同じ列の前の `setState` で増えた項目・出てきた並びが見えるように）。
 * - 動かし始めたら `Handled`。並びが無い・行き先が無い・画面が見えていないなら `NotHandled`（ランナーが報告して続ける）。
 * - どのメソッドもメインスレッドから呼ぶ（[scroll] は [frames] の中で表を引く）。
 */
internal class SduiScrollTargets(
    /** 出ていない `id` の並びが、`firstFit` の下にあるか（`SduiHiddenScrollTargets`）。 */
    private val hidden: (String) -> Boolean = { false },
) {
    /** 行き先へ動かし始めたら `true`。行き先が無ければ `false`。 */
    fun interface Scroller {
        fun scroll(position: SduiScrollRequest.Position, animated: Boolean): Boolean
    }

    private class Entry(val token: Any, val scroller: Scroller)

    /** `id` ごとの、出た順の並び（最後のものを動かす）。 */
    private val entries = mutableMapOf<String, MutableList<Entry>>()

    /** 見えている画面の、描画の時計を持つ scope（`SduiView` が入れる）。描いていない・選んでいないタブの画面なら `null`。 */
    var frames: CoroutineScope? = null

    /** [id] の並びが出た。いちばん後に出たものにする。 */
    fun register(id: String, token: Any, scroller: Scroller) {
        val list = entries.getOrPut(id) { mutableListOf() }
        list.removeAll { it.token === token }
        list += Entry(token, scroller)
    }

    /** [id] の並びが消えた。ほかの並び（[token] が違う）は残す。 */
    fun unregister(id: String, token: Any) {
        val list = entries[id] ?: return
        list.removeAll { it.token === token }
        if (list.isEmpty()) entries.remove(id)
    }

    /**
     * 次の描画（書いた state の描き直しと配置）が済むまで待ってから、今出ている [request] の `target` の並びを動かす。
     * 待っている間に画面が消えたら（[frames] が終わったら）`NotHandled`。列そのものが取り消されたら、そのまま取り消す。
     */
    suspend fun scroll(request: SduiScrollRequest): SduiActionResult {
        val frames = frames ?: return SduiActionResult.NotHandled
        val moved = frames.async {
            // 1 つ目の描画で描き直し・配置が進み、2 つ目の描画の頭では、その配置が済んでいる。
            withFrameNanos { }
            withFrameNanos { }
            scrollNow(request)
        }
        return try {
            moved.await()
        } catch (e: CancellationException) {
            // 列が取り消されたなら、待っている分も止めて取り消す。画面が消えただけなら、動かす先が無い。
            moved.cancel()
            currentCoroutineContext().ensureActive()
            SduiActionResult.NotHandled
        }
    }

    /** 待たずに、今出ている並びを動かす。`firstFit` の下の並びが出ていないだけなら、何もせずに済んだことにする（報告しない）。 */
    fun scrollNow(request: SduiScrollRequest): SduiActionResult {
        val entry = entries[request.target]?.lastOrNull()
            ?: return if (hidden(request.target)) SduiActionResult.Handled() else SduiActionResult.NotHandled
        return if (entry.scroller.scroll(request.position, request.animated)) {
            SduiActionResult.Handled()
        } else {
            SduiActionResult.NotHandled
        }
    }
}

/** 描いている画面の `scrollTo` の並びの表。画面の外（プレビューなど）では `null`。 */
internal val LocalSduiScrollTargets = compositionLocalOf<SduiScrollTargets?> { null }

/** 出ている間、[id] の並びを画面の表に入れる。[id] が `null` なら何もしない。動かし方は描くたびに今のものにする。 */
@Composable
internal fun SduiScrollTarget(id: String?, scroller: SduiScrollTargets.Scroller) {
    val targets = LocalSduiScrollTargets.current
    if (id == null || targets == null) return
    val latest by rememberUpdatedState(scroller)
    val token = remember { Any() }
    DisposableEffect(targets, id) {
        targets.register(id, token) { position, animated -> latest.scroll(position, animated) }
        onDispose { targets.unregister(id, token) }
    }
}

/**
 * 自分でスクロールする `scroll`（`Column` / `Row`）の子の置き場所。`scrollTo` の `key` で、その子の位置まで動かす。
 * 中身（スクロールで動く層）と、子の外枠の座標を覚え、動かすときに中身の中での位置を測る。
 */
internal class SduiScrollChildren {
    /** 中身（スクロールの量だけずれて置かれる層）の座標。 */
    var content: LayoutCoordinates? = null
    val children: MutableMap<Int, LayoutCoordinates> = mutableMapOf()

    /**
     * [index] 番目の子の、中身の先頭の側（縦は上端、横は書く向きの始まりの側。右から左の言語では右端）からの位置（px）。
     * これがそのままスクロールの量になる。置かれていない（`visible` が偽など）なら `null`。
     */
    fun offset(index: Int, axis: SduiAxis, layoutDirection: LayoutDirection): Int? {
        val content = content?.takeIf { it.isAttached } ?: return null
        val child = children[index]?.takeIf { it.isAttached } ?: return null
        val p = content.localPositionOf(child, Offset.Zero)
        val start = when {
            axis == SduiAxis.VERTICAL -> p.y
            layoutDirection == LayoutDirection.Rtl -> content.size.width - (p.x + child.size.width)
            else -> p.x
        }
        return start.roundToInt()
    }

    /** [index] 番目の子の、並べる向きの大きさ（px）。置かれていなければ `null`。 */
    fun size(index: Int, axis: SduiAxis): Int? =
        children[index]?.takeIf { it.isAttached }?.size?.let { if (axis == SduiAxis.VERTICAL) it.height else it.width }

    /** 縦の `scroll` の、置かれている子の、中身の先頭から測った上端・下端（px。`section` を決める。仕様 13.8 節）。 */
    fun verticalFrames(): Map<Int, Pair<Float, Float>> {
        val content = content?.takeIf { it.isAttached } ?: return emptyMap()
        return children.mapNotNull { (index, child) ->
            child.takeIf { it.isAttached }?.let { index to content.localPositionOf(it, Offset.Zero).y.let { y -> y to y + it.size.height } }
        }.toMap()
    }
}

/** `scroll` の子が、自分の外枠の座標を [SduiScrollChildren] に書くための印。[child] のノードだけが書く（孫は書かない）。 */
internal class SduiScrollChildProbe(val child: SduiNode, val index: Int, val children: SduiScrollChildren)

internal val LocalSduiScrollChildProbe = compositionLocalOf<SduiScrollChildProbe?> { null }

/** [node] が [probe] の子なら、外枠の座標を書く。 */
internal fun Modifier.sduiScrollChildProbe(probe: SduiScrollChildProbe?, node: SduiNode): Modifier =
    if (probe != null && probe.child === node) {
        onPlaced { probe.children.children[probe.index] = it }
    } else {
        this
    }

/** `Column` / `Row` の `scroll` を動かす。[echo] があれば、動いた量を外の入れ子のスクロールにも渡す（[echoScroll]）。 */
internal suspend fun ScrollState.sduiScrollTo(
    position: SduiScrollRequest.Position,
    offset: Int?,
    animated: Boolean,
    echo: NestedScrollDispatcher? = null,
) {
    val target = when (position) {
        SduiScrollRequest.Position.Top -> 0
        SduiScrollRequest.Position.Bottom -> maxValue
        is SduiScrollRequest.Position.Key -> offset ?: return
    }.coerceIn(0, maxValue)
    var last = value
    val moved = {
        val now = value
        (now - last).toFloat().also { last = now }
    }
    echoScroll(echo, moved) {
        if (animated) animateScrollTo(target, SCROLL_TO_SPEC) else scrollTo(target)
    }
}

/** `animated` の `scrollTo` の動き。時間は両 OS で同じ（[SduiScrollRequest.ANIMATION_MILLIS]）、曲線は Material の標準。 */
private val SCROLL_TO_SPEC = tween<Float>(SduiScrollRequest.ANIMATION_MILLIS, easing = FastOutSlowInEasing)

/**
 * Lazy の並びの [index] 番目へ動かす。項目の先頭の側を、[offset]（px。前の側の余白の大きさを渡すと、余白を枠の外へ出して
 * 項目を枠の端に合わせる。SwiftUI と同じ。負なら項目の手前で止める）だけ先へ送る。末尾（[toEnd]）は、最後の項目へ動かした後、
 * 残りを端まで動かす。[pinned] は上端に貼り付いて描く項目のキー（本当の位置に描いていないので、距離を測るのに使わない）。
 * [center] なら [offset] を使わず、項目を枠の真ん中に合わせる（[centeredOffset]）。
 */
internal suspend fun LazyListState.sduiScrollTo(
    index: Int,
    offset: Int,
    toEnd: Boolean,
    animated: Boolean,
    echo: NestedScrollDispatcher? = null,
    pinned: Set<Any> = emptySet(),
    center: Boolean = false,
) {
    // 真ん中に合わせるなら、送る長さは項目の大きさで決まる。
    val by: (Int) -> Int = { size -> if (center) centeredOffset(size, layoutInfo.viewportStartOffset, layoutInfo.viewportEndOffset) else offset }
    // 貼り付いて描いている項目は、動いた量にも使わない（貼り付いている間は位置が変わらず、動きが 0 になる）。
    val moved = lazyMoved({ layoutInfo.viewportSize.height }) {
        firstVisibleItemIndex to layoutInfo.visibleItemsInfo.filter { it.key !in pinned }.map { it.key to it.offset }
    }
    echoScroll(echo, moved) {
        if (animated) {
            animateToItem(index, by) {
                layoutInfo.visibleItemsInfo.filter { it.key !in pinned }.map { DrawnItem(it.index, it.offset, it.size) } to layoutInfo.mainAxisItemSpacing
            }
        }
        snapTo(index, by, animated, pinned)
        if (toEnd) scrollBy(END_DISTANCE)
    }
}

internal suspend fun LazyGridState.sduiScrollTo(
    index: Int,
    offset: Int,
    toEnd: Boolean,
    animated: Boolean,
    echo: NestedScrollDispatcher? = null,
    center: Boolean = false,
) {
    val by: (Int) -> Int = { size -> if (center) centeredOffset(size, layoutInfo.viewportStartOffset, layoutInfo.viewportEndOffset) else offset }
    val moved = lazyMoved({ layoutInfo.viewportSize.height }) {
        firstVisibleItemIndex to layoutInfo.visibleItemsInfo.map { it.key to it.offset.y }
    }
    echoScroll(echo, moved) {
        // 格子は縦にだけ並べる（LazyVerticalGrid）ので、縦の位置で測る。同じ行の項目は同じ位置なので、位置の差から行の数を数えられる。
        if (animated) {
            animateToItem(index, by) { layoutInfo.visibleItemsInfo.map { DrawnItem(it.index, it.offset.y, it.size.height) } to layoutInfo.mainAxisItemSpacing }
        }
        snapTo(index, by, animated)
        if (toEnd) scrollBy(END_DISTANCE)
    }
}

/**
 * 大きさ [size] の項目を枠の真ん中に置くために、項目の先頭を並びの始まりから先へ送る長さ（px。枠より小さい項目なら負）。
 * [start]・[end] は枠の端の位置（前の側の余白の終わりが 0。`viewportStartOffset`・`viewportEndOffset`）。
 */
internal fun centeredOffset(size: Int, start: Int, end: Int): Int = -(start + (end - start - size) / 2)

/**
 * Lazy の並びを、[index] 番目の項目の先頭が [offset]（項目の大きさから決める）だけ先へ送られた所まで、[SCROLL_TO_SPEC] の時間と曲線で動かす（`scroll` と
 * 同じ。Compose の `animateScrollToItem` は時間を選べず、遠い項目へはとても速く飛ぶ）。
 *
 * 1 コマごとに、残りの距離に「曲線の残りのうちこのコマで進む割合」を掛けた分だけ動かす（曲線の終わりで割合が 1 になり、残りを
 * 動ききる）。残りの距離は毎コマ [drawn]（今描いている項目と項目の間隔）から測り直す。行き先を描いていれば正確に分かり、描いて
 * いなければ見積もる（[remainingTo]）。見積もりが外れても、行き先が描かれたコマから正しい残りに切り替わるので、行き過ぎてから
 * 跳ね戻らない（上に大きな写真のある画面で、その大きさで見積もって下の段まで行き過ぎていた）。それでも外れた分は、この後の
 * [snapTo] が合わせる。
 */
private suspend fun ScrollableState.animateToItem(index: Int, offset: (Int) -> Int, drawn: () -> Pair<List<DrawnItem>, Int>) {
    val millis = SduiScrollRequest.ANIMATION_MILLIS.toFloat()
    scroll {
        val start = withFrameNanos { it }
        var before = 0f
        while (true) {
            val now = withFrameNanos { it }
            val progress = FastOutSlowInEasing.transform(((now - start) / 1_000_000f / millis).coerceIn(0f, 1f))
            val (items, spacing) = drawn()
            // まだ描いていない行き先の大きさは、描いている中でいちばん小さい項目とみなす（描かれたら正しい大きさに切り替わる）。
            val size = items.firstOrNull { it.index == index }?.size ?: items.minOfOrNull { it.size } ?: return@scroll
            val remaining = remainingTo(index, offset(size), items, spacing) ?: return@scroll
            // 曲線の残り（1 − before）のうち、このコマで進む分の割合。
            val share = if (before >= 1f) 1f else ((progress - before) / (1f - before)).coerceIn(0f, 1f)
            before = progress
            val wanted = remaining * share
            val moved = scrollBy(wanted)
            // 並びの端に着いた（動かそうとした分を動けない）・曲線が終わったら止める。
            if (progress >= 1f || abs(moved - wanted) > 0.5f) return@scroll
        }
    }
}

/**
 * [index] 番目の項目の先頭が [offset] だけ先へ送られた所までの、今の残りの距離（px。前へ戻るなら負）。描いていれば正確な距離。
 * 描いていなければ、描いている項目のうち行き先の側の端の項目から、間の項目をそれぞれ描いている中でいちばん小さい項目（と間隔）
 * とみなして見積もる（大きな写真などで見積もると遠すぎ、行き過ぎるため。短めに見積もっても、行き先が描かれた所で正しい距離に
 * 切り替わる）。描いている項目が無ければ `null`。
 */
internal fun remainingTo(index: Int, offset: Int, drawn: List<DrawnItem>, spacing: Int): Float? {
    drawn.firstOrNull { it.index == index }?.let { return (it.offset + offset).toFloat() }
    val first = drawn.minByOrNull { it.index } ?: return null
    val last = drawn.maxByOrNull { it.index } ?: return null
    // 格子は同じ行の項目が同じ位置に並ぶので、位置の差を行の数ではなく項目の数で割った 1 項目あたりの距離のほうが小さければ使う。
    val smallest = drawn.minOf { it.size } + spacing
    val perItem = if (last.index == first.index) smallest.toFloat() else minOf(smallest.toFloat(), (last.offset - first.offset).toFloat() / (last.index - first.index))
    return if (index > last.index) {
        (last.offset + last.size + spacing) + (index - last.index - 1) * perItem + offset
    } else {
        first.offset - (first.index - index) * perItem + offset
    }
}

/** 描いている項目の添字と、並べる向きの位置・大きさ（px）。 */
internal data class DrawnItem(val index: Int, val offset: Int, val size: Int)

/**
 * 項目の位置を動きなしで合わせる（動かした後なら、見積もりの外れた分だけ動く。描いている項目へ動かしたときは、もう合っている）。
 * [offset] が負（項目の手前で止める）なら、項目へ合わせてから、その項目の今の位置から測って戻す（末尾で止まって項目が上端に
 * 来ないときも、末尾から離れない）。[offset] は項目の大きさから決める（真ん中に合わせるとき。描いて初めて分かる）。
 */
private suspend fun ScrollableState.snapTo(index: Int, offset: (Int) -> Int, animated: Boolean, pinned: Set<Any> = emptySet()) {
    // 動かした後で、もう行き先（項目の先頭が [offset] だけ先へ送られた所）にいるなら合わせない。貼り付いて描いている項目は、
    // 貼り付いた位置を本当の位置とみなさない（行き先が見出しなら、いつも scrollToItem で合わせる）。
    val drawn = placedSize(index)
    if (animated && drawn != null && placedOffset(index, pinned) == -offset(drawn)) return
    val first = offset(drawn ?: 0)
    when (this) {
        is LazyListState -> scrollToItem(index, first.coerceAtLeast(0))
        is LazyGridState -> scrollToItem(index, first.coerceAtLeast(0))
        else -> return
    }
    val rest = offset(placedSize(index) ?: drawn ?: 0)
    if (rest < 0 || rest != first) scrollBy(((placedOffset(index) ?: 0) + rest).toFloat())
}

/** [index] 番目の項目の、並べる向きの今の位置（px。描いていない・[pinned] の項目なら `null`）。 */
private fun ScrollableState.placedOffset(index: Int, pinned: Set<Any> = emptySet()): Int? = when (this) {
    is LazyListState -> layoutInfo.visibleItemsInfo.firstOrNull { it.index == index && it.key !in pinned }?.offset
    is LazyGridState -> layoutInfo.visibleItemsInfo.firstOrNull { it.index == index }?.offset?.y
    else -> null
}

/** [index] 番目の項目の、並べる向きの大きさ（px。描いていなければ `null`）。 */
private fun ScrollableState.placedSize(index: Int): Int? = when (this) {
    is LazyListState -> layoutInfo.visibleItemsInfo.firstOrNull { it.index == index }?.size
    is LazyGridState -> layoutInfo.visibleItemsInfo.firstOrNull { it.index == index }?.size?.height
    else -> null
}

/** 末尾へ動かすときの残りの距離（px）。並びの端で止まるので、届けば足りる大きさにする（無限大は使わない）。 */
private const val END_DISTANCE: Float = 1_000_000f

/** `scrollTo` の動きを外へ伝える口（[echoScroll]）。自分でスクロールする縦の並びが持ち、[sduiScrollEcho] で付ける。 */
@Composable
internal fun rememberSduiScrollEcho(): NestedScrollDispatcher = remember { NestedScrollDispatcher() }

/** [echo] を入れ子のスクロールの連鎖につなぐ（受け取る側にはならない）。[echo] が `null` なら何もしない。 */
internal fun Modifier.sduiScrollEcho(echo: NestedScrollDispatcher?): Modifier = if (echo == null) this else nestedScroll(NoConsume, echo)

private object NoConsume : NestedScrollConnection

/**
 * [move]（`scrollTo` の動き）で中身が動いた量を、描画ごとに外の入れ子のスクロールへ渡す。指で動かしたときと同じに、
 * 大きなタイトルのバーが縮み（`titleDisplay: large`）、`scrollEdge` のバーに背景が付く（仕様 1.4 節。SwiftUI は中身の位置で
 * 決めるので、`scrollTo` でも同じに動く）。Compose の `animateScrollTo` などは入れ子のスクロールを通らないので、ここで渡す。
 *
 * - [moved] は前に呼んでからの量（px。先へ進むと正）。先へ進んだ分は、先にバーへ（pre）、バーが受けなかった残りを外へ（post）渡す。
 * - 戻る分は post だけで渡す（縮んだ大きなタイトルは、先頭まで戻しても広げない。指で先頭を越えて引いたときだけ広がる。
 *   iOS の `scrollTo` と同じ）。
 * - [echo] が `null` なら、ただ動かす。
 */
internal suspend fun echoScroll(echo: NestedScrollDispatcher?, moved: () -> Float, move: suspend () -> Unit) {
    if (echo == null) {
        move()
        return
    }
    moved()
    coroutineScope {
        val job = launch { move() }
        while (job.isActive) {
            withFrameNanos { }
            echo.echo(moved())
        }
        echo.echo(moved())
    }
}

/** 中身が先へ [forward] px 動いたことを、外の入れ子のスクロールへ渡す。 */
internal fun NestedScrollDispatcher.echo(forward: Float) {
    if (forward == 0f) return
    // 入れ子のスクロールの向きは、指の向き（先へ進むと負）。
    // 指で動かしたときと同じに、外が pre で受けた分（大きなタイトルが縮んだ分）を除いた残りを、中身が動いた分として post で渡す。
    val delta = Offset(0f, -forward)
    val taken = if (forward > 0f) dispatchPreScroll(delta, NestedScrollSource.SideEffect) else Offset.Zero
    dispatchPostScroll(delta - taken, Offset.Zero, NestedScrollSource.SideEffect)
}

/**
 * Lazy の並びの、前に呼んでからの量（px。先へ進むと正）を返す関数。両方の時点で見えている項目の位置の差で測る。
 * 見えている項目が入れ替わるほど飛んだら、枠の高さ（[viewport]）だけ動いたとみなす（大きなタイトルは縮みきる）。
 */
private fun lazyMoved(viewport: () -> Int, read: () -> Pair<Int, List<Pair<Any, Int>>>): () -> Float {
    var last = read()
    return {
        val now = read()
        val before = last.second.toMap()
        val common = now.second.firstOrNull { it.first in before }
        val forward = when {
            common != null -> (before.getValue(common.first) - common.second).toFloat()
            now.first > last.first -> viewport().toFloat()
            now.first < last.first -> -viewport().toFloat()
            else -> 0f
        }
        last = now
        forward
    }
}

/**
 * 貼り付く子のある `scroll` で、[item] 番目の子へ動かすときに手前で止める長さ（px）: その子のかたまりの見出しの高さ。
 * 子が見出しそのもの・見出しの無いかたまりの子なら 0。高さは描いている見出しから測り、[sizes] に覚える（描いていなければ覚えた値。
 * 一度も描いていない見出しは、測れた見出しのうち最も高いもの。どれも測れていなければ 0。SwiftUI と同じ）。
 */
internal fun stickyInset(item: Int, sections: List<SduiScrollSection>, state: LazyListState, sizes: MutableMap<Int, Int>): Int {
    state.layoutInfo.visibleItemsInfo.forEach { info -> (info.key as? Int)?.let { if (sections.any { s -> s.header == it }) sizes[it] = info.size } }
    val header = sections.firstOrNull { item in it.rows }?.header ?: return 0
    return sizes[header] ?: sizes.values.maxOrNull() ?: 0
}

/**
 * 貼り付く子 [header] を `stickyInset`（[insetPx]。px）の所に貼り付けるために、描くときに下へずらす長さ（px）。決め方はコアの
 * [SduiScrollSection.stickyShifts]（`LazyColumn` の `stickyHeader` は上端に貼り付けるので、その位置から測る）。[headers] は貼り付く子の
 * 添字（並びの項目のキー）。並びの大きさは変えないので、描く位置だけが動く（読むのは描くときで、スクロールのたびに描き直す）。
 */
internal fun LazyListState.stickyShift(header: Int, headers: Set<Int>, insetPx: Float): Float {
    if (insetPx <= 0f) return 0f
    // 材料の組み立て（すぐ後の子・次の見出し）はコアが決める。ここでは置かれた項目の枠を渡すだけ（キーは子の添字）。
    val frames = layoutInfo.visibleItemsInfo.mapNotNull { info ->
        (info.key as? Int)?.let { it to SduiScrollSpy.Frame(info.offset.toDouble(), (info.offset + info.size).toDouble()) }
    }.toMap()
    return (SduiScrollSection.stickyShifts(headers, frames, insetPx.toDouble())[header] ?: 0.0).toFloat()
}
