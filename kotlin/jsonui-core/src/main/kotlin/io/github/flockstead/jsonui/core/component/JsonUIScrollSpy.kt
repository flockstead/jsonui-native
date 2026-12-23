package io.github.flockstead.jsonui.core.component

/**
 * 縦の `scroll` の `scrollState` の `section`（仕様 13.8 節）。上端に来ている節（すぐ中の、`id` を書いた子）を決める。
 * Swift の `JsonUIScrollSpy` と同じ。
 *
 * 長い画面を節に分け、貼り付けたタブで節へ飛ぶ画面で、今見ている節のタブを選んだ見た目にするのに使う。
 */
public object JsonUIScrollSpy {
    /** 子の枠（スクロールの枠の上端から測った上端・下端。pt / dp）。 */
    public data class Frame(val top: Double, val bottom: Double)

    /** 境目のゆらぎ（pt / dp。ちょうど境目に止めたときに、丸めで前の節にならないように）。 */
    public const val TOLERANCE: Double = 0.5

    /**
     * 上端に来ている節の `id`。無ければ `null`。
     *
     * [ids] はすぐ中の子の `id`（並びどおり。書いていない・`visible` が偽なら `null`）、[sticky] は貼り付く子の添字（節にはしない）、
     * [frames] は今置かれている子の枠（置かれていない子は無い）、[lazy] は遅延の並びか（遅延の並びでは、置かれている
     * 貼り付かない子の最初より前の子を、上へ通り過ぎたとみなす。貼り付いたままの見出しは前にあっても数えない）、
     * [atEnd] は末尾まで送ったか。
     *
     * 線は、上端に貼り付いている（上端が [TOLERANCE] 以下の）貼り付く子の下端のうち最も下（無ければ 0。負なら 0）。
     * 貼り付かない `id` の子のうち、上端が線 + [TOLERANCE] 以下のもの（通り過ぎた子を含む）の最後を節にする。
     * [atEnd] なら、置かれている貼り付かない `id` の子の最後を節にする。
     */
    public fun section(ids: List<String?>, sticky: Set<Int>, frames: Map<Int, Frame>, lazy: Boolean, atEnd: Boolean): String? =
        section(ids, sticky, frames, lazy, atEnd, 0.0)

    /**
     * 上端の線を [inset]（`scroll` の `stickyInset`。上に重ねた固定のヘッダーの高さ。pt / dp）だけ下げて、上端に来ている節を決める。
     *
     * 線は、[inset] に貼り付いている（上端が [inset] + [TOLERANCE] 以下の）貼り付く子の下端のうち最も下と、[inset] の
     * 大きい方（負なら 0）。ほかは 5 つの引数の [section] と同じ（[inset] が 0 ならそれと同じ）。
     */
    public fun section(
        ids: List<String?>,
        sticky: Set<Int>,
        frames: Map<Int, Frame>,
        lazy: Boolean,
        atEnd: Boolean,
        inset: Double,
    ): String? {
        val pinned = sticky.mapNotNull { frames[it] }.filter { it.top <= inset + TOLERANCE }.maxOfOrNull { it.bottom } ?: 0.0
        val line = maxOf(pinned, inset, 0.0)
        val before = if (lazy) frames.keys.filter { it !in sticky }.minOrNull() ?: 0 else 0
        var found: String? = null
        ids.forEachIndexed { index, id ->
            if (id == null || index in sticky) return@forEachIndexed
            val frame = frames[index]
            if (frame != null) {
                if (atEnd || frame.top <= line + TOLERANCE) found = id
            } else if (index < before) {
                found = id
            }
        }
        return found
    }

    /**
     * `scrollTo` で節へ動かしている間の行き先。着くまで、`section` に [key] を書く（途中の節を通るたびにタブの選択が揺れないように）。
     * [from] は動かし始めたときの位置（pt / dp。まだ測っていなければ `null`）、[until] を過ぎたら（秒）着いたと分からなくても外す。
     */
    public data class Hold(val key: String, val from: Double?, val until: Double)

    /** 行き先を書き続ける長さの上限（秒）。 */
    public const val HOLD_LIMIT: Double = 1.5

    /**
     * `scrollTo` で [key] の子へ動かし始めたときの行き先。[key] が節（[ids] にあって貼り付かない子）でなければ `null`。
     * `id` は Unicode のスカラー値の並びで比べる（`String` の `==`。`scrollTo` の `key` と同じ）。[now] は秒（単調に増える時計）。
     */
    public fun hold(key: String, ids: List<String?>, sticky: Set<Int>, offset: Double?, now: Double): Hold? =
        if (ids.withIndex().any { it.value == key && it.index !in sticky }) Hold(key, offset, now + HOLD_LIMIT) else null

    /**
     * 位置を測り直したときの行き先。着いた（決めた節 [found] が行き先になった・動かし始めた位置から [TOLERANCE] を越えて
     * 下へ動いて末尾に着いた・`until` を過ぎた）なら `null`（[found] を書く）。着いていなければ [held]（行き先を書く）。
     */
    public fun resolve(held: Hold, found: String?, offset: Double, atEnd: Boolean, now: Double): Hold? {
        val movedDown = held.from?.let { offset > it + TOLERANCE } ?: true
        val arrived = found == held.key || (atEnd && movedDown) || now >= held.until
        return if (arrived) null else held
    }
}
