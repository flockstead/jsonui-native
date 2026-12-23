package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.style.PropReader
import kotlin.math.abs

/**
 * 縦にスクロールする `scroll`・`list`・`grid` の `scrollState`（仕様 13 節）で `state` に書く、スクロールの今の様子。
 * Swift の `JsonUIScrollPosition` と同じ。
 *
 * 書く値は `{"scrolled": bool, "direction": "none" | "up" | "down"}`（[value]）。レンダラはスクロールの位置が変わるたびに
 * [next] で次の様子を決め、[value] が前と違うときだけ Store に書く（毎フレームの位置は書かない）。
 * ヘッダーを「中身が潜ったら背景を付ける」「下へ送ると隠し、上へ戻すと出す」のように切り替えるのに使う。
 *
 * @property scrolled 中身が先頭から `scrollThreshold` を越えて動いたか。
 * @property direction 最後に決まった向き。先頭に戻ると [Direction.NONE]。
 * @property travel 今の向きと逆に、続けて動いた量（符号付き。正は下へ送る向き）。向きを決めるためだけに持つ（`state` には書かない）。
 * @property offset 前に測った位置（`null` はまだ測っていない）。
 */
@ConsistentCopyVisibility
public data class JsonUIScrollPosition internal constructor(
    val scrolled: Boolean,
    val direction: Direction,
    val travel: Double,
    val offset: Double?,
) {
    /** スクロールの向き。 */
    public enum class Direction(public val rawValue: String) {
        /** 先頭にいる（まだ向きが決まっていない）。 */
        NONE("none"),

        /** 中身を上へ戻している（先頭の側へ）。 */
        UP("up"),

        /** 中身を下へ送っている（末尾の側へ。中身は上へ動く）。 */
        DOWN("down"),
    }

    /**
     * スクロールの位置が [newOffset] になった後の様子を返す。
     *
     * [newOffset] は中身の先頭が、止まっているときの位置からどれだけ上へ動いたか（pt / dp）。先頭より下へ引っ張ったときは負、
     * 末尾を越えて引っ張った分はレンダラが末尾の位置に収めて渡す。数でなければ位置を変えない（前の様子のまま）。
     * [threshold] は `scrollThreshold`（pt / dp）で、[scrolled] は位置がこれと [TOP_THRESHOLD] の大きい方を越えたときに真。
     *
     * 位置が [TOP_THRESHOLD] 以下なら先頭で、向きを [Direction.NONE] に戻す。先頭でなければ、前の位置からの差だけ動いたとして、
     * 同じ向きに続けて [TURN_DISTANCE] 以上動いたら [direction] をその向きにする（今と同じ向きへの動きは数えず、
     * 逆の向きへの動きが来たら数え直す）。最初に測った位置では向きを決めない（戻ってきた画面の途中の位置で隠さないように）。
     */
    public fun next(newOffset: Double, threshold: Double = 0.0): JsonUIScrollPosition {
        if (!newOffset.isFinite()) return this
        val limit = if (threshold.isFinite()) maxOf(threshold, TOP_THRESHOLD) else TOP_THRESHOLD
        val scrolled = newOffset > limit
        if (newOffset <= TOP_THRESHOLD) return JsonUIScrollPosition(scrolled, Direction.NONE, 0.0, newOffset)
        val previous = offset ?: return copy(scrolled = scrolled, offset = newOffset)
        val delta = newOffset - previous
        if (delta == 0.0) return copy(scrolled = scrolled, offset = newOffset)
        val toward = if (delta > 0) Direction.DOWN else Direction.UP
        if (toward == direction) return copy(scrolled = scrolled, travel = 0.0, offset = newOffset)
        // 同じ向きに続けて動いた量を足す（向きが変わったら数え直す）。
        val sum = if (travel != 0.0 && (travel > 0) == (delta > 0)) travel + delta else delta
        return if (abs(sum) >= TURN_DISTANCE) {
            JsonUIScrollPosition(scrolled, toward, 0.0, newOffset)
        } else {
            copy(scrolled = scrolled, travel = sum, offset = newOffset)
        }
    }

    /** `state` に書く値（`{"scrolled": bool, "direction": 文字列}`）。 */
    public val value: JsonValue
        get() = JsonValue.Object(mapOf("scrolled" to JsonValue.Bool(scrolled), "direction" to JsonValue.Str(direction.rawValue)))

    /** `scroll` が書く値（[value] に、上端に来ている節の `id` の `section` を足したもの。無ければ `null`。[JsonUIScrollSpy]）。 */
    public fun value(section: String?): JsonValue = JsonValue.Object(
        mapOf(
            "scrolled" to JsonValue.Bool(scrolled),
            "direction" to JsonValue.Str(direction.rawValue),
            "section" to (section?.let { JsonValue.Str(it) } ?: JsonValue.Null),
        ),
    )

    public companion object {
        /** 先頭にいるとみなす量（pt / dp。指の震えで切り替わらないように。`barStyle: scrollEdge` と同じ 0.5）。 */
        public const val TOP_THRESHOLD: Double = 0.5

        /** 向きを変えたとみなす、同じ向きに続けて動いた量（pt / dp。小さな揺れで向きが行き来しないように）。 */
        public const val TURN_DISTANCE: Double = 8.0

        /** `scrollThreshold` の上限（pt / dp）。 */
        public const val MAX_THRESHOLD: Double = 100_000.0

        /** 描き始めの様子（先頭にいる。まだ位置を測っていない）。 */
        public val INITIAL: JsonUIScrollPosition = JsonUIScrollPosition(false, Direction.NONE, 0.0, null)
    }
}

/**
 * `scroll`・`list`・`grid` の `scrollState`・`scrollThreshold`（仕様 13 節）。スクロールの様子をどこに書くか。Swift の `JsonUIScrollStateBinding` と同じ。
 *
 * @property path 書く Store のパス（`state.` から始まる）。
 * @property threshold `scrolled` を真にする位置（pt / dp。0 以上 [JsonUIScrollPosition.MAX_THRESHOLD] 以下）。
 */
public data class JsonUIScrollStateBinding(val path: JsonPath, val threshold: Double = 0.0)

/**
 * `scrollState`（書かなくてよい `state` の下のパス）と `scrollThreshold`。`scrollState` が無い・`null`・読めない（報告する）なら
 * `null`。`scrollThreshold` は `scrollState` が無くても確かめ、無い・`null` なら 0、0〜上限の数でなければ報告して 0。
 */
internal fun PropReader.scrollStateBinding(): JsonUIScrollStateBinding? {
    val threshold = number("scrollThreshold", "a number from 0 to 100000") { it >= 0 && it <= JsonUIScrollPosition.MAX_THRESHOLD }
    val path = optionalStatePath("scrollState") ?: return null
    return JsonUIScrollStateBinding(path, threshold ?: 0.0)
}
