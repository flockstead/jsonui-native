package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.ParentDataModifier
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.followsCrossAxis
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.style.SduiStyle
import io.github.flockstead.sdui.core.style.SduiTheme
import kotlin.math.roundToInt

/**
 * 交わる向きの長さが決まっていない並べ方（`height` の無い `row`・`row` の直接の子で `width` の無い `column`）の子で、
 * 交わる向きの大きさをほかの子に合わせるか（仕様 13 節）。判定はコアの [io.github.flockstead.sdui.core.component.followsCrossAxis]。
 * 並べ方が交わる向きを決めていないことは、呼ぶ側が [SduiChildSlot.hugsCross] で確かめる。
 */
internal fun SduiComponent.followsCrossAxis(style: SduiStyle, slot: SduiChildSlot): Boolean {
    val axis = slot.axis ?: return false
    return followsCrossAxis(style, axis)
}

/**
 * このノードの子に、[axis] の向きの並べ方で交わる向きをほかの子に合わせる子（[followsCrossAxis]）がありうるか。props を評価せずに
 * 書いた JSON から粗く見る（ありうれば [SduiHuggingLinear] で並べ、無ければ `Row`・`Column` のまま）。見落とさない側に倒す:
 * 種類が合う子・交わる向きの長さが数でない（`fill`・式）子・名前付きのスタイルのある子・[theme] の `defaults` で
 * スタイルを重ねる種類の子は、ありうるとする（組み込みの既定のスタイルは大きさを書かない）。部品を使う子は、パースで展開した
 * 部品の `body` の種類・props を持つので、同じ見方で足りる（`args` で変わる長さは式として見える）。
 */
internal fun SduiNode.mayHaveCrossFollowers(axis: SduiAxis, theme: SduiTheme?): Boolean {
    val crossKey = if (axis == SduiAxis.HORIZONTAL) "height" else "width"
    // `template` を繰り返す並びは、子の代わりに `template` を見る。
    val arranged = if (repeatsTemplate) listOfNotNull(slots["template"]) else children
    return arranged.any { child ->
        val props = (child.props as? JsonValue.Object)?.fields.orEmpty()
        child.type in CROSS_FOLLOWER_TYPES || theme?.defaults?.get(child.type)?.isNotEmpty() == true ||
            props["style"] != null || props[crossKey].let { it != null && it !is JsonValue.Number }
    }
}

private val CROSS_FOLLOWER_TYPES = setOf("list", "grid", "pager", "swipeCards", "scroll")

/**
 * [SduiHuggingLinear] の子の印。残りを分け合うか（[weighted]）・交わる向きをほかの子に合わせるか（[follows]）。
 * 合わせる子で分け合わないものは、主軸の固定の長さ（[length]）を並べる順の場所で取っておき、後で測る。固定の長さも無ければ
 * 中身の主軸の長さにする（ほかの分け合わない子のすぐ後に測る）。
 */
internal data class HuggingChild(val weighted: Boolean = false, val follows: Boolean = false, val length: Dp? = null, val capped: Boolean = false)

private data class HuggingChildModifier(val weighted: Boolean, val follows: Boolean, val length: Dp?, val capped: Boolean = false) : ParentDataModifier {
    override fun Density.modifyParentData(parentData: Any?): Any {
        val current = parentData as? HuggingChild ?: HuggingChild()
        return HuggingChild(current.weighted || weighted, current.follows || follows, length ?: current.length, current.capped || capped)
    }
}

/**
 * [SduiHuggingLinear] の中で、ほかの子を測った残りを分け合う（`Row`・`Column` の `Modifier.weight(1f)` と同じ）。
 * [capped] なら、分けた長さより短くてよい（`weight(1f, fill = false)` と同じ。`maxWidth` / `maxHeight` のある子）。
 */
internal fun Modifier.huggingWeight(capped: Boolean = false): Modifier =
    then(HuggingChildModifier(weighted = true, follows = false, length = null, capped = capped))

