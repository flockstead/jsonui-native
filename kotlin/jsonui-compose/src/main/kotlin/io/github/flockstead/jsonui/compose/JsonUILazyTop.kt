package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import kotlinx.coroutines.launch

/**
 * 遅延の並び（`scroll` の `LazyColumn`）の上端を覚えて保つ。
 *
 * `LazyColumn` は、先頭の高さ 0 の項目（`visible` が偽の子・空の `column`）を「上へ通り過ぎた」とみなし、最初に見える項目を
 * その次にする。そのまま前の子が出てくると、項目のキーで位置を保つので、出てきた子は画面の上の外に置かれる（子を全部描く
 * `Column` では見えていた）。そこで、上端にいる間に前の子の出る・消えるが変わったら、先頭へ戻して並べ直す。
 * また、上端にいるときの最初の項目（[topIndex]）を、`scrollState` の位置を測るときの「先頭」にする（[JsonUILazyOffset]）。
 *
 * 項目の添字は子の添字と同じ（見出しの子も 1 つの項目になる）。
 */
internal class JsonUILazyTop(private val state: LazyListState, private val count: () -> Int, private val shown: (Int) -> Boolean) {
    /** 出ているのに高さ 0 で、上端で通り過ぎたとみなされた子（上端にいると分かったときに測る）。 */
    private var zero: Set<Int> = emptySet()

    /** 上端にいるときに最初に見える項目の添字（前の、出ていない子と高さ 0 の子を飛ばす）。 */
    val topIndex: Int
        get() {
            val size = count()
            var index = 0
            while (index < size && (index in zero || !shown(index))) index += 1
            return index
        }

    /** 上端にいるか（最初に見える項目が [topIndex] より後でなく、ずれていない）。 */
    val atTop: Boolean get() = state.firstVisibleItemIndex <= topIndex && state.firstVisibleItemScrollOffset == 0

    /** 上端にいると分かっているときに呼ぶ。最初に見える項目より前の、出ている子を高さ 0 の子として覚える。 */
    fun record() {
        if (state.firstVisibleItemScrollOffset != 0) return
        zero = (0 until state.firstVisibleItemIndex).filter(shown).toSet()
    }

    /**
     * 上端にいれば、先頭から [topIndex] までの子が出ているか（いなければ `null`）。出る・消えるが変わったかを見る。
     * 位置（最初に見える項目）に依らない形にする（先頭へ戻すと最初に見える項目がすぐ変わるので、それで比べると戻し続ける）。
     */
    fun leading(): List<Boolean>? {
        // 前の子が出ると [topIndex] が先に小さくなる（位置はまだ動いていない）ので、前に見た上端とも比べる。
        val index = topIndex
        val at = state.firstVisibleItemScrollOffset == 0 && state.firstVisibleItemIndex <= maxOf(index, previousTop)
        previousTop = index
        return if (at) (0..index).map(shown) else null
    }

    /** 前に [leading] で見た [topIndex]。 */
    private var previousTop = 0
}

/**
 * [JsonUILazyTop] を覚え、上端にいる間に前の子の出る・消えるが変わったら先頭へ戻す。[enabled] が偽なら何もしない
 * （`LazyColumn` で描いていない）。開いた直後（位置を戻していない並び）は、最初の並べ方で上端を測る。
 */
@Composable
internal fun rememberJsonUILazyTop(state: LazyListState, count: Int, shown: (Int) -> Boolean, enabled: Boolean): JsonUILazyTop {
    val currentCount by rememberUpdatedState(count)
    val currentShown by rememberUpdatedState(shown)
    // 位置を戻した並び（回転・戻る操作）は、最初の位置が上端とは限らないので測らない。
    val fresh = remember(state) { state.firstVisibleItemIndex == 0 && state.firstVisibleItemScrollOffset == 0 }
    val top = remember(state) { JsonUILazyTop(state, { currentCount }, { currentShown(it) }) }
    LaunchedEffect(top, enabled) {
        if (!enabled) return@LaunchedEffect
        var pending = fresh
        launch {
            snapshotFlow { state.layoutInfo }.collect { info ->
                // 最初の並べ方の前（項目がまだ無い）は測らない。
                if (pending && info.visibleItemsInfo.isNotEmpty()) {
                    top.record()
                    pending = false
                }
            }
        }
        var last: List<Boolean>? = null
        snapshotFlow { top.leading() }.collect { leading ->
            if (leading != null && last != null && leading != last) {
                // 並べ直した後の最初の並べ方で、上端を測り直す。
                pending = true
                state.requestScrollToItem(0)
            }
            last = leading
        }
    }
    return top
}
