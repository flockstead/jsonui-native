package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.document.SduiExpiry
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.document.SduiNowClock
import io.github.flockstead.sdui.core.expression.SduiScope

/**
 * 締め切りのイベント（`expiresAt` と `onExpire`。仕様 1.1 節）の見張り。出たときと、締め切りの値か `env.now` が変わったときに
 * 判定し、達していれば `onExpire` を 1 回だけ実行する。締め切りのイベントを持たないノードでは何もしない（SwiftUI の `expiryWatch` と同じ）。
 *
 * 判定はコア（[SduiExpiry.decide]）に任せ、印はモデルが項目ごとに覚える（[SduiScreenModel.checkExpiry]）。
 * `env.now` を読むノードとして、`env.now` が進むたびに自分だけ描き直すので（[SduiRenderContext.refreshing]）、そのたびに判定し直す。
 * [scope] はこのノードを描くスコープ（`env.now` を Store の今の値にしたもの）。
 */
@Composable
internal fun SduiExpiryWatch(
    node: SduiNode,
    location: String,
    itemKeys: List<String>,
    scope: SduiScope,
    context: SduiRenderContext,
    fire: (String) -> Unit,
) {
    if (!SduiExpiry.watches(node) || LocalSduiMeasureOnly.current) return
    val binding = node.expiresAt ?: return
    val report = context.report
    val expiresAt = binding.evaluate(scope, report)
    val now = (scope.values[SduiStore.ENV_SCOPE] as? JsonValue.Object)?.fields?.get(SduiNowClock.KEY) ?: JsonValue.Null
    val model = context.model
    val owner = SduiDataScope.owner(location, itemKeys)
    val latestFire by rememberUpdatedState(fire)
    // キーは値の equals で比べる（-0 と 0 のように式の `==` では同じでも違うとみなすことがあるが、判定し直すだけで、走るかは印が決める）。
    LaunchedEffect(expiresAt, now) {
        if (model.checkExpiry(owner, expiresAt, now, "$location.${SduiExpiry.KEY}", report)) latestFire(SduiExpiry.EVENT)
    }
}