/**
 * [SduiHuggingLinear] の中で、交わる向きをほかの子の最大に合わせ、並べ方の交わる向きの長さには数えない。[length] は主軸の
 * 固定の長さ（分け合わないとき。分け合う・中身の長さなら `null`）。
 */
internal fun Modifier.huggingFollow(length: Dp?): Modifier = then(HuggingChildModifier(weighted = false, follows = true, length = length))

/**
 * 交わる向きの長さが決まっていない `row`（[axis] が横。揃えは [verticalAlignment]）・`column`（縦。[horizontalAlignment]）で、子に [followsCrossAxis] のものがありうるときの並べ方
 * （仕様 13 節）。
 *
 * それ以外は `Row`・`Column`（`spacedBy(spacing)` と交わる向きの揃え）と同じに並べる。分け合わない子を前から順に残りの長さで測り、
 * 分け合う子（[huggingWeight]）に最後の残りを等分する。違うのは、交わる向きを合わせる子（[huggingFollow]）を、ほかの子の
 * 交わる向きの最大ちょうど（ほかに子が無ければ 0）で測り、並べ方の交わる向きの長さに数えないことだけ。
 * `Row`・`Column` のままだと、`fillMaxHeight`（`fillMaxWidth`）の子が親の長さいっぱいまで並べ方を広げ、隣・下の子を押し出す。
 * SwiftUI は `SduiLinearLayout` の `hugsCross` で同じにする。
 *
 * Compose は子を 1 回しか測れない（SwiftUI は主軸の長さを測ってから交わる向きを決めて測り直す）。そこで合わせる子の主軸の長さは:
 * - 分け合う子: 等分した長さ。固定の長さの子: その長さ。この 2 つは測る前に決まるので、最後に 1 回測る。
 * - どちらでもない子（中身の長さ。縦の `scroll`・`height: fill` の `column` など）: 合わせない分け合う子があれば、主軸の長さを
 *   固有の大きさ（intrinsics）で見積もって残りから引き、分け合う子を測った後に、ほかの子の交わる向きの最大で測る（SwiftUI と同じ
 *   長さになる）。中に `LazyColumn`・`BoxWithConstraints`（`SubcomposeLayout`）があって固有の大きさを出せないとき・合わせない
 *   分け合う子が無いときは、分け合わない子をすべて測った後、分け合う子より先に、それまでの交わる向きの最大で測る。前者のときは、分け合う子の
 *   交わる向きも固有の大きさで見積もって最大に入れる（主軸は中身の長さの子が何も取らないとした等分）。分け合う子が実際に
 *   取った交わる向きが見積もりと違えば（`aspectRatio` の子・文字の折り返しなど、主軸の長さで変わるもの）、それを覚えてもう 1 度
 *   測る（最初の 1 回だけ見積もりの長さで描く）。分け合う子が固有の大きさを出せず、測った長さも変わり続けるときだけ、
 *   SwiftUI の長さと違いうる（既知の差）。
 *
 * `Row`・`Column` と違う所（どちらも SwiftUI の `SduiLinearLayout` と同じ）:
 * - 子の間隔は、子を測る前に主軸の長さから引いておく（`Row` は前の子を測った残りから間隔を引きながら測る）。
 * - 子の長さの合計が並べ方を超えても、書き始め側（上）から順に並べる（はみ出した子は末尾の側で切れる。`Row` は揃えに従って置く）。
 */
