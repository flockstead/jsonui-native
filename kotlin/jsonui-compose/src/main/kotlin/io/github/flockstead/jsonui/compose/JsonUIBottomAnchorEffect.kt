package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.foundation.lazy.LazyListLayoutInfo
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.input.nestedscroll.NestedScrollDispatcher
import androidx.compose.ui.platform.LocalDensity
import io.github.flockstead.jsonui.core.component.JsonUIBottomAnchor
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/**
 * 下から並べる縦の `list`（`anchor: "bottom"`。仕様 14.1 節）を下端に付けたままにする。何をするかはコアの
 * [JsonUIBottomAnchor] が決め、ここはその材料（指で触った・離した、ユーザーのスクロール、項目・大きさの変化、
 * プログラムの動きの終わり）を渡して、返った動きどおりに [state] を動かすだけ。材料と動かしている処理は [runner] に持つ
 * （JSON の `scrollTo` も [JsonUIBottomAnchorRunner.programmatic] で包んで同じ箱に知らせる）。
 *
 * - 初めて並んだとき: 並びは末尾の項目から作る（[initialBottomIndex]）ので、最初のフレームから下端が見える。
 *   コアが返す [JsonUIBottomAnchor.Action.JUMP] で、末尾の余白まで合わせる。
 * - ユーザーのスクロールは、ここで動かしていない・JSON の `scrollTo` でもないスクロール（指で引く・慣性・マウスのホイール・
 *   キーボード・ユーザーのスクロールで割り込まれた）。その間の位置の変化を `scrolled` に渡し、止まったら止まった位置をもう 1 回渡す。
 * - JSON の `scrollTo` で動いている間は位置を渡さず、`layout` もしない。動き終わったら止まった位置を 1 回だけ `scrolled` に渡し
 *   （下端へなら追い直し、ほかへなら追うのをやめる）、その間に変わった形で `layout` を呼ぶ。
 * - 項目の数・末尾のキー・並びの数・見える高さ（キーボードで縮む）・末尾の項目の高さが変わったら [JsonUIBottomAnchor.layout]。
 *   末尾の項目が見えなくなっただけでは変わったとしない（最後に測った高さを末尾のキーごとに覚える）。ユーザーが動かしている
 *   フレームでは、`scrolled` を `layout` より先に渡す（下端から離れたのを先に覚える）。
 * - アニメーションで下端へ動かしている間に来た [JsonUIBottomAnchor.Action.FOLLOW] は、動かし終わりが下端（末尾の余白まで
 *   送る）なので重ねない。
 *
 * [lastIndex] は末尾の項目の Lazy の並びの中の位置（見出しを含む）、[lastKey] は末尾の項目のキー、[count] は項目の数。
 */
@Composable
internal fun JsonUIBottomAnchorEffect(
    state: LazyListState,
    runner: JsonUIBottomAnchorRunner,
    lastIndex: Int,
    lastKey: String?,
    count: Int,
    echo: NestedScrollDispatcher?,
) {
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current.density
    val target by rememberUpdatedState(lastIndex)
    val key by rememberUpdatedState(lastKey)
    val items by rememberUpdatedState(count)
    val dispatcher by rememberUpdatedState(echo)
    val anchor = runner.anchor

    fun perform(action: JsonUIBottomAnchor.Action) {
        val animated = when (action) {
            JsonUIBottomAnchor.Action.STAY -> return
            // アニメーションで下端へ向かっている間は、そのまま任せる（終わりに末尾の余白まで送る）。
            JsonUIBottomAnchor.Action.FOLLOW -> if (runner.animating?.isActive == true) return else false
            JsonUIBottomAnchor.Action.JUMP -> false
            JsonUIBottomAnchor.Action.FOLLOW_ANIMATED -> true
        }
        val previous = runner.job
        val job = scope.launch(start = CoroutineStart.LAZY) {
            state.jsonUIScrollTo(target, 0, toEnd = true, animated = animated, echo = dispatcher)
        }
        runner.job = job
        runner.animating = job.takeIf { animated }
        // ここで動かす分はユーザーのスクロールではない（慣性の途中で動かしたら、そこで終わったものとする）。
        runner.userMoving = false
        previous?.cancel()
        // ユーザーのスクロールに割り込まれて止まった（スクロールはまだ続いている）なら、そこからはユーザーのスクロール。
        job.invokeOnCompletion { cause ->
            if (cause is CancellationException && runner.job === job && runner.programmaticMoves == 0 && state.isScrollInProgress) {
                runner.userMoving = true
            }
        }
        job.start()
    }

    fun frame(): BottomAnchorFrame {
        val info = state.layoutInfo
        val measured = BottomAnchorShape.of(info, key, items, target)
        // 末尾の項目が見えなくなっても、最後に測った高さのまま（見えなくなっただけでは形が変わったとしない）。
        val remembered = runner.lastHeight?.takeIf { it.first == key }?.second
        val shape = if (measured.lastSize == null) measured.copy(lastSize = remembered) else measured
        return BottomAnchorFrame(shape, distanceToEnd(info) / density, info.viewportSize.height / density)
    }

    fun apply(frame: BottomAnchorFrame, feed: Boolean) {
        // 位置は「下端までの距離」だけが要るので、上端からの量は 0 とし、中身の長さを見える長さ + 距離で渡す。
        val content = (frame.viewport + frame.distance).toDouble()
        val viewport = frame.viewport.toDouble()
        frame.shape.lastSize?.let { runner.lastHeight = frame.shape.lastKey to it }
        if (feed) anchor.scrolled(0.0, content, viewport)
        if (frame.shape != runner.previous) {
            runner.previous = frame.shape
            perform(anchor.layout(frame.shape.lastKey, frame.shape.count, 0.0, content, viewport))
        }
    }

    // JSON の scrollTo が動き終わった: 止まった位置を 1 回だけ渡し、その間に変わった形で layout を呼ぶ。
    DisposableEffect(runner, density) {
        runner.settle = { apply(frame(), feed = true) }
        onDispose { runner.settle = null }
    }

    // 指で触り始めた・離した。触っている間はコアが動かさない。
    LaunchedEffect(state, runner) {
        state.interactionSource.interactions.collect { interaction ->
            when (interaction) {
                is DragInteraction.Start -> {
                    anchor.dragging(true)
                    runner.userMoving = true
                }
                is DragInteraction.Stop, is DragInteraction.Cancel -> anchor.dragging(false)
            }
        }
    }
    // ここで動かしていない・scrollTo でもないスクロールは、ユーザーのスクロール（慣性・ホイール・キーボードを含む）。
    // 止まったら、止まった位置を 1 回渡してから終わりにする。
    LaunchedEffect(state, runner, density) {
        snapshotFlow { state.isScrollInProgress }.collect { moving ->
            if (moving) {
                if (runner.job?.isActive != true && runner.programmaticMoves == 0) runner.userMoving = true
            } else if (runner.userMoving) {
                apply(frame(), feed = true)
                runner.userMoving = false
            }
        }
    }
    // 並び・大きさの変化はコアの layout へ、ユーザーのスクロールで変わった位置は scrolled へ（scrollTo の間は何もしない）。
    LaunchedEffect(state, runner, density) {
        snapshotFlow { frame() }.collect { frame ->
            if (runner.programmaticMoves == 0) apply(frame, feed = runner.userMoving)
        }
    }
}

