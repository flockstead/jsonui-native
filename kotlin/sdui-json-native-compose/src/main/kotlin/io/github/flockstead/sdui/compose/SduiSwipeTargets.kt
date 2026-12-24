package io.github.flockstead.sdui.compose

import androidx.compose.runtime.withFrameNanos
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.component.SduiSwipeDirection
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

/**
 * 画面の中で `swipeCard`（仕様 14.4 節）が払える、重ねたカード（`swipeCards`）。出ている間 `id` で入る。
 * 画面のモデル（[SduiScreenModel]）が持つ。Swift の `SduiSwipeTargets` と同じ。
 *
 * - 同じ `id` のものが 2 つ以上出ていれば、後に出たものを払う（[SduiScrollTargets] と同じ）。
 * - 次の描画を待ってから払う（同じ列の前の `setState` で戻したカードも払えるように）。
 * - 飛ばし始めたら `Handled`。カードが無い・残りが無い・飛ばしている途中・画面が見えていないなら `NotHandled`。
 * - どのメソッドもメインスレッドから呼ぶ。
 */
internal class SduiSwipeTargets {
    /** 飛ばし始めたら `true`。 */
    fun interface Swiper {
        fun swipe(direction: SduiSwipeDirection): Boolean
    }

    private class Entry(val token: Any, val swiper: Swiper)

    private val entries = mutableMapOf<String, MutableList<Entry>>()

    /** 見えている画面の、描画の時計を持つ scope（`SduiView` が入れる）。描いていない・選んでいないタブの画面なら `null`。 */
    var frames: CoroutineScope? = null

    /** [id] の重ねたカードが出た。いちばん後に出たものにする。 */
    fun register(id: String, token: Any, swiper: Swiper) {
        val list = entries.getOrPut(id) { mutableListOf() }
        list.removeAll { it.token === token }
        list += Entry(token, swiper)
    }

    /** [id] の重ねたカードが消えた。ほかのもの（[token] が違う）は残す。 */
    fun unregister(id: String, token: Any) {
        val list = entries[id] ?: return
        list.removeAll { it.token === token }
        if (list.isEmpty()) entries.remove(id)
    }

    /** 次の描画が済むまで待ってから、今出ている [target] のいちばん上のカードを [direction] へ飛ばす。 */
    suspend fun swipe(target: String, direction: SduiSwipeDirection): SduiActionResult {
        val frames = frames ?: return SduiActionResult.NotHandled
        val started = frames.async {
            withFrameNanos { }
            withFrameNanos { }
            entries[target]?.lastOrNull()?.swiper?.swipe(direction) == true
        }
        val ok = try {
            started.await()
        } catch (e: CancellationException) {
            started.cancel()
            currentCoroutineContext().ensureActive()
            false
        }
        return if (ok) SduiActionResult.Handled() else SduiActionResult.NotHandled
    }
}