@Composable
internal fun SduiHuggingLinear(
    modifier: Modifier,
    axis: SduiAxis,
    spacing: Dp,
    verticalAlignment: Alignment.Vertical = Alignment.Top,
    horizontalAlignment: Alignment.Horizontal = Alignment.Start,
    content: @Composable () -> Unit,
) {
    val horizontal = axis == SduiAxis.HORIZONTAL
    val hint = remember { HuggingCrossHint() }
    Layout(content, modifier) { measurables, constraints ->
        val gap = spacing.roundToPx()
        val marks = measurables.map { it.parentData as? HuggingChild ?: HuggingChild() }
        val placeables = arrayOfNulls<Placeable>(measurables.size)
        val mainMax = if (horizontal) constraints.maxWidth else constraints.maxHeight
        val mainMin = if (horizontal) constraints.minWidth else constraints.minHeight
        val crossMin = if (horizontal) constraints.minHeight else constraints.minWidth
        val crossMax = if (horizontal) constraints.maxHeight else constraints.maxWidth
        val bounded = mainMax != Constraints.Infinity
        val totalGap = gap * (measurables.size - 1).coerceAtLeast(0)
        fun main(placeable: Placeable) = if (horizontal) placeable.width else placeable.height
        fun cross(placeable: Placeable) = if (horizontal) placeable.height else placeable.width
        fun constraints(mainMin: Int, mainMax: Int, crossMin: Int, crossMax: Int) = if (horizontal) {
            Constraints(minWidth = mainMin, maxWidth = mainMax, minHeight = crossMin, maxHeight = crossMax)
        } else {
            Constraints(minWidth = crossMin, maxWidth = crossMax, minHeight = mainMin, maxHeight = mainMax)
        }
        fun left(used: Int) = if (bounded) (mainMax - used - totalGap).coerceAtLeast(0) else Constraints.Infinity
        // 分け合わない子を前から順に、残りの長さで測る。合わせる子は、固定の長さだけを取っておく（後で測る）。
        var used = 0
        val reserved = IntArray(measurables.size)
        val contentSized = mutableListOf<Int>()
        measurables.forEachIndexed { index, measurable ->
            val mark = marks[index]
            if (mark.weighted) return@forEachIndexed
            if (mark.follows) {
                val length = mark.length
                if (length == null) {
                    contentSized += index
                } else {
                    reserved[index] = length.roundToPx().coerceIn(0, left(used))
                    used += reserved[index]
                }
                return@forEachIndexed
            }
            val placeable = measurable.measure(constraints(0, left(used), 0, crossMax))
            placeables[index] = placeable
            used += main(placeable)
        }
        // 中身の長さの合わせる子（上の説明）。合わせない分け合う子があれば、その交わる向きの長さに合わせるため、主軸の長さを
        // 固有の大きさで見積もって残りから引き、分け合う子の後に測る（SwiftUI が残りの長さで測ってから測り直すのと同じ）。
        // 見積もれなければ（中に LazyColumn などがある）、ここまでの交わる向きの最大と、分け合う子の交わる向きの見積もりの
        // 大きい方で、分け合う子より先に測る。
        val turns = if (contentSized.isNotEmpty() && marks.any { it.weighted && !it.follows }) {
            estimateTurns(contentSized, used, ::left) { index -> measurables[index].maxIntrinsicMain(horizontal, crossMax) }
        } else {
            null
        }
        // 先に測った中身の長さの合わせる子の交わる向き（並べ方の交わる向きの長さに入れ、はみ出させない）。
        var earlyCross = 0
        // 中身の長さの子を、分け合う子の見積もりで先に測ったか（そうなら、分け合う子が実際に取った長さを覚える）。
        val estimated = turns == null && contentSized.isNotEmpty()
        if (estimated) {
            // 合わせない分け合う子の交わる向きも、固有の大きさで見積もって入れる（まだ測れないため）。主軸は、中身の長さの
            // 子が何も取らないとしたときの等分で見積もる。見積もれない子（中に LazyColumn など）は数えない。見積もりが実際より
            // 長いこと（aspectRatio の子など、幅が広いほど高い子）があるので、並べ方の交わる向きの長さにも入れる。
            // 前の測りで分け合う子が実際に取った交わる向きがあれば、見積もりの代わりにそれを使う。
            val measured = placeables.maxOfOrNull { it?.let(::cross) ?: 0 } ?: 0
            val sharing = hint.crossFor(constraints)
                ?: sharingCross(measurables, marks, used, totalGap, if (bounded) mainMax else mainMin, horizontal)
            val early = maxOf(measured, sharing).coerceIn(crossMin, crossMax)
            earlyCross = early
            contentSized.forEach { index ->
                val placeable = measurables[index].measure(constraints(0, left(used), early, early))
                placeables[index] = placeable
                used += main(placeable)
            }
        } else if (turns != null) {
            used = turns.used
        }
        // 分け合う子の長さ（Row と同じく、主軸に上限が無ければ下限まで。端数は前の子から 1 ずつ足す）。
        val weighted = measurables.indices.filter { marks[it].weighted }
        val target = if (bounded) mainMax else mainMin
        val remaining = (target - used - totalGap).coerceAtLeast(0)
        val shares = IntArray(measurables.size)
        if (weighted.isNotEmpty()) {
            val unit = remaining / weighted.size.toFloat()
            var rest = remaining - weighted.sumOf { unit.roundToInt() }
            weighted.forEach { index ->
                val extra = rest.coerceIn(-1, 1)
                rest -= extra
                shares[index] = (unit.roundToInt() + extra).coerceAtLeast(0)
            }
        }
        weighted.filterNot { marks[it].follows }.forEach { index ->
            placeables[index] = measurables[index].measure(constraints(if (marks[index].capped) 0 else shares[index], shares[index], 0, crossMax))
        }
        if (estimated && !isLookingAhead) {
            // 先に測った中身の長さの子の交わる向きは、分け合う子の見積もりで決めた。分け合う子が実際に取った交わる向きと違えば
            // 覚えておき、もう 1 度測ってそろえる（SwiftUI が測り直すのと同じ長さになる。最初の 1 回だけ見積もりの長さで描く）。
            val actual = weighted.filterNot { marks[it].follows }.maxOfOrNull { index -> placeables[index]?.let(::cross) ?: 0 } ?: 0
            val measuredOthers = measurables.indices.filterNot { marks[it].follows || marks[it].weighted }
                .maxOfOrNull { index -> placeables[index]?.let(::cross) ?: 0 } ?: 0
            hint.record(constraints, actual, settled = maxOf(actual, measuredOthers).coerceIn(crossMin, crossMax) == earlyCross)
        }
        // 合わせる子は、ほかの子の交わる向きの最大ちょうどにする（並べ方の交わる向きの下限より短くはしない）。
        val othersCross = measurables.indices.filterNot { marks[it].follows }.maxOfOrNull { index -> placeables[index]?.let(::cross) ?: 0 } ?: 0
        val follow = othersCross.coerceIn(crossMin, crossMax)
        measurables.forEachIndexed { index, measurable ->
            val mark = marks[index]
            if (!mark.follows || placeables[index] != null) return@forEachIndexed
            val turn = turns?.left?.get(index)
            placeables[index] = if (turn != null) {
                // 見積もった中身の長さの子: 自分の順の残りの長さまでで、中身の長さを取る。
                measurable.measure(constraints(0, turn, follow, follow))
            } else {
                val length = if (mark.weighted) shares[index] else reserved[index]
                measurable.measure(constraints(if (mark.capped) 0 else length, length, follow, follow))
            }
        }
        val contentMain = placeables.sumOf { it?.let(::main) ?: 0 } + totalGap
        val mainLength = contentMain.coerceIn(mainMin, mainMax)
        val crossLength = maxOf(othersCross, follow, earlyCross).coerceIn(crossMin, crossMax)
        val width = if (horizontal) mainLength else crossLength
        val height = if (horizontal) crossLength else mainLength
        layout(width, height) {
            // 書き始め側から並べる（右から左の言語では placeRelative が左右を入れ替える。spacedBy と同じ）。
            var position = 0
            placeables.forEach { placeable ->
                if (placeable == null) return@forEach
                if (horizontal) {
                    placeable.placeRelative(position, verticalAlignment.align(placeable.height, height))
                    position += placeable.width + gap
                } else {
                    // 左右は placeRelative が右から左の言語で入れ替えるので、左から右の向きで揃えの位置を決める（Column と同じ）。
                    placeable.placeRelative(horizontalAlignment.align(placeable.width, width, LayoutDirection.Ltr), position)
                    position += placeable.height + gap
                }
            }
        }
    }
}

