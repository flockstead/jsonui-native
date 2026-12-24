package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.rememberUpdatedState
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiEndReachedGate
import io.github.flockstead.sdui.core.document.SduiNode

/**
 * 一覧の末尾に近づいたとき（`onEndReached`）・先頭に近づいたとき（`onStartReached`。仕様 14.1 節）の処理。
 * 項目が描かれた・消えたことをモデルに伝え、実行するかはコアの [SduiEndReachedGate] が決める。
 */
internal class SduiEndReached(
    private val threshold: Int,
    private val edge: SduiEndReachedGate.Edge,
    private val event: String,
    private val location: String,
    private val gateKey: String,
    private val locals: Map<String, JsonValue>,
    private val node: SduiNode,
    private val context: SduiRenderContext,
) {
    fun appeared(index: Int, count: Int) {
        val list = node.events[event] ?: return
        context.model.itemAppeared(index, count, threshold, edge, list, location, gateKey, locals, context.runner)
    }

    fun disappeared(index: Int, count: Int) {
        context.model.itemDisappeared(index, count, gateKey)
    }
}

/**
 * [node] の `onEndReached`（[edge] が [SduiEndReachedGate.Edge.START] なら `onStartReached`）の処理。列が無ければ `null`。
 * `props.endThreshold`（`startThreshold`）を読む（読めなければ報告して既定の 5）。
 */
internal fun endReachedAction(
    node: SduiNode,
    props: Map<String, JsonValue>,
    propsLocation: String,
    location: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    edge: SduiEndReachedGate.Edge = SduiEndReachedGate.Edge.END,
): SduiEndReached? {
    val event = if (edge == SduiEndReachedGate.Edge.END) "onEndReached" else "onStartReached"
    val list = node.events[event] ?: return null
    if (list.isEmpty) return null
    val threshold = SduiEndReachedGate.threshold(props, propsLocation, context.report, edge)
    return SduiEndReached(threshold, edge, event, "$location.$event", gateKey(location, itemKeys, event), locals, node, context)
}

/**
 * 遅延描画の項目が描かれた（コンポジションに入った）・消えた（出た）ことを [endReached] に伝える。
 * 項目の数が変わったら、描かれたものとして伝え直す（続きを足したあとに、見えている末尾の項目でまた判定する）。
 */
@Composable
internal fun SduiEndReachedEffect(endReached: SduiEndReached, index: Int, count: Int) {
    if (LocalSduiMeasureOnly.current) return
    val current = rememberUpdatedState(endReached)
    DisposableEffect(index, count) {
        // 伝えた先（ゲートのキー）に消えたことも伝えるので、始めたときの値を取っておく。
        val captured = current.value
        captured.appeared(index, count)
        // 前に項目を足したときは添字も数も変わって作り直す。消すのは始めたときの添字と数で（先頭の判定は末尾から数える）。
        onDispose { captured.disappeared(index, count) }
    }
}
