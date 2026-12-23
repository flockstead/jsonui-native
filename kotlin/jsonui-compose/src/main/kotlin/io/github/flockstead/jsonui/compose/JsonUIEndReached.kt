package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.rememberUpdatedState
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIEndReachedGate
import io.github.flockstead.jsonui.core.document.JsonUINode

/**
 * 一覧の末尾に近づいたとき（`onEndReached`）・先頭に近づいたとき（`onStartReached`。仕様 14.1 節）の処理。
 * 項目が描かれた・消えたことをモデルに伝え、実行するかはコアの [JsonUIEndReachedGate] が決める。
 */
internal class JsonUIEndReached(
    private val threshold: Int,
    private val edge: JsonUIEndReachedGate.Edge,
    private val event: String,
    private val location: String,
    private val gateKey: String,
    private val locals: Map<String, JsonValue>,
    private val node: JsonUINode,
    private val context: JsonUIRenderContext,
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
 * [node] の `onEndReached`（[edge] が [JsonUIEndReachedGate.Edge.START] なら `onStartReached`）の処理。列が無ければ `null`。
 * `props.endThreshold`（`startThreshold`）を読む（読めなければ報告して既定の 5）。
 */
internal fun endReachedAction(
    node: JsonUINode,
    props: Map<String, JsonValue>,
    propsLocation: String,
    location: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: JsonUIRenderContext,
    edge: JsonUIEndReachedGate.Edge = JsonUIEndReachedGate.Edge.END,
): JsonUIEndReached? {
    val event = if (edge == JsonUIEndReachedGate.Edge.END) "onEndReached" else "onStartReached"
    val list = node.events[event] ?: return null
    if (list.isEmpty) return null
    val threshold = JsonUIEndReachedGate.threshold(props, propsLocation, context.report, edge)
    return JsonUIEndReached(threshold, edge, event, "$location.$event", gateKey(location, itemKeys, event), locals, node, context)
}

/**
 * 遅延描画の項目が描かれた（コンポジションに入った）・消えた（出た）ことを [endReached] に伝える。
 * 項目の数が変わったら、描かれたものとして伝え直す（続きを足したあとに、見えている末尾の項目でまた判定する）。
 */
@Composable
internal fun JsonUIEndReachedEffect(endReached: JsonUIEndReached, index: Int, count: Int) {
    val current = rememberUpdatedState(endReached)
    DisposableEffect(index, count) {
        // 伝えた先（ゲートのキー）に消えたことも伝えるので、始めたときの値を取っておく。
        val captured = current.value
        captured.appeared(index, count)
        // 前に項目を足したときは添字も数も変わって作り直す。消すのは始めたときの添字と数で（先頭の判定は末尾から数える）。
        onDispose { captured.disappeared(index, count) }
    }
}