/**
 * 分け合う子が実際に取った交わる向き（[SduiHuggingLinear] の制約ごと）。中身の長さの合わせる子を、固有の大きさで見積もれずに
 * 分け合う子より先に測るとき、次の測りの見積もりに使う。覚え直すと、状態の変化で並べ方がもう 1 度測られる（中身が変わって
 * 長さがずれたときも、次の測りでそろう）。主軸の長さで中身の長さの子の長さが変わり続けても止まるよう、続けてそろわないまま
 * 覚え直すのは [MAX_REMEASURES] 回まで（そろえば数え直す）。制約は [MAX_ENTRIES] 通りまで覚える。
 */
private class HuggingCrossHint {
    private val stored = mutableStateMapOf<Constraints, Int>()
    private var misses = 0

    fun crossFor(constraints: Constraints): Int? = stored[constraints]

    fun record(constraints: Constraints, actual: Int, settled: Boolean) {
        if (settled) {
            misses = 0
            return
        }
        if (misses >= MAX_REMEASURES) return
        misses += 1
        if (constraints !in stored && stored.size >= MAX_ENTRIES) stored.clear()
        stored[constraints] = actual
    }

    private companion object {
        const val MAX_REMEASURES = 3
        const val MAX_ENTRIES = 8
    }
}

