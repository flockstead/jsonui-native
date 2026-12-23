package io.github.flockstead.jsonui.compose

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.data.JsonUIDataScope
import io.github.flockstead.jsonui.core.document.JsonUINode

/** イベントがあれば、その列を実行する（`concurrency`・`debounceMs` はモデルが扱う）。 */
internal fun fireEvent(
    node: JsonUINode,
    event: String,
    location: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: JsonUIRenderContext,
) {
    val list = node.events[event] ?: return
    if (list.isEmpty) return
    context.model.trigger(list, "$location.$event", gateKey(location, itemKeys, event), locals, context.runner)
}

/** `menu` の [index] 番目の項目が選ばれたら、その `onTap` を実行する（ゲートのキーはイベントと同じ作り。Swift と同じ）。 */
internal fun fireMenu(
    node: JsonUINode,
    index: Int,
    location: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: JsonUIRenderContext,
) {
    val list = node.menu.getOrNull(index)?.onTap ?: return
    if (list.isEmpty) return
    val event = "menu.$index.onTap"
    context.model.trigger(list, "$location.$event", gateKey(location, itemKeys, event), locals, context.runner)
}

/** イベントのゲート（`concurrency`・`debounceMs`）を見分けるキー。テンプレートの中では項目ごとに別にする（仕様 10 節）。 */
internal fun gateKey(location: String, itemKeys: List<String>, event: String): String =
    JsonUIDataScope.owner(location, itemKeys) + "#" + event
