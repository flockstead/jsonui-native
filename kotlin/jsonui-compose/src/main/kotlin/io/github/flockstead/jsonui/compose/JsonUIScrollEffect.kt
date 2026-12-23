package io.github.flockstead.jsonui.compose

import android.provider.Settings
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollDispatcher
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Velocity
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.document.JsonUIScrollEffect
import kotlinx.coroutines.Job
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/**
 * 自分でスクロールする縦の `scroll` の、`scrollEffect`（仕様 13.9 節）を掛ける段取り。
 *
 * [scrolled] は [index] 番目の子の、中身が子の上端を越えて上へ送られた長さ（px。置かれていなければ `null`）を、描く段で読む
 * （スクロールの状態を読むので、スクロールのたびに描き直す。組み立て直しは起こさない）。[stretchIndex] は引き伸ばす子
 * （[JsonUIScrollEffect.stretchIndex]）、[pull] はその引っ張り。
 */
internal class JsonUIScrollEffectHost(
    val scrolled: (index: Int) -> Float?,
    val stretchIndex: Int?,
    val pull: JsonUIScrollPull?,
    val reduceMotion: Boolean,
)

/** `scroll` のすぐ中の子 [child]（[index] 番目）に、[host] の効果を掛ける印。孫には掛けない（[child] と同じノードだけ）。 */
internal class JsonUIScrollEffectSlot(val child: JsonUINode, val index: Int, val host: JsonUIScrollEffectHost)

internal val LocalJsonUIScrollEffectSlot = compositionLocalOf<JsonUIScrollEffectSlot?> { null }

/**
 * [node] が [slot] の子で効果があれば、倍率・ずれ・不透明度を描く段で掛ける（仕様 13.9 節）。拡大は下の辺の中央を中心にし、
 * ずらしは拡大の後（graphicsLayer は拡大の後に動かす）。並びは変えない。測る枠（scrollTo の印）はこれより外に付ける。
 */
internal fun Modifier.jsonUIScrollEffect(slot: JsonUIScrollEffectSlot?, node: JsonUINode): Modifier {
    if (slot == null || slot.child !== node) return this
    val effect = JsonUIScrollEffect.of(node) ?: return this
    val host = slot.host
    return graphicsLayer {
        val pulled = if (slot.index == host.stretchIndex) host.pull?.distance ?: 0f else 0f
        val t = effect.transform(
            scrolled = host.scrolled(slot.index)?.toDouble() ?: 0.0,
            pulled = pulled.toDouble(),
            height = size.height.toDouble(),
            reduceMotion = host.reduceMotion,
        )
        scaleX = t.scale.toFloat()
        scaleY = t.scale.toFloat()
        transformOrigin = TransformOrigin(0.5f, 1f)
        translationY = t.translateY.toFloat()
        alpha = t.opacity.toFloat()
    }
}

/**
 * 引き伸ばす子のある `scroll` で、先頭より手前へ引っ張った長さ（px）。Android の端の効果は中身を伸ばすだけで動かさないので、
 * 代わりに中身を下へずらす（iOS の跳ね返りと同じく、指の動きの半分だけ。仕様 13.9 節）。離すと元へ戻す。
 *
 * [resistance] は指の動きに掛ける割合。ずらす層がスクロールの受け手ごと動く（LazyColumn の道）ときは、層が下がった分だけ
 * 指の動きが小さく測られる（指 Δ に対して層の中では Δ − d）ので、1 を渡すと d = Δ/2 になる。受け手の内側だけを動かすときは 0.5。
 */
internal class JsonUIScrollPull(private val resistance: Float) {
    /** 今の引っ張りの長さ（px。0 以上）。描く段で読む。 */
    var distance by mutableFloatStateOf(0f)
        private set

    /** 離して元へ戻している動き。また触ったら止める。 */
    private var release: Job? = null

    /** 外側（画面のバーなど）へ先に渡すための送り手。 */
    val dispatcher = NestedScrollDispatcher()

    /** 中身の層に付ける。引っ張った分だけ下へずらす。 */
    val contentModifier: Modifier = Modifier.graphicsLayer { translationY = distance }

    /** スクロールの外側に付ける。先頭で下へ引っ張った残りを受け取り（端の効果に渡さない）、上へ戻すときは先に縮める。 */
    val connection = object : NestedScrollConnection {
        override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
            if (source != NestedScrollSource.UserInput) return Offset.Zero
            // 戻している途中で掴み直したら、戻す動きを止めて指に任せる。
            release?.cancel()
            // 引っ張っている間に上へ戻す指の動きは、スクロールより先に引っ張りを縮めるのに使う。
            if (available.y >= 0 || distance <= 0f) return Offset.Zero
            val before = distance
            distance = (before + available.y * resistance).coerceAtLeast(0f)
            return Offset(0f, (distance - before) / resistance)
        }

        override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
            if (source != NestedScrollSource.UserInput) return Offset.Zero
            release?.cancel()
            // 先頭でスクロールしきれなかった下向きの指の動きは、先に外側へ渡し（縮んだ大きなタイトルを広げるなど）、
            // 外側が取らなかった分だけを引っ張りにする（端の効果に行くはずだった分）。
            if (available.y <= 0) return Offset.Zero
            val parent = dispatcher.dispatchPostScroll(consumed, available, source)
            val left = available.y - parent.y
            if (left > 0) distance += left * resistance
            return Offset(parent.x, available.y)
        }

        override suspend fun onPreFling(available: Velocity): Velocity {
            if (distance <= 0f) return Velocity.Zero
            // 離したら元へ戻す（引っ張っている間の勢いはスクロールに渡さない）。また触ったら止まる（onPreScroll・onPostScroll）。
            coroutineScope {
                release?.cancel()
                val job = launch { Animatable(distance).animateTo(0f, tween(RELEASE_MILLIS)) { distance = value } }
                release = job
                job.join()
            }
            return available
        }
    }

    private companion object {
        /** 離して元へ戻す長さ（ミリ秒）。 */
        const val RELEASE_MILLIS = 300
    }
}

/** 引き伸ばす子があれば、引っ張りを作る（無ければ `null`）。[lazy] はずらす層がスクロールの受け手ごと動くか（[JsonUIScrollPull]）。 */
@Composable
internal fun rememberJsonUIScrollPull(enabled: Boolean, lazy: Boolean): JsonUIScrollPull? =
    remember(enabled, lazy) { if (enabled) JsonUIScrollPull(if (lazy) 1f else 0.5f) else null }

/** [pull] があれば、スクロールの外側にその受け手を付ける。 */
internal fun Modifier.jsonUIScrollPull(pull: JsonUIScrollPull?): Modifier =
    if (pull != null) nestedScroll(pull.connection, pull.dispatcher) else this

/** 端末の「アニメーションを削除」（アニメーションの長さの倍率が 0）。skeleton・confetti と同じ読み方。 */
@Composable
internal fun jsonUIReduceMotion(): Boolean {
    val context = LocalContext.current
    return remember(context) {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }
}
