package io.github.flockstead.sdui.compose

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.platform.LocalDensity
import io.github.flockstead.sdui.core.JsonPathException
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.SduiStoreException
import io.github.flockstead.sdui.core.component.SduiScrollPosition
import io.github.flockstead.sdui.core.component.SduiScrollSpy
import io.github.flockstead.sdui.core.component.SduiScrollStateBinding
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** 縦にスクロールする `scroll`・`list`・`grid` の `scrollState`（仕様 13 節）の書き先。 */
internal class SduiScrollStateSink(
    val binding: SduiScrollStateBinding,
    /** 様子（[SduiScrollPosition.value]）を Store に書く。今の値と同じなら書かない。 */
    val write: (JsonValue) -> Unit,
) {
    companion object {
        /**
         * [binding] の先に書く [write] を作る。今の値と同じなら書かず、書けなければ（途中のパスが配列・文字列など）
         * `<props>.scrollState` に `invalidProp` を報告する。
         */
        fun make(binding: SduiScrollStateBinding?, store: SduiStore, propsLocation: String, report: SduiIssueReporter?): SduiScrollStateSink? {
            binding ?: return null
            return SduiScrollStateSink(binding) { value ->
                if (store.value(binding.path).strictlyEquals(value)) return@SduiScrollStateSink
                val failure = try {
                    store.set(value, binding.path)
                    null
                } catch (e: SduiStoreException) {
                    e
                } catch (e: JsonPathException) {
                    e
                }
                if (failure != null) {
                    report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, "$propsLocation.scrollState", "cannot write the scroll state: ${failure.message}"))
                }
            }
        }
    }
}

/**
 * `scroll` の節（`section`。[SduiScrollSpy]）を決める材料。[frames]・[atEnd] は位置が変わるたびに読む。
 *
 * [ids] はすぐ中の子の `id`（並びどおり。`visible` が偽なら `null`）、[sticky] は貼り付く子の添字、[lazy] は遅延の並びか、
 * [frames] は今置かれている子の枠（スクロールの枠の上端から測った上端・下端。px。貼り付く子は描いた位置）、[atEnd] は末尾まで送ったか、
 * [inset] は `stickyInset`（dp。上端の線をこれだけ下げる）。
 */
internal class SduiScrollSpySource(
    val ids: List<String?>,
    val sticky: Set<Int>,
    val lazy: Boolean,
    val hold: SduiScrollHold,
    val frames: () -> Map<Int, Pair<Float, Float>>,
    val atEnd: () -> Boolean,
    val inset: Double = 0.0,
)

/**
 * `scrollTo` で節へ動かし始めたことを、[SduiScrollStateEffect] に伝える（着くまでの判定はコアの [SduiScrollSpy.resolve]。
 * 仕様 13.8 節）。上限の時間がたったら、着いたと分からなくても決め直すよう [tick] を進める。
 */
internal class SduiScrollHold {
    /** 1 回の `scrollTo` の行き先（同じ `id` へ続けて動かしても、別の回として区別する）。`null` の [key] は先頭・末尾へ動かした。 */
    class Request(val key: String?)

    /** 最後の行き先。スナップショットの状態なので、変わると決め直す。 */
    var request: Request? by mutableStateOf(null)
        private set

    /** 上限の時間の後に進める（決め直しの合図）。 */
    var tick: Int by mutableIntStateOf(0)
        private set
    private var timeout: Job? = null

    /** [key] の子へ動かし始めた（`null` は先頭・末尾へ）。 */
    fun start(key: String?, scope: CoroutineScope) {
        timeout?.cancel()
        request = Request(key)
        if (key == null) return
        timeout = scope.launch {
            delay((SduiScrollSpy.HOLD_LIMIT * 1_000).toLong() + 50)
            tick++
        }
    }
}

/** [SduiScrollHold] を覚える。 */
@Composable
internal fun rememberSduiScrollHold(): SduiScrollHold = remember { SduiScrollHold() }

/**
 * [offset]（中身の先頭が止まっているときの位置から上へ動いた量。px）が変わるたびに [SduiScrollPosition] で様子を決め、
 * 変わったときだけ [sink] に書く。[sink] が `null` なら何もしない。[spy] があれば（`scroll`）、上端に来ている節を `section` に書く。
 */
@Composable
internal fun SduiScrollStateEffect(sink: SduiScrollStateSink?, spy: SduiScrollSpySource? = null, offset: () -> Float) {
    if (sink == null || LocalSduiMeasureOnly.current) return
    val density = LocalDensity.current.density
    val current by rememberUpdatedState(sink)
    val measure by rememberUpdatedState(offset)
    val currentSpy by rememberUpdatedState(spy)
    LaunchedEffect(sink.binding, density) {
        var position = SduiScrollPosition.INITIAL
        var written: JsonValue? = null
        // 最後に受けた scrollTo と、その行き先（着くまでの判定はコアの SduiScrollSpy.resolve）。
        var seen: SduiScrollHold.Request? = null
        var held: SduiScrollSpy.Hold? = null
        snapshotFlow { measure() to currentSpy?.let { measureSection(it, density) } }.collect { (px, measured) ->
            val previous = position.offset
            position = position.next((px / density).toDouble(), current.binding.threshold)
            val value = if (measured == null) {
                position.value
            } else {
                val (found, atEnd, request, _) = measured
                val spy = currentSpy
                val now = System.nanoTime() / 1e9
                if (request !== seen) {
                    seen = request
                    held = request?.key?.let { key -> spy?.let { SduiScrollSpy.hold(key, it.ids, it.sticky, previous, now) } }
                }
                held = held?.let { SduiScrollSpy.resolve(it, found, position.offset ?: 0.0, atEnd, now) }
                position.value(held?.key ?: found)
            }
            if (written?.strictlyEquals(value) != true) {
                written = value
                current.write(value)
            }
        }
    }
}

