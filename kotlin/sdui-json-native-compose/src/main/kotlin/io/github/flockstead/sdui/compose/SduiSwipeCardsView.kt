package io.github.flockstead.sdui.compose

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiListEntry
import io.github.flockstead.sdui.core.component.SduiSwipeDeck
import io.github.flockstead.sdui.core.component.SduiSwipeDirection
import io.github.flockstead.sdui.core.document.SduiNode
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlin.math.sign

/**
 * `swipeCards`（仕様 14.4 節）。1 項目を 1 枚のカードとして、`template` を `item`・`index` を足したスコープで描き、
 * いちばん上から `visibleCount` 枚を重ねる。いちばん上のカードは指に付いて動いて傾き、離したときに [SduiSwipeDeck.decide] で
 * 払い切ったと決めたら、その向きに飛ばしてから [commit] で番号を書いてアクションを実行する（SwiftUI と同じ）。残りが無ければ `empty`。
 * いちばん上の番号は [SduiSwipeDeck.current] で決める。
 *
 * 動き・傾きは graphicsLayer で付ける（画面の向きのまま。書字方向で入れ替えない）。指の動きは動かないデッキの枠で受ける
 * （動くカードの上で受けると、カードにつられて動きが揺れる）。
 */
@Composable
internal fun SduiSwipeCardsView(
    node: SduiNode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
    cards: SduiComponent.SwipeCards,
    propsLocation: String,
    slot: SduiChildSlot,
    modifier: Modifier,
    commit: (SduiSwipeDirection, SduiListEntry) -> Boolean,
) {
    val entries = cards.entries
    val boundTop = cards.bind?.let { SduiSwipeDeck.top(context.model.store.value(it), entries.size, "$propsLocation.bind", context.report) }
    // bind が無いときの、いちばん上の番号。別の画面・一覧の外から戻っても、払ったカードを出し直さない（SwiftUI の @State と同じ）。
    var localTop by rememberSaveable { mutableIntStateOf(0) }
    // 払い終えて bind に書いた番号。bind の値が変わったら捨てる（描き直しが Store に追いつく前の 1 コマで、払ったカードが戻って見えないように）。
    var pending by remember(boundTop) { mutableStateOf<Int?>(null) }
    // いちばん上のカードの指の動き（dp。右・下が正）と、カードの幅（dp）。
    var dragX by remember { mutableFloatStateOf(0f) }
    var dragY by remember { mutableFloatStateOf(0f) }
    var width by remember { mutableFloatStateOf(0f) }
    var flying by remember { mutableStateOf(false) }
    // 画面から外れたら scope ごと取り消すので、飛ばしている途中で消えたカードは払わなかったことになる（書かず、アクションも実行しない）。
    val scope = rememberCoroutineScope()
    var motion by remember { mutableStateOf<Job?>(null) }
    val latestCommit by rememberUpdatedState(commit)
    val latestCards by rememberUpdatedState(cards)
    val current = SduiSwipeDeck.current(boundTop, localTop, pending, entries.size)
    // swipeCard（仕様 14.4 節）で払う口。出ている間、id で画面の表に入れ、払い方は描くたびに今のものにする。
    val handle = remember { SwipeHandle() }
    val id = node.id
    if (id != null && !LocalSduiMeasureOnly.current) {
        val targets = context.model.swipeTargets
        DisposableEffect(targets, id, handle) {
            targets.register(id, handle) { direction -> handle.swipe?.invoke(direction) == true }
            onDispose { targets.unregister(id, handle) }
        }
    }
    if (current >= entries.size) {
        SideEffect { handle.swipe = null }
        val empty = node.slots["empty"] ?: return
        // 項目が 1 つ以上あるとき（払い切った後も）は、カードの分岐と同じ枠に収める（主軸は分け合いの取り分、交わる向きは
        // crossFill で広げる）。項目が無いときは分け合わず、空の部品の大きさになる（list の empty と同じ。仕様 14.4 節）。
        // 山の modifier（weight・id の外枠）を捨てないよう、スタイルによらず Box で包む（list の empty の [EmptySlot] と同じ）。
        // 小さい空の部品は左上に置く（SwiftUI の ZStack と同じ）。
        Box(modifier.then(if (entries.isEmpty()) Modifier else slot.crossFill())) {
            SduiNodeView(empty, "$location.empty", locals, itemKeys, context)
        }
        return
    }
    // template が無いのはパースの問題（報告済み）なので何も描かない。
    val template = node.slots["template"] ?: run {
        SideEffect { handle.swipe = null }
        return
    }
    val density = LocalDensity.current.density
    val shown = entries.subList(current, entries.size).take(cards.visibleCount)
    val latestTop by rememberUpdatedState(shown.firstOrNull())
    // いま動かしている向き（-1・0・1）。重ねる印を描き分けるのに使う（濃さは描くときに読む）。
    val dragSign by remember { derivedStateOf { sign(dragX) } }

    fun settle() {
        motion?.cancel()
        motion = scope.launch {
            val fromX = dragX
            val fromY = dragY
            animate(1f, 0f, animationSpec = tween(SduiSwipeDeck.SETTLE_MILLIS, easing = EASE_OUT)) { f, _ ->
                dragX = fromX * f
                dragY = fromY * f
            }
        }
    }

    fun fly(direction: SduiSwipeDirection) {
        val entry = latestTop ?: return
        if (flying) return
        flying = true
        motion?.cancel()
        motion = scope.launch {
            val target = SduiSwipeDeck.exitOffset(direction, width.toDouble()).toFloat()
            animate(dragX, target, animationSpec = tween(SduiSwipeDeck.FLY_OUT_MILLIS, easing = EASE_OUT)) { x, _ -> dragX = x }
            // 番号は flying を戻す前に進める（同じフレームで来た swipeCard が、払ったカードをもう一度払わないように）。
            val bound = latestCards.bind != null
            if (bound) pending = entry.index + 1 else localTop = entry.index + 1
            dragX = 0f
            dragY = 0f
            flying = false
            val written = latestCommit(direction, entry)
            if (bound && !written) pending = null
        }
    }

    SideEffect {
        handle.swipe = { direction ->
            // 描いたときのカードが、もう払った番号なら払わない（描き直す前に来たとき）。番号は今の state で見る。
            val top = latestTop
            if (flying || top == null || top.index < SduiSwipeDeck.current(boundTop, localTop, pending, entries.size)) {
                false
            } else {
                fly(direction)
                true
            }
        }
    }
    Box(
        modifier.then(slot.crossFill())
            .onSizeChanged { width = it.width / density }
            .pointerInput(Unit) {
                val tracker = VelocityTracker()
                detectDragGestures(
                    onDragStart = {
                        tracker.resetTracking()
                        if (!flying) motion?.cancel()
                    },
                    onDragEnd = {
                        if (flying) return@detectDragGestures
                        val velocity = tracker.calculateVelocity().x / density
                        val direction = SduiSwipeDeck.decide(dragX.toDouble(), velocity.toDouble(), width.toDouble(), latestCards.threshold)
                        if (direction != null) fly(direction) else settle()
                    },
                    onDragCancel = { if (!flying) settle() },
                ) { change, amount ->
                    if (flying || latestTop == null) return@detectDragGestures
                    change.consume()
                    tracker.addPosition(change.uptimeMillis, change.position)
                    dragX += amount.x / density
                    dragY += amount.y / density
                }
            },
    ) {
        for ((depth, entry) in shown.withIndex().reversed()) {
            key(entry.key) {
                val isTop = depth == 0
                val scopeLocals = remember(locals, entry.locals) { locals + entry.locals }
                val keys = remember(itemKeys, entry.key) { itemKeys + entry.key }
                val semantics = if (isTop) {
                    Modifier.semantics(mergeDescendants = true) {
                        customActions = listOf(
                            CustomAccessibilityAction(cards.leftLabel) {
                                fly(SduiSwipeDirection.LEFT)
                                true
                            },
                            CustomAccessibilityAction(cards.rightLabel) {
                                fly(SduiSwipeDirection.RIGHT)
                                true
                            },
                        )
                    }
                } else {
                    Modifier.clearAndSetSemantics {}
                }
                Box(
                    Modifier.fillMaxSize()
                        // 動き・傾き・重なりは描くときに指の動きから決める（指の動きごとに組み直さない）。
                        .graphicsLayer {
                            val progress = SduiSwipeDeck.progress(dragX.toDouble(), width.toDouble(), latestCards.threshold)
                            val scale = SduiSwipeDeck.stackScale(depth, progress).toFloat()
                            val stackY = SduiSwipeDeck.stackOffset(depth, progress).toFloat()
                            scaleX = scale
                            scaleY = scale
                            if (isTop) {
                                rotationZ = SduiSwipeDeck.rotation(dragX.toDouble(), width.toDouble()).toFloat()
                                translationX = dragX * density
                                translationY = (dragY + stackY) * density
                            } else {
                                translationY = stackY * density
                            }
                        }
                        .then(semantics),
                ) {
                    SduiNodeView(template, "$location.template", scopeLocals, keys, context)
                    if (isTop && dragSign != 0f) {
                        val direction = if (dragSign < 0f) SduiSwipeDirection.LEFT else SduiSwipeDirection.RIGHT
                        val slotName = if (direction == SduiSwipeDirection.LEFT) "leftOverlay" else "rightOverlay"
                        SwipeOverlay(node, slotName, direction, { dragX }, { width }, cards.threshold, location, scopeLocals, keys, context)
                    }
                }
            }
        }
    }
}

/** `swipeCard` から払う口。描くたびに今の払い方に差し替える（描画の合図にしないので state にしない）。 */
private class SwipeHandle {
    var swipe: ((SduiSwipeDirection) -> Boolean)? = null
}

/** `leftOverlay` / `rightOverlay` を、その向きに動かしている間だけ進み具合の濃さで重ねる（押せず、読み上げない）。 */
@Composable
private fun SwipeOverlay(
    node: SduiNode,
    slotName: String,
    direction: SduiSwipeDirection,
    dragX: () -> Float,
    width: () -> Float,
    threshold: Double,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
) {
    val overlay = node.slots[slotName] ?: return
    Box(
        Modifier.fillMaxSize()
            .graphicsLayer { alpha = SduiSwipeDeck.overlayOpacity(direction, dragX().toDouble(), width().toDouble(), threshold).toFloat() }
            .clearAndSetSemantics {},
    ) {
        SduiNodeView(overlay, "$location.$slotName", locals, itemKeys, context)
    }
}

/** easeOut（3 次ベジェ 0, 0, 0.58, 1。SwiftUI の `easeOut` と同じ）。 */
private val EASE_OUT = CubicBezierEasing(0f, 0f, 0.58f, 1f)
