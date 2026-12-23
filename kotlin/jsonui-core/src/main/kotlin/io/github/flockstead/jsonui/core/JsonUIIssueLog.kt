package io.github.flockstead.jsonui.core

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * 報告を手元に溜めるログ（開発中に、画面の JSON の誤りを見るため。#19）。
 *
 * [reporter] を報告先に渡すと、同じ報告（`code`・`location`・`message` が同じ）を 1 行にまとめ、来た回数を数えます。
 * 描き直しのたびに同じ報告が来ても行は増えません。行は初めて来た順で、[capacity] を超えたら古い行から捨てます
 * （捨てた行の数は [droppedCount]）。[next] を渡すと、報告をそのまま渡し続けます（アプリのログ・集計と並べて使う）。
 *
 * どのスレッドから報告してもよい。中は `synchronized` で守る。
 *
 * @param capacity 行の数の上限。1 未満なら 1 にする。
 */
public class JsonUIIssueLog(
    capacity: Int = DEFAULT_CAPACITY,
    private val next: JsonUIIssueReporter? = null,
) {
    /** まとめた 1 行。[count] は来た回数（1 以上）。 */
    public data class Entry(val issue: JsonUIIssue, val count: Int) {
        /** `code@location: message`。2 回以上なら末尾に ` (×回数)` を付ける。 */
        val line: String get() = if (count > 1) "$issue (×$count)" else issue.toString()
    }

    /** 行の数の上限（1 以上）。 */
    public val capacity: Int = maxOf(1, capacity)

    private val lock = Any()

    // 不変条件: 下の 4 つは lock を持っている間だけ読み書きする。
    private val stored = ArrayDeque<Entry>()

    /** 報告の中身ごとの、[stored] の中の位置（[offset] を引く前）。文字列は正規化せず、UTF-16 の並びで比べる。 */
    private val index = HashMap<JsonUIIssue, Int>()
    private var offset = 0
    private var dropped = 0
    private val state = MutableStateFlow<List<Entry>>(emptyList())

    /** まとめた行（初めて来た順）。変わるたびに流れる。 */
    public val entries: StateFlow<List<Entry>> = state.asStateFlow()

    /** [capacity] を超えて捨てた行の数。 */
    public val droppedCount: Int get() = synchronized(lock) { dropped }

    /** 各行の [Entry.line]。 */
    public val lines: List<String> get() = entries.value.map { it.line }

    /** 報告先に渡すもの。 */
    public val reporter: JsonUIIssueReporter = { issue ->
        record(issue)
        next?.invoke(issue)
    }

    /** 行と数をすべて消す。 */
    public fun clear() {
        synchronized(lock) {
            stored.clear()
            index.clear()
            offset = 0
            dropped = 0
            state.value = emptyList()
        }
    }

    private fun record(issue: JsonUIIssue) {
        synchronized(lock) {
            val position = index[issue]
            if (position != null) {
                val i = position - offset
                stored[i] = stored[i].copy(count = stored[i].count + 1)
            } else {
                if (stored.size >= capacity) {
                    index.remove(stored.removeFirst().issue)
                    offset += 1
                    dropped += 1
                }
                index[issue] = offset + stored.size
                stored.addLast(Entry(issue, 1))
            }
            state.value = stored.toList()
        }
    }

    public companion object {
        /** 行の数の既定の上限。 */
        public const val DEFAULT_CAPACITY: Int = 200
    }
}
