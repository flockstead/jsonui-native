package io.github.flockstead.jsonui.compose

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIRefreshRule
import io.github.flockstead.jsonui.core.component.JsonUIAxis
import io.github.flockstead.jsonui.core.document.JsonUINode
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/** 引っ張って更新（`onRefresh`。仕様 14.1 節）の処理。終わるまでインジケータを出す。 */
internal fun interface JsonUIRefresh {
    suspend fun run()
}

/**
 * [node] の `onRefresh` の処理。列が無ければ `null`（引っ張れない）。縦にスクロールするものだけが引っ張れる。
 * 横の `list`・`scroll` に書いたら無視して報告する（SwiftUI と同じ）。
 */
internal fun refreshAction(
    node: JsonUINode,
    axis: JsonUIAxis,
    location: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: JsonUIRenderContext,
): JsonUIRefresh? {
    when (JsonUIRefreshRule.of(node.events, axis)) {
        JsonUIRefreshRule.NONE -> return null
        JsonUIRefreshRule.IGNORED_HORIZONTAL -> {
            context.report?.invoke(
                JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, "$location.onRefresh", "onRefresh works only on a vertical list, grid or scroll; ignored"),
            )
            return null
        }
        JsonUIRefreshRule.ENABLED -> Unit
    }
    val list = node.events["onRefresh"] ?: return null
    val key = gateKey(location, itemKeys, "onRefresh")
    return JsonUIRefresh { context.model.refresh(list, "$location.onRefresh", key, locals, context.runner) }
}

/**
 * [refresh] があれば、[content]（縦にスクロールするもの）を上から引っ張れるようにする。[refresh] が無ければ [content] だけ。
 *
 * レンダラを Material に依存させないため（`jsonui-compose` は foundation までにする）、Material 3 の `PullToRefreshBox` を使わず、
 * 入れ子のスクロール（nestedScroll）で同じ動きを組む: 先頭で下へ引くと、引いた量の半分だけ丸いインジケータが上から下りてくる。
 * [REFRESH_TRIGGER] を超えて離すと処理を始め、終わるまでインジケータを回し続ける。届かずに離すと戻す。中身は動かさない。
 * 出ている間にもう一度引っ張っても、新しく始めない（列の連打の扱いはゲートが決める）。
 */
@Composable
internal fun JsonUIRefreshBox(refresh: JsonUIRefresh?, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    if (refresh == null) {
        content()
        return
    }
    val scope = rememberCoroutineScope()
    val current by rememberUpdatedState(refresh)
    var refreshing by remember { mutableStateOf(false) }
    // インジケータが下りてきた量（px）。
    var pull by remember { mutableFloatStateOf(0f) }
    val density = LocalDensity.current
    val trigger = with(density) { REFRESH_TRIGGER.toPx() }
    val resting = with(density) { REFRESH_RESTING.toPx() }
    val connection = remember(trigger, resting) {
        object : NestedScrollConnection {
            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                // 下ろしかけたインジケータを上へ戻す動きは、中身より先に受ける。
                if (source != NestedScrollSource.UserInput || refreshing || available.y >= 0f || pull <= 0f) return Offset.Zero
                val next = (pull + available.y).coerceAtLeast(0f)
                val used = next - pull
                pull = next
                return Offset(0f, used)
            }

            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
                // 中身が先頭で使い切れなかった下向きの動きだけを受ける。
                if (source != NestedScrollSource.UserInput || refreshing || available.y <= 0f) return Offset.Zero
                pull = (pull + available.y * PULL_RESISTANCE).coerceAtMost(trigger * MAX_PULL_RATIO)
                return Offset(0f, available.y)
            }

            override suspend fun onPreFling(available: Velocity): Velocity {
                if (refreshing || pull <= 0f) return Velocity.Zero
                if (pull >= trigger) {
                    refreshing = true
                    scope.launch {
                        try {
                            current.run()
                        } finally {
                            refreshing = false
                            animate(pull, 0f) { value, _ -> pull = value }
                        }
                    }
                    animate(pull, resting) { value, _ -> pull = value }
                } else {
                    animate(pull, 0f) { value, _ -> pull = value }
                }
                return available
            }
        }
    }
    Box(modifier.nestedScroll(connection).clipToBounds()) {
        content()
        if (pull > 0f || refreshing) RefreshIndicator(pull, trigger, refreshing, Modifier.align(Alignment.TopCenter))
    }
}

/** 白い丸に弧を描いたインジケータ。引いている間は引いた量に応じて弧が伸び、処理中は回る。 */
@Composable
private fun RefreshIndicator(pull: Float, trigger: Float, refreshing: Boolean, modifier: Modifier) {
    val color = jsonUIAccent() ?: REFRESH_COLOR
    val size = REFRESH_INDICATOR_SIZE
    val sizePx = with(LocalDensity.current) { size.toPx() }
    val rotation = if (refreshing) {
        val transition = rememberInfiniteTransition(label = "refresh")
        transition.animateFloat(0f, 360f, infiniteRepeatable(tween(900, easing = LinearEasing), RepeatMode.Restart), label = "spin").value
    } else {
        pull / trigger * 270f
    }
    val sweep = if (refreshing) 270f else (pull / trigger).coerceIn(0f, 1f) * 270f
    Box(
        modifier
            .offset { IntOffset(0, (pull - sizePx).roundToInt()) }
            .testTag(REFRESH_INDICATOR_TAG)
            .size(size)
            .shadow(4.dp, CircleShape)
            .background(Color.White, CircleShape),
    ) {
        Canvas(Modifier.size(size).rotate(rotation)) {
            val stroke = 3.dp.toPx()
            val inset = 10.dp.toPx()
            drawArc(
                color = color,
                startAngle = -90f,
                sweepAngle = sweep,
                useCenter = false,
                topLeft = Offset(inset, inset),
                size = Size(this.size.width - inset * 2, this.size.height - inset * 2),
                style = Stroke(stroke, cap = StrokeCap.Round),
            )
        }
    }
}

/** インジケータのテスト用の印（出ている間だけ木にある。テストが、出た・消えたを見る）。 */
internal const val REFRESH_INDICATOR_TAG = "jsonui-refresh-indicator"

/** ここまで引いて離すと始める。 */
private val REFRESH_TRIGGER = 80.dp

/** 処理中にインジケータを置く深さ。 */
private val REFRESH_RESTING = 64.dp
private val REFRESH_INDICATOR_SIZE = 40.dp

/** 指の動きのうち、インジケータが下りる割合。 */
private const val PULL_RESISTANCE = 0.5f

/** 引ける量の上限（[REFRESH_TRIGGER] の倍数）。 */
private const val MAX_PULL_RATIO = 1.5f

/** 弧の色（Material 3 の既定の primary に近い色。テーマの色は持ち込まない）。 */
private val REFRESH_COLOR = Color(0xFF6750A4)