/** 中身の長さの合わせる子の見積もり。[left] は子ごとの、自分の順に残っていた主軸の長さ。[used] は見積もりを足した主軸の長さ。 */
private class HuggingTurns(val left: Map<Int, Int>, val used: Int)

/**
 * 中身の長さの合わせる子（[indices]）の主軸の長さを [estimate] で見積もり、並べる順に残りから引く。見積もれない子が 1 つでも
 * あれば `null`（固有の大きさを出せない `SubcomposeLayout`（`LazyColumn`・`BoxWithConstraints` など）は
 * `IllegalStateException` を投げる。状態は変えないので、呼び出し側は見積もらない測り方に戻す）。
 */
private fun estimateTurns(indices: List<Int>, used: Int, left: (Int) -> Int, estimate: (Int) -> Int): HuggingTurns? {
    var total = used
    val turns = mutableMapOf<Int, Int>()
    for (index in indices) {
        val room = left(total)
        val length = try {
            estimate(index)
        } catch (_: IllegalStateException) {
            return null
        }
        turns[index] = room
        total += length.coerceIn(0, room)
    }
    return HuggingTurns(turns, total)
}

/**
 * 合わせない分け合う子（[marks] が weighted で follows でない子）の、交わる向きの固有の大きさの最大（無ければ 0）。主軸の長さは、
 * [target] から [used] と [totalGap] を引いた残りの等分とする（端数は切り捨て。本番の分け合いとは 1 ずれうる。主軸に上限が
 * 無ければ [target] は下限（ふつう 0））。固有の大きさを出せない子（`SubcomposeLayout` が投げる `IllegalStateException`）は数えない。
 */
private fun sharingCross(
    measurables: List<Measurable>,
    marks: List<HuggingChild>,
    used: Int,
    totalGap: Int,
    target: Int,
    horizontal: Boolean,
): Int {
    val sharing = measurables.indices.filter { marks[it].weighted && !marks[it].follows }
    if (sharing.isEmpty()) return 0
    val share = (target - used - totalGap).coerceAtLeast(0) / sharing.size
    return sharing.maxOf { index ->
        try {
            if (horizontal) measurables[index].maxIntrinsicHeight(share) else measurables[index].maxIntrinsicWidth(share)
        } catch (_: IllegalStateException) {
            0
        }
    }
}

/** 主軸（[horizontal] なら幅）の、交わる向きを [crossMax] までにしたときの最大の固有の長さ。 */
private fun Measurable.maxIntrinsicMain(horizontal: Boolean, crossMax: Int): Int =
    if (horizontal) maxIntrinsicWidth(crossMax) else maxIntrinsicHeight(crossMax)