/** 1 回測った節（[found]）・末尾まで送ったか・最後に受けた `scrollTo`。[tick] は上限の時間がたったら変わる（決め直しの合図）。 */
private data class MeasuredSection(val found: String?, val atEnd: Boolean, val request: SduiScrollHold.Request?, val tick: Int)

/** 上端に来ている節などを測る（[SduiScrollSpy]。枠は px から dp にする）。 */
private fun measureSection(spy: SduiScrollSpySource, density: Float): MeasuredSection {
    val frames = spy.frames().mapValues { (_, f) -> SduiScrollSpy.Frame((f.first / density).toDouble(), (f.second / density).toDouble()) }
    val atEnd = spy.atEnd()
    return MeasuredSection(SduiScrollSpy.section(spy.ids, spy.sticky, frames, spy.lazy, atEnd, spy.inset), atEnd, spy.hold.request, spy.hold.tick)
}

/** `verticalScroll` の位置（px）。Compose は先頭・末尾を越えて引っ張っても位置を変えない。 */
internal fun ScrollState.sduiOffset(): Float = value.toFloat()

/**
 * 遅延の並びの中身の位置（px）を求める。先頭の項目が見えている間は、その項目の位置そのもの。
 * それより先では、前に測ったときと今の両方に見えている項目がどれだけ動いたかを足していく（まだ見ていない項目の大きさに
 * 左右されない）。位置を戻した並び（回転・戻る操作）で途中から始めたときは、見えている項目の平均の高さから近い値を置く。
 */
internal class SduiLazyOffset(private val floor: Float = 1f) {
    private var previous: Map<Int, Int> = emptyMap()
    private var running = 0f

    /**
     * 縦の `LazyColumn` の位置。[pinned] は上端に貼り付けて描く項目（`stickyHeader`）のキー。貼り付いている間は本当の位置でなく
     * 貼り付いた位置のまま `visibleItemsInfo` に載るので、動きを測るのに使わない（使うと位置が止まる）。
     * [topIndex] は上端にいるときに最初に見える項目（前の項目が高さ 0。[SduiLazyTop]）。そこまでは位置をそのまま使う。
     */
    fun of(state: LazyListState, pinned: Set<Any> = emptySet(), topIndex: () -> Int = { 0 }): Float {
        val items = state.layoutInfo.visibleItemsInfo.filter { it.key !in pinned }
        return measure(
            state.firstVisibleItemIndex,
            state.firstVisibleItemScrollOffset,
            items.associate { it.index to it.offset },
            items.map { it.size },
            state.layoutInfo.mainAxisItemSpacing,
            perRow = 1,
            before = if (state.firstVisibleItemIndex <= topIndex()) 0 else state.firstVisibleItemIndex,
        )
    }

    /** 縦の `LazyVerticalGrid` の位置。 */
    fun of(state: LazyGridState): Float {
        val items = state.layoutInfo.visibleItemsInfo
        val rows = items.groupBy { it.row }.values.map { row -> row.maxOf { it.size.height } }
        val first = items.firstOrNull { it.index == state.firstVisibleItemIndex }
        val perRow = items.count { it.row == first?.row }.coerceAtLeast(1)
        return measure(
            state.firstVisibleItemIndex,
            state.firstVisibleItemScrollOffset,
            items.associate { it.index to it.offset.y },
            rows,
            state.layoutInfo.mainAxisItemSpacing,
            perRow,
            before = state.firstVisibleItemIndex,
        )
    }

    private fun measure(first: Int, firstOffset: Int, offsets: Map<Int, Int>, sizes: List<Int>, spacing: Int, perRow: Int, before: Int): Float {
        val common = offsets.keys.firstOrNull { it in previous }
        running = when {
            // 先頭の項目が見えていれば、位置はそのまま分かる。前の項目が全部高さ 0（visible が偽・空の column）のときも同じ
            // （平均の高さで見積もると、開いた直後から境目 scrollThreshold を越えたことになる）。
            first == 0 || before == 0 -> firstOffset.toFloat()
            // 前と今の両方に見えている項目の動きを足す。先頭より先なので、先頭（0.5 以下）とはみなさない。
            common != null -> maxOf(running + ((previous[common] ?: 0) - (offsets[common] ?: 0)), floor)
            // 途中から始めた・遠くへ飛んだ: 見えている項目の平均の高さで、前の項目の分を近い値にする。
            else -> {
                val average = if (sizes.isEmpty()) 0f else sizes.average().toFloat()
                maxOf((before / perRow) * (average + spacing) + firstOffset, floor)
            }
        }
        previous = offsets
        return running
    }
}

/**
 * [SduiLazyOffset] を覚える。先頭より先の位置の下限は 1dp（px で 1 にすると、密度 2 以上の画面では dp に直したときに 0.5 以下に
 * なり、先頭とみなされる）。
 */
@Composable
internal fun rememberSduiLazyOffset(): SduiLazyOffset {
    val density = LocalDensity.current.density
    return remember(density) { SduiLazyOffset(floor = density) }
}
