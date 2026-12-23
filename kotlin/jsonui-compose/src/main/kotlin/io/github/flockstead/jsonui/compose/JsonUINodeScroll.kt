package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.zIndex
import io.github.flockstead.jsonui.core.action.JsonUIScrollRequest
import io.github.flockstead.jsonui.core.component.JsonUIAlignment
import io.github.flockstead.jsonui.core.component.JsonUIAxis
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIScrollSection
import io.github.flockstead.jsonui.core.component.JsonUIScrollSpy
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.document.JsonUIScrollEffect
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/**
 * `scroll`（仕様 13 節）。親の残り（`column` / `row` の中では主軸の残り、それ以外では親いっぱい）に広がり、
 * 子は間隔 0、縦は start 揃え・横は上揃えで並べる。`showsIndicators` は Compose に標準のスクロールバーが無いので使わない（8 節）。
 *
 * 同じ向きに大きさの上限が無いとき（同じ向きの `scroll` の中や、アプリのスクロールの中）は、スクロールさせずに並べるだけにする
 * （Compose は上限の無い向きにスクロールさせると例外を投げる。壊れても落ちない）。
 * [refresh] があれば、縦にスクロールするときに引っ張って更新できる（仕様 14.1 節）。
 * 自分でスクロールする縦の `scroll` は `LazyColumn` で描き、見えている子だけを組み立てる（[sections] は空にならない。貼り付く子は `stickyHeader`。
 * 仕様 1.1・13 節。`stickyHeader` は Compose の版によっては試験的な API なので印を付けておく）。
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun JsonUIScrollView(
    node: JsonUINode,
    scroll: JsonUIComponent.Scroll,
    slot: JsonUIChildSlot,
    modifier: Modifier,
    refresh: JsonUIRefresh?,
    sections: () -> List<JsonUIScrollSection>,
    shown: (Int) -> Boolean,
    scrollStateSink: JsonUIScrollStateSink?,
    hugsCross: Boolean,
    child: @Composable (Int, JsonUIChildSlot) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val layoutDirection = LocalLayoutDirection.current
    val scrollState = rememberScrollState()
    val lazyState = rememberLazyListState()
    val placed = remember { JsonUIScrollChildren() }
    // 枠より大きい子は大きさを保ち、枠からはみ出した所を両方の向きで切る（仕様 13 節。SwiftUI の ScrollView と同じ）。
    // horizontalScroll / verticalScroll は交わる向きを影のために 30dp 広げて切るだけなので、ここで枠ちょうどで切る。
    // 子の交わる向きの揃え（仕様 13 節）。中身が枠より小さければ枠の中で、子が中身より小さければ中身の中で、枠より大きい子ははみ出す向きで使う。
    val align = scroll.childAlignment
    BoxWithConstraints(modifier.then(slot.crossFill()).clipToBounds(), contentAlignment = align) {
        // 中身は、スクロールの向きの大きさに上限が無い（その中の column / row は残りを分け合わない）。
        val scrolling = LocalJsonUIUnboundedAxes.current + scroll.axis
        val horizontal = scroll.axis == JsonUIAxis.HORIZONTAL
        val bounded = if (horizontal) constraints.hasBoundedWidth else constraints.hasBoundedHeight
        // 引っ張って更新・sticky は、自分でスクロールする縦の scroll だけ（同じ向きの scroll の中では SwiftUI でも効かない）。
        // 縦は貼り付く子が無くてもかたまりが 1 つあり、LazyColumn で見えている子だけを描く（仕様 13 節）。ただし中身の幅を取るとき
        // （親の row が幅を決めない hugsCross・外側の横の scroll か marquee の中）は、貼り付く子が無ければ Column で全部描く
        // （見えていない子の幅を測れない）。決める材料は JSON の形だけにし、SwiftUI と同じにする（測った制約では決めない）。
        val measuresContent = hugsCross || JsonUIAxis.HORIZONTAL in LocalJsonUIScrollingAxes.current
        val eager = measuresContent && node.children.none { it.sticky != null }
        val sticky = if (bounded && !horizontal && !eager) sections() else emptyList()
        val echo = rememberJsonUIScrollEcho().takeIf { bounded && !horizontal } // scrollTo の動きをバーへ伝える（jsonUIScrollEcho）
        // scrollState にスクロールの様子を書く（自分でスクロールする縦の scroll だけ。仕様 13 節）。
        val lazyOffset = rememberJsonUILazyOffset()
        // 遅延の並びの上端（先頭の高さ 0 の子を飛ばした位置）を覚え、上端にいる間に前の子が出たら先頭へ戻す。
        val top = rememberJsonUILazyTop(lazyState, node.children.size, shown, enabled = sticky.isNotEmpty())
        val hold = rememberJsonUIScrollHold()
        val headers = sticky.mapNotNull { it.header }.toSet()
        // 見出しの子の、最後に測れた高さ（px）。scrollTo で節へ動かすときに、その分だけ手前で止める。子が組み替わったら測り直す。
        val headerSizes = remember(sticky) { HashMap<Int, Int>() }
        // 上端に来ている節（すぐ中の、id を書いた子。仕様 13.8 節）。子の枠は、スクロールの枠の上端から測る。
        val density = LocalDensity.current.density
        // 上に重ねた固定のヘッダーの高さ（stickyInset）。貼り付く位置・scrollTo で止める位置・節の線をこれだけ下げる（仕様 13 節）。
        val inset = if (bounded && !horizontal) scroll.stickyInset else 0.0
        val insetPx = (inset * density).toFloat()
        val spy = JsonUIScrollSpySource(
            // visible が偽の子は節にしない（id を null で渡す）。
            ids = node.children.mapIndexed { index, child -> child.id.takeIf { shown(index) } },
            sticky = headers,
            lazy = sticky.isNotEmpty(),
            hold = hold,
            frames = {
                if (sticky.isNotEmpty()) {
                    // sticky の並びは、項目のキーが子の添字（見出しも同じ）。
                    // 貼り付く子は、stickyInset の分だけずらして描いた位置で測る。
                    lazyState.layoutInfo.visibleItemsInfo.mapNotNull { item ->
                        (item.key as? Int)?.let {
                            val shift = if (it in headers) lazyState.stickyShift(it, headers, insetPx) else 0f
                            it to (item.offset + shift to item.offset + item.size + shift)
                        }
                    }.toMap()
                } else {
                    val scrolled = scrollState.value.toFloat()
                    placed.verticalFrames().mapValues { (_, f) -> (f.first - scrolled) to (f.second - scrolled) }
                }
            },
            atEnd = {
                if (sticky.isNotEmpty()) {
                    !lazyState.canScrollForward && lazyState.canScrollBackward
                } else {
                    // 置く前の maxValue は Int.MAX_VALUE。ゆらぎは Swift と同じ 0.5（dp）。
                    scrollState.maxValue in 1 until Int.MAX_VALUE &&
                        scrollState.value >= scrollState.maxValue - JsonUIScrollSpy.TOLERANCE * density
                }
            },
            inset = inset,
        )
        // scrollEffect（仕様 13.9 節）。自分でスクロールする縦の scroll で、効果のある子があるときだけ。
        val effects = node.children.any { JsonUIScrollEffect.of(it) != null } && bounded && !horizontal
        val stretchIndex = if (effects) JsonUIScrollEffect.stretchIndex(node.children, shown, refreshes = refresh != null) else null
        val lazyEffects = sticky.isNotEmpty()
        val pull = rememberJsonUIScrollPull(stretchIndex != null, lazy = lazyEffects)
        val reduceMotion = jsonUIReduceMotion()
        // 組み立て直しのたびに作り直さない（作り直すと、効果のある子の中の木が全部組み立て直される）。
        val lazyNow by rememberUpdatedState(lazyEffects)
        val effectHost = remember(effects, stretchIndex, pull, reduceMotion, lazyState, scrollState, placed, layoutDirection) {
            if (!effects) return@remember null
            JsonUIScrollEffectHost(
                scrolled = { index ->
                    // 中身が子の上端を越えて上へ送られた長さ（px）。sticky の並びは項目の窓の上端からの位置、ほかは中身の中の位置で測る。
                    if (lazyNow) {
                        lazyState.layoutInfo.visibleItemsInfo.firstOrNull { it.key == index }?.let { -it.offset.toFloat() }
                    } else {
                        placed.offset(index, JsonUIAxis.VERTICAL, layoutDirection)?.let { (scrollState.value - it).toFloat() }
                    }
                },
                stretchIndex = stretchIndex,
                pull = pull,
                reduceMotion = reduceMotion,
            )
        }
        val effectChild: @Composable (Int, JsonUIChildSlot) -> Unit = if (effectHost == null) {
            child
        } else {
            { index, childSlot ->
                val effectSlot = remember(node.children[index], index, effectHost) { JsonUIScrollEffectSlot(node.children[index], index, effectHost) }
                CompositionLocalProvider(LocalJsonUIScrollEffectSlot provides effectSlot) { child(index, childSlot) }
            }
        }
        // sticky の有無で位置の出どころが替わるので、替わったら描き始めからやり直す。
        key(sticky.isNotEmpty()) {
            JsonUIScrollStateEffect(scrollStateSink.takeIf { bounded && !horizontal }, spy) {
                if (sticky.isNotEmpty()) lazyOffset.of(lazyState, pinned = headers, topIndex = { top.topIndex }) else scrollState.jsonUIOffset()
            }
        }
        // scrollTo の target になる（仕様 9 節）。自分でスクロールするときだけ。
        JsonUIScrollTarget(node.id.takeIf { bounded }) { position, animated ->
            val index = (position as? JsonUIScrollRequest.Position.Key)?.let { key ->
                JsonUIScrollRequest.childIndex(key.key, node.children) ?: return@JsonUIScrollTarget false
            }
            // 指した子が出ていない（visible が偽）なら動かさない（SwiftUI と同じく、指した先はあるので報告しない）。
            if (index != null && !shown(index)) return@JsonUIScrollTarget true
            // 動かし始めるときに、節へなら着くまで section に行き先を書き、先頭・末尾へなら前の行き先を外す（仕様 13.8 節）。
            val startHold = { hold.start((position as? JsonUIScrollRequest.Position.Key)?.key, scope) }
            if (sticky.isNotEmpty()) {
                // sticky の並びは、子が添字の順に 1 つずつ項目になる（見出しも 1 つ）。
                val item = when (position) {
                    JsonUIScrollRequest.Position.Top -> 0
                    JsonUIScrollRequest.Position.Bottom -> node.children.lastIndex
                    is JsonUIScrollRequest.Position.Key -> index ?: 0
                }
                if (item >= 0) {
                    startHold()
                    // 節の子へは、そのかたまりの見出しの高さと stickyInset だけ手前で止める（貼り付いた見出しの直下に出す。見出しへは
                    // stickyInset だけ。SwiftUI と同じ。仕様 9 節）。
                    val stop = if (position is JsonUIScrollRequest.Position.Key) {
                        stickyInset(item, sticky, lazyState, headerSizes) + insetPx.roundToInt()
                    } else {
                        0
                    }
                    scope.launch {
                        lazyState.jsonUIScrollTo(item, -stop, position == JsonUIScrollRequest.Position.Bottom, animated, echo, pinned = headers)
                        // 先頭へ動かし終えたら、そこが上端（先頭の高さ 0 の子を飛ばした位置）。
                        if (position == JsonUIScrollRequest.Position.Top) top.record()
                    }
                }
            } else {
                // 中身の先頭の側からの位置が、そのままスクロールの量になる。まだ置かれていない子は動かさない。
                // 縦なら stickyInset だけ手前で止める（上に重ねたヘッダーの裏に潜らない）。
                val offset = index?.let {
                    (placed.offset(it, scroll.axis, layoutDirection) ?: return@JsonUIScrollTarget true) - insetPx.roundToInt()
                }
                startHold()
                scope.launch { scrollState.jsonUIScrollTo(position, offset, animated, echo) }
            }
            true
        }
        CompositionLocalProvider(
            LocalJsonUIUnboundedAxes provides scrolling,
            LocalJsonUIScrollingAxes provides LocalJsonUIScrollingAxes.current + scroll.axis,
        ) {
            // 中身（スクロールで動く層）の座標を覚える。子の位置は、中身の中で測る（スクロールの量に依らない）。
            val content = Modifier.onPlaced { placed.content = it }
            if (horizontal) {
                val scrolls = if (bounded) Modifier.horizontalScroll(scrollState).then(content) else Modifier
                val vertical = when (scroll.alignment) {
                    JsonUIAlignment.START -> Alignment.Top
                    JsonUIAlignment.CENTER -> Alignment.CenterVertically
                    JsonUIAlignment.END -> Alignment.Bottom
                }
                Row(scrolls, verticalAlignment = vertical) { ProbedChildren(node, placed, JsonUIChildSlot(null, JsonUIAxis.HORIZONTAL, align), child) }
            } else {
                // 引き伸ばす子があれば、先頭で下へ引っ張った分だけ中身を下げる（端の効果の代わり。仕様 13.9 節）。
                val scrolls = if (bounded) {
                    // ずらす層は中身の座標（onPlaced）より外に置く（引っ張っている間も子の位置の測り値をずらさない）。
                    Modifier.jsonUIScrollEcho(echo).jsonUIScrollPull(pull).verticalScroll(scrollState)
                        .then(pull?.contentModifier ?: Modifier).then(content)
                } else {
                    Modifier
                }
                val horizontalAlign = when (scroll.alignment) {
                    JsonUIAlignment.START -> Alignment.Start
                    JsonUIAlignment.CENTER -> Alignment.CenterHorizontally
                    JsonUIAlignment.END -> Alignment.End
                }
                // 枠の幅いっぱいで受ける（中身が狭くても、インジケータは枠の中央に出る）。
                JsonUIRefreshBox(refresh.takeIf { bounded }, Modifier.fillMaxWidth()) {
                    if (sticky.isNotEmpty()) {
                        // sticky を書いた子があれば、かたまりごとに stickyHeader と items にする（並びは下の Column と同じ。間隔 0・先頭揃え）。
                        // 幅は枠いっぱい（見えている項目だけで幅を決めると、スクロールのたびに変わる。SwiftUI の frame(maxWidth: .infinity) と同じ）。
                        val childSlot = JsonUIChildSlot(null, JsonUIAxis.VERTICAL, align)
                        val lazy = Modifier.fillMaxWidth().jsonUIScrollEcho(echo).jsonUIScrollPull(pull).then(pull?.contentModifier ?: Modifier)
                        LazyColumn(lazy, state = lazyState, horizontalAlignment = horizontalAlign) {
                            sticky.forEach { section ->
                                section.header?.let { header ->
                                    stickyHeader(key = header) {
                                        // stickyInset の所に貼り付ける（描く位置だけをずらし、並びの後の子より手前に描く）。
                                        Box(
                                            Modifier.zIndex(1f).graphicsLayer {
                                                translationY = lazyState.stickyShift(header, headers, insetPx)
                                            },
                                        ) { child(header, childSlot) }
                                    }
                                }
                                items(section.rows, key = { it }, contentType = { node.children[it].type }) { index -> effectChild(index, childSlot) }
                            }
                        }
                    } else {
                        // 引っ張って更新の箱は枠の幅いっぱいなので、そのときは中身も幅いっぱいにして揃えを枠の中で効かせる
                        // （無いときは外の BoxWithConstraints の揃えが効く。子の位置は中身の中で測るので、scrollTo には響かない）。
                        val wide = if (refresh != null && bounded) Modifier.fillMaxWidth() else Modifier
                        Column(wide.then(scrolls), horizontalAlignment = horizontalAlign) {
                            ProbedChildren(node, placed, JsonUIChildSlot(null, JsonUIAxis.VERTICAL, align), effectChild)
                        }
                    }
                }
            }
        }
    }
}

/** `scroll` の子を順に描き、`scrollTo` の `key` で動かせるよう、子ごとに外枠の座標を [placed] に書かせる。 */
@Composable
private fun ProbedChildren(
    node: JsonUINode,
    placed: JsonUIScrollChildren,
    slot: JsonUIChildSlot,
    child: @Composable (Int, JsonUIChildSlot) -> Unit,
) {
    node.children.forEachIndexed { index, childNode ->
        key(index) {
            val probe = remember(childNode, placed) { JsonUIScrollChildProbe(childNode, index, placed) }
            CompositionLocalProvider(LocalJsonUIScrollChildProbe provides probe) { child(index, slot) }
        }
    }
}
