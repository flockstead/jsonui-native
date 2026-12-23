package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import io.github.flockstead.jsonui.core.JsonUIStore
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.data.JsonUIDataScope
import io.github.flockstead.jsonui.core.document.JsonUIExpiry
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.document.JsonUINowClock
import io.github.flockstead.jsonui.core.expression.JsonUIScope

/**
 * 締め切りのイベント（`expiresAt` と `onExpire`。仕様 1.1 節）の見張り。出たときと、締め切りの値か `env.now` が変わったときに
 * 判定し、達していれば `onExpire` を 1 回だけ実行する。締め切りのイベントを持たないノードでは何もしない（SwiftUI の `expiryWatch` と同じ）。
 *
 * 判定はコア（[JsonUIExpiry.decide]）に任せ、印はモデルが項目ごとに覚える（[JsonUIScreenModel.checkExpiry]）。
 * `env.now` を読むノードとして、`env.now` が進むたびに自分だけ描き直すので（[JsonUIRenderContext.refreshing]）、そのたびに判定し直す。
 * [scope] はこのノードを描くスコープ（`env.now` を Store の今の値にしたもの）。
 */
@Composable
internal fun JsonUIExpiryWatch(
    node: JsonUINode,
    location: String,
    itemKeys: List<String>,
    scope: JsonUIScope,
    context: JsonUIRenderContext,
    fire: (String) -> Unit,
) {
    if (!JsonUIExpiry.watches(node)) return
    val binding = node.expiresAt ?: return
    val report = context.report
    val expiresAt = binding.evaluate(scope, report)
    val now = (scope.values[JsonUIStore.ENV_SCOPE] as? JsonValue.Object)?.fields?.get(JsonUINowClock.KEY) ?: JsonValue.Null
    val model = context.model
    val owner = JsonUIDataScope.owner(location, itemKeys)
    val latestFire by rememberUpdatedState(fire)
    // キーは値の equals で比べる（-0 と 0 のように式の `==` では同じでも違うとみなすことがあるが、判定し直すだけで、走るかは印が決める）。
    LaunchedEffect(expiresAt, now) {
        if (model.checkExpiry(owner, expiresAt, now, "$location.${JsonUIExpiry.KEY}", report)) latestFire(JsonUIExpiry.EVENT)
    }
}