/**
 * 下から並べる縦の `list` を下端に付けたままにする材料と、動かしている処理（[JsonUIBottomAnchorEffect]）。描き直しに関わらないので
 * 状態にしない。並びの状態ごとに 1 つ作り、JSON の `scrollTo` も [programmatic] で包む。
 */
internal class JsonUIBottomAnchorRunner {
    val anchor = JsonUIBottomAnchor()
    var job: Job? = null
    var animating: Job? = null
    var userMoving = false

    /** 動いている JSON の `scrollTo` の数。 */
    var programmaticMoves = 0
        private set

    /** 最後に layout を呼んだ形。 */
    internal var previous: BottomAnchorShape? = null

    /** 末尾の項目のキーと、最後に測った高さ（px）。 */
    internal var lastHeight: Pair<String?, Int>? = null

    /** scrollTo が動き終わったときに呼ぶ（[JsonUIBottomAnchorEffect] が付ける）。 */
    var settle: (() -> Unit)? = null

    /** JSON の `scrollTo` で動かす。動いている間は位置を渡さず、動き終わったら（取り消されても）止まった位置で覚え直す。 */
    suspend fun programmatic(move: suspend () -> Unit) {
        programmaticMoves += 1
        // ここで動かしていた分は、scrollTo に引き継ぐ（scrollTo の方が新しい指示）。
        job?.cancel()
        userMoving = false
        try {
            move()
        } finally {
            programmaticMoves -= 1
            if (programmaticMoves == 0) settle?.invoke()
        }
    }
}

/** 下から並べる並びを、末尾の項目から作るときの最初の位置（並びは後ろを埋めるように前へ戻すので、下端が見える）。 */
internal fun initialBottomIndex(bottom: Boolean, lastIndex: Int): Int = if (bottom) maxOf(lastIndex, 0) else 0

/** コアの layout を呼ぶきっかけになる、並び・大きさの形。 */
internal data class BottomAnchorShape(
    val lastKey: String?,
    val count: Int,
    val total: Int,
    val viewport: Int,
    val lastSize: Int?,
) {
    companion object {
        /** [lastIndex] は末尾の項目の Lazy の並びの位置（後ろに `footer` の要素があっても、項目の高さを測る。仕様 14.1 節）。 */
        fun of(info: LazyListLayoutInfo, lastKey: String?, count: Int, lastIndex: Int): BottomAnchorShape {
            val last = info.visibleItemsInfo.firstOrNull { it.index == lastIndex }
            return BottomAnchorShape(lastKey, count, info.totalItemsCount, info.viewportSize.height, last?.size)
        }
    }
}

private data class BottomAnchorFrame(val shape: BottomAnchorShape, val distance: Float, val viewport: Float)

/**
 * 見えている端から、スクロールできる範囲の末尾（後ろの余白を含む）までの距離（px）。末尾の項目が見えていれば正確に測り、
 * 見えていなければ、見えている項目の平均の高さで残りを見積もる（下端の判定には、見積もりでも 24 より十分大きければよい）。
 */
private fun distanceToEnd(info: LazyListLayoutInfo): Float {
    val visible = info.visibleItemsInfo
    val last = visible.lastOrNull() ?: return 0f
    val end = last.offset + last.size + info.afterContentPadding - info.viewportEndOffset
    if (last.index == info.totalItemsCount - 1) return maxOf(end, 0).toFloat()
    // 先頭の要素は、固定した見出し（stickyHeader）かもしれないので、2 つ以上見えていれば平均から外す。
    val measured = if (visible.size > 1) visible.drop(1) else visible
    val average = measured.sumOf { it.size }.toFloat() / measured.size
    return maxOf(end, 0) + average * (info.totalItemsCount - 1 - last.index) + info.mainAxisItemSpacing
}
