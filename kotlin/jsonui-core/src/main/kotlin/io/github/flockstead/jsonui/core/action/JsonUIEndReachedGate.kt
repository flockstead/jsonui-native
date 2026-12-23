package io.github.flockstead.jsonui.core.action

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue
import kotlin.math.floor

/**
 * 一覧の末尾に近づいたこと（`list`・`grid` の `onEndReached`。仕様 14.1 節）を決める型。
 *
 * レンダラは項目が描かれた（[appeared]）・消えた（[disappeared]）ことを伝え、[appeared] が `true` を返したときだけ
 * `onEndReached` の列を実行する。末尾の [threshold] 個（「末尾の範囲」）のどれかが描かれたときに、次のどちらかなら実行する。
 * - 前に実行したときから項目の数が変わった（続きを足した・読み直した）。
 * - 末尾の範囲に、ほかに描かれている項目が無い（範囲に入り直した。読み直して同じ数になったときも、もう一度スクロールすれば実行する）。
 *
 * 末尾の範囲の中でスクロールしても、項目の数が変わるまでは繰り返さない。
 *
 * `true` を返して渡した実行を、イベントのゲートが捨てた（前の列がまだ走っている。`debounceMs` があれば期限の `tick` のとき。[JsonUIEventGate.droppedLast]）ときは [dropped] を呼ぶ。
 * その場合は、列が終わったとき（[idle]）に末尾の範囲がまだ描かれていれば、もう一度実行する（画面に収まる短い一覧で
 * 続きを読み損ねないため）。表は `schema/samples/lists/end-reached.json`。
 *
 * [edge] が [Edge.START] なら、先頭の [threshold] 個で同じことを決める（`onStartReached`。チャットの古いページを上に足す一覧）。
 * 添字は末尾から数え直して覚えるので、前に項目を足しても、描かれている項目の覚えはずれない。
 * メインスレッドから呼んでください。
 */
public class JsonUIEndReachedGate(threshold: Int = DEFAULT_THRESHOLD) {
    /** 見る端。既定は末尾。 */
    public var edge: Edge = Edge.END
        private set

    /** [edge] の端を見る。[threshold] は 1〜[MAX_THRESHOLD] に収める。 */
    public constructor(threshold: Int, edge: Edge) : this(threshold) {
        this.edge = edge
    }

    /** どちらの端の範囲を見るか。 */
    public enum class Edge(
        /** 閾値の `props` のキー。 */
        public val thresholdKey: String,
    ) {
        /** 末尾（`onEndReached`・`endThreshold`）。 */
        END("endThreshold"),

        /** 先頭（`onStartReached`・`startThreshold`）。 */
        START("startThreshold"),
    }

    /** 1〜[MAX_THRESHOLD] に収めた値。 */
    public val threshold: Int = threshold.coerceIn(1, MAX_THRESHOLD)

    /** 描かれている項目の添字（[edge] が [Edge.START] なら末尾から数えた添字）。 */
    private val visible = mutableSetOf<Int>()

    /** 前に実行したときの項目の数。 */
    private var firedCount: Int? = null

    /** 最後に `true` を返す前の [firedCount]（[dropped] で戻す）。 */
    private var previousFiredCount: Int? = null

    /** 最後に伝えられた項目の数。 */
    private var lastCount = 0

    /** 実行を捨てられたので、列が終わったら見直す。 */
    private var pending = false

    /** 見る端の項目ほど大きくなる添字（末尾なら添字のまま、先頭なら末尾から数えた添字）。 */
    private fun key(index: Int, count: Int): Int = if (edge == Edge.END) index else count - 1 - index

    /** 添字 [index] の項目が描かれた（項目の数は [count]）。列を実行するなら `true`。 */
    public fun appeared(index: Int, count: Int): Boolean {
        val slot = key(index, count)
        val start = maxOf(0, count - threshold)
        // 範囲の中に、すでに描かれている項目があるか（同じ項目が消えずにもう一度来たときも含む）。
        val zoneVisible = zoneVisible(count)
        visible += slot
        lastCount = count
        if (count <= 0 || slot < start || slot >= count) return false
        if (firedCount == count && zoneVisible) return false
        previousFiredCount = firedCount
        firedCount = count
        return true
    }

    /** 最後に `true` を返した実行が、イベントのゲートに捨てられた（`debounceMs` があれば期限のとき）。実行しなかったことにして、[idle] で見直す。 */
    public fun dropped() {
        firedCount = previousFiredCount
        pending = true
    }

    /** `onEndReached` の列が終わった。捨てられた実行があり、末尾の範囲がまだ描かれていれば、実行するなら `true`。 */
    public fun idle(): Boolean {
        if (!pending) return false
        pending = false
        if (lastCount <= 0 || !zoneVisible(lastCount)) return false
        previousFiredCount = firedCount
        firedCount = lastCount
        return true
    }

    private fun zoneVisible(count: Int): Boolean {
        val start = maxOf(0, count - threshold)
        return visible.any { it >= start && it < count }
    }

    /**
     * 添字 [index] の項目が消えた（スクロールで外れた・描かなくなった）。[count] はそのときの項目の数
     * （[edge] が [Edge.START] のときに要る。省くと最後に伝えられた数）。
     */
    @JvmOverloads
    public fun disappeared(index: Int, count: Int? = null) {
        visible -= key(index, count ?: lastCount)
    }

    public companion object {
        /** `endThreshold` の既定値。 */
        public const val DEFAULT_THRESHOLD: Int = 5

        /** `endThreshold` の上限。 */
        public const val MAX_THRESHOLD: Int = 100

        /**
         * `props.endThreshold`（[edge] が [Edge.START] なら `startThreshold`）を読む。無い・`null` は既定値。
         * 1〜100 の整数でなければ `invalidProp` を報告して既定値。
         */
        @JvmStatic
        @JvmOverloads
        public fun threshold(
            props: Map<String, JsonValue>,
            location: String,
            report: JsonUIIssueReporter?,
            edge: Edge = Edge.END,
        ): Int {
            val name = edge.thresholdKey
            val raw = props[name]?.takeIf { it != JsonValue.Null } ?: return DEFAULT_THRESHOLD
            val n = (raw as? JsonValue.Number)?.value
            if (n != null && n == floor(n) && n >= 1 && n <= MAX_THRESHOLD) return n.toInt()
            report?.invoke(
                JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, "$location.$name", "$name must be an integer from 1 to $MAX_THRESHOLD"),
            )
            return DEFAULT_THRESHOLD
        }
    }
}
