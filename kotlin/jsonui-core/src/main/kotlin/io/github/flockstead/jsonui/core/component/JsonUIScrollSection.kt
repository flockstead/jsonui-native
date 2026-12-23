package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.expression.JsonUIScope

/**
 * 縦の `scroll` の子を、上に貼り付く子（ノードの `sticky`。仕様 1.1 節）で区切ったひとかたまり。Swift の `JsonUIScrollSection` と同じ。
 *
 * 貼り付く子は、次の貼り付く子が来るまで、スクロールしても上端に残る（次の貼り付く子が来たら押し出される）。
 * レンダラはひとかたまりを、Compose では `LazyColumn` の `stickyHeader` と `items`、SwiftUI では `LazyVStack` の
 * `Section`（`pinnedViews: .sectionHeaders`）に写す。
 *
 * @property header 貼り付く子の番号（`children` の添字）。最初の貼り付く子より前の子のかたまりでは `null`。
 * @property rows [header] に続く、貼り付かない子の番号（並びどおり）。空のこともある。
 */
@ConsistentCopyVisibility
public data class JsonUIScrollSection internal constructor(val header: Int?, val rows: List<Int>) {
    public companion object {
        /**
         * 貼り付く子を [inset]（`scroll` の `stickyInset`。上に重ねた固定のヘッダーの高さ）の所に貼り付けるために、OS の並びが
         * 置いた位置から下へずらす長さ（pt / dp）。OS の並び（`LazyColumn`・`LazyVStack`）は貼り付く子を上端（0）に貼り付けるので、
         * レンダラは描くときにこれだけずらす（並びの大きさは変えない）。Swift の `JsonUIScrollSection.stickyShift` と同じ。
         *
         * 置く位置は `min(max(natural, inset), max(next, inset) - size)`（[next] が無ければ `max(natural, inset)`）。[inset] に来るまでは
         * 並びのまま動き、来たら [inset] に貼り付き、次の貼り付く子が [inset] + 高さまで来たら押し出される（次の子も [inset] より上へは描かないので、
         * `max(next, inset)` に接して押し出され、2 つの間に隙間を空けない）。[inset] が 0 以下なら 0
         * （OS の並びのまま）。
         *
         * @param placed OS の並びが置いた上端（スクロールの枠の上端から測る。上端に貼り付いていれば 0、押し出されていれば負）。
         * @param natural 貼り付かなかったときの上端（すぐ後の子の上端 − [size]）。すぐ後の子が置かれておらず分からないなら `null`
         *   で、[placed] が 0 より大きければ [placed]、そうでなければ上へ通り過ぎた（[inset] に貼り付く）とみなす。
         * @param size 貼り付く子の高さ。
         * @param next 次の貼り付く子の上端（置かれていなければ `null`）。
         * @param inset `stickyInset`。
         */
        public fun stickyShift(placed: Double, natural: Double?, size: Double, next: Double?, inset: Double): Double {
            if (inset <= 0.0) return 0.0
            val start = natural ?: if (placed > 0.0) placed else Double.NEGATIVE_INFINITY
            var position = maxOf(start, inset)
            if (next != null) position = minOf(position, maxOf(next, inset) - size)
            return position - placed
        }

        /**
         * 貼り付く子ごとに、[stickyShift] でずらす長さを決める（0 のものは入れない）。レンダラは並びに置かれた子の枠を測って渡すだけに
         * し、材料の組み立てを両 OS でそろえる。Swift の `JsonUIScrollSection.stickyShifts` と同じ。
         *
         * - `placed` は見出しの枠の上端、`size` はその高さ。枠が無い（置かれていない）見出しは入れない。
         * - `natural` は、すぐ後の子（添字 + 1。かたまりの最初の子か、行の無いかたまりなら次の見出し）の上端 − `size`。その子が
         *   置かれていなければ `null`。
         * - `next` は、並びで次の貼り付く子の上端。置かれていなければ `null`。
         *
         * @param headers 貼り付く子の添字（[sections] の `header`）。並びは問わない（小さい順に見る）。
         * @param frames 今置かれている子の枠（並びの位置。ずらす前。スクロールの枠の、貼り付く線から測る）。
         * @param inset `stickyInset`。
         */
        public fun stickyShifts(headers: Collection<Int>, frames: Map<Int, JsonUIScrollSpy.Frame>, inset: Double): Map<Int, Double> {
            if (inset <= 0.0) return emptyMap()
            val ordered = headers.toSortedSet().toList()
            val result = mutableMapOf<Int, Double>()
            ordered.forEachIndexed { offset, header ->
                val placed = frames[header] ?: return@forEachIndexed
                val size = placed.bottom - placed.top
                val natural = frames[header + 1]?.let { it.top - size }
                val next = ordered.getOrNull(offset + 1)?.let { frames[it] }?.top
                val shift = stickyShift(placed.top, natural, size, next, inset)
                if (shift != 0.0) result[header] = shift
            }
            return result
        }

        /**
         * [children] を貼り付く子で区切る。空にはしない: 貼り付く子が無ければ（`sticky` を書いた子が無い・どれも偽）、[header] が
         * `null` のかたまり 1 つ（子が無ければ [rows] も空）。レンダラは自分でスクロールする縦の `scroll` を、貼り付く子の有無によらず
         * 遅延の並び（`LazyVStack`・`LazyColumn`）で描き、見えている子だけを組み立てる（仕様 1.1 節）。ただし中身の幅を取る縦の
         * `scroll` で `sticky` を書いた子が無ければ、区切りを使わずに子を全部描く（仕様 13 節）。
         * `sticky` は `visible` と同じ読み方（`null`・`false` だけが偽。仕様 5.3 節）で、子のスコープ（`scroll` と同じ）で評価する。
         * 最初の貼り付く子より前に子があれば、[header] が `null` のかたまりを先頭に置く（前に子が無ければ置かない）。
         */
        public fun sections(
            children: List<JsonUINode>,
            scope: JsonUIScope,
            report: JsonUIIssueReporter? = null,
        ): List<JsonUIScrollSection> {
            if (children.none { it.sticky != null }) return listOf(JsonUIScrollSection(null, children.indices.toList()))
            val flags = children.map { it.sticky?.evaluate(scope, report)?.isTruthy ?: false }
            val result = mutableListOf<JsonUIScrollSection>()
            var header: Int? = null
            var rows = mutableListOf<Int>()
            flags.forEachIndexed { index, sticky ->
                if (sticky) {
                    if (header != null || rows.isNotEmpty()) result += JsonUIScrollSection(header, rows)
                    header = index
                    rows = mutableListOf()
                } else {
                    rows += index
                }
            }
            result += JsonUIScrollSection(header, rows)
            return result
        }
    }
}
