package io.github.flockstead.jsonui.compose

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.AnimationVector1D
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.node.LayoutModifierNode
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.platform.InspectorInfo
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.constrainWidth
import io.github.flockstead.jsonui.core.style.JsonUIAnimation
import io.github.flockstead.jsonui.core.style.JsonUISize
import io.github.flockstead.jsonui.core.style.JsonUIStyle
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/**
 * 外枠の大きさの動きの覚え（ノードの場所ごとに 1 つ、画面のモデルが持つ。[JsonUIScreenModel.sizeMemory]）。`width` / `height` の
 * 種類が変わると、親の並べ方ごと作り直されてノードの `remember` もレイアウトの修飾も新しくなることがあるので、前の大きさと
 * 動きはその外に持つ。
 */
internal class JsonUISizeKindMemory {
    /** 前に置いた外枠の大きさ（動いている途中ならその大きさ）。まだ置いていなければ `null`（初めは動かさない）。 */
    var last: IntSize? = null
    var widthFixed: Boolean? = null
    var heightFixed: Boolean? = null
    var width: Move? = null
    var height: Move? = null

    /** 1 つの向きの動き。[goal] は動かし始めた行き先、[job] はその動き（修飾が作り直されて止まったら動かし直す）。 */
    class Move(from: Int) {
        val anim: Animatable<Float, AnimationVector1D> = Animatable(from.toFloat())
        var goal: Float = Float.NaN
        var job: Job? = null
    }
}

/**
 * `animation`（仕様 12 節）のある枠の `width` / `height` が、数と数でないもの（指定なし・`fill`）の間で変わったとき、外枠の
 * 大きさを今の大きさから新しい大きさへ動かす（iOS は今の大きさから動かす。数から数は [animatedStyle] が値を動かす）。
 * 中身は新しい大きさで並べ、動いている枠の中に `alignment` で揃えて置く。`animation` か [memory] が無ければ何もしない。
 *
 * `width` / `height` の修飾より外（背景・枠線より内）に掛ける。背景は動いている大きさで描く。
 */
internal fun Modifier.jsonUISizeKindAnimation(style: JsonUIStyle, alignment: Alignment, memory: JsonUISizeKindMemory?): Modifier {
    val animation = style.animation ?: return this
    memory ?: return this
    return this then SizeKindElement(style.width is JsonUISize.Fixed, style.height is JsonUISize.Fixed, animation, alignment, memory)
}

private data class SizeKindElement(
    val widthFixed: Boolean,
    val heightFixed: Boolean,
    val animation: JsonUIAnimation,
    val alignment: Alignment,
    val memory: JsonUISizeKindMemory,
) : ModifierNodeElement<SizeKindNode>() {
    override fun create(): SizeKindNode = SizeKindNode(widthFixed, heightFixed, animation, alignment, memory)

    override fun update(node: SizeKindNode) {
        node.widthFixed = widthFixed
        node.heightFixed = heightFixed
        node.animation = animation
        node.alignment = alignment
        node.memory = memory
    }

    override fun InspectorInfo.inspectableProperties() {
        name = "jsonUISizeKindAnimation"
    }
}

private class SizeKindNode(
    var widthFixed: Boolean,
    var heightFixed: Boolean,
    var animation: JsonUIAnimation,
    var alignment: Alignment,
    var memory: JsonUISizeKindMemory,
) : Modifier.Node(),
    LayoutModifierNode {
    override fun MeasureScope.measure(measurable: Measurable, constraints: Constraints): MeasureResult {
        val placeable = measurable.measure(constraints)
        val target = IntSize(placeable.width, placeable.height)
        val m = memory
        val before = m.last
        if (before != null && m.widthFixed != null && m.widthFixed != widthFixed && before.width != target.width) {
            m.width = JsonUISizeKindMemory.Move(before.width)
        }
        if (before != null && m.heightFixed != null && m.heightFixed != heightFixed && before.height != target.height) {
            m.height = JsonUISizeKindMemory.Move(before.height)
        }
        m.widthFixed = widthFixed
        m.heightFixed = heightFixed
        val w = follow(m.width, target.width) { m.width = null }
        val h = follow(m.height, target.height) { m.height = null }
        val size = IntSize(constraints.constrainWidth(w), constraints.constrainHeight(h))
        m.last = size
        return layout(size.width, size.height) {
            placeable.place(alignment.align(target, size, layoutDirection))
        }
    }

    /** [move] を [target] へ向けて動かし、今の長さを返す。着いたら [done] で動きを捨てる。 */
    private fun follow(move: JsonUISizeKindMemory.Move?, target: Int, done: () -> Unit): Int {
        if (move == null) return target
        val goal = target.toFloat()
        val anim = move.anim
        val moving = move.job?.isActive == true
        if (move.goal != goal || (!moving && anim.value != goal)) {
            // 初め・行き先が変わったとき（親の大きさが変わったなど）・修飾が作り直されて動きが止まったときは、今の長さから向け直す。
            move.goal = goal
            move.job = coroutineScope.launch { anim.animateTo(goal, animation.spec()) }
        } else if (!moving && anim.value == goal) {
            done()
            return target
        }
        return anim.value.roundToInt().coerceAtLeast(0)
    }
}
