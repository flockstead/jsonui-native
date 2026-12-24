package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalFocusManager
import io.github.flockstead.sdui.core.action.SduiFocusRegistry
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

/**
 * 画面の `textField` のフォーカスを、ノードの `id` で移す（`focus` アクション。仕様 9 節）。画面ごとに 1 つ持つ。Swift の
 * `SduiFocusTargets` と同じ。欄は描いたときに [register] し、消えたときに [unregister] する。`id` の無い欄・`template` の中の欄も、
 * フォーカスを外すために `id` なしで載せる（`id` では選べない）。どの欄を選ぶかはコアの [SduiFocusRegistry] が決める。
 * メインスレッドから使う。
 */
internal class SduiFocusTargets {
    /** 載せた欄 1 つ。 */
    class Field(val requester: FocusRequester, val clear: () -> Unit) {
        /** 今フォーカスを持っているか。 */
        var focused: Boolean = false

        /** フォーカスを受けられるか（`disabled`・`bind` の無い欄は受けない）。 */
        var enabled: Boolean = true
    }

    private class Entry(val field: Field, val registryToken: Int?)

    /**
     * 描いている画面の、描画の時計を持つスコープ（`SduiView` が描いている間だけ入れる。`SduiScrollTargets.frames` と同じ）。
     * 列は画面より長く生きる（回転の後も続く）ので、時計を列に持たせず、待つのはこの中で行う。
     */
    var frames: CoroutineScope? = null

    private val registry = SduiFocusRegistry()
    private var next = 1
    private val entries = LinkedHashMap<Int, Entry>()

    /** 表の番号 → この中の番号。 */
    private val byRegistryToken = HashMap<Int, Int>()

    /** 欄を載せる。返した番号で、消えたときに [unregister] を呼ぶ。[id] が `null` の欄は、外すときにだけ見る。 */
    fun register(id: String?, field: Field): Int {
        val token = next++
        val registryToken = id?.let { registry.register(it) }
        entries[token] = Entry(field, registryToken)
        if (registryToken != null) byRegistryToken[registryToken] = token
        return token
    }

    fun unregister(token: Int) {
        val entry = entries.remove(token) ?: return
        entry.registryToken?.let {
            registry.unregister(it)
            byRegistryToken.remove(it)
        }
    }

    /**
     * [id] の欄にフォーカスを移す（`null` なら、この画面の欄からフォーカスを外す）。移せたら（外せたら）`true`。
     *
     * 同じ列の前の `setState` で出した・使えるようにした欄にも移せるよう、次の描画を待ってから引く（見つからなければ数フレームだけ
     * 待ち直す）。欄が無い・2 つ以上ある・使えない（`disabled`）・移せなかったときは `false`。待つのは [frames] の中で行い、
     * 画面が描かれていない・待っている間に画面が消えた（[frames] が終わった）ときも `false`（止まった時計を待ち続けない）。
     * 列そのものが取り消されたら、そのまま取り消す。
     */
    suspend fun focus(id: String?): Boolean {
        val frames = frames ?: return false
        val moved = frames.async {
            repeat(FRAMES) {
                withFrameNanos { }
                if (move(id)) return@async true
            }
            false
        }
        return try {
            moved.await()
        } catch (e: CancellationException) {
            // 列が取り消されたなら、待っている分も止めて取り消す。画面が消えただけなら、移す先が無い。
            moved.cancel()
            currentCoroutineContext().ensureActive()
            false
        }
    }

    /** 今の欄で、1 回だけ移す（外す）。 */
    private fun move(id: String?): Boolean {
        if (id == null) {
            entries.values.firstOrNull { it.field.focused }?.field?.clear?.invoke()
            return true
        }
        val target = registry.target(id) as? SduiFocusRegistry.Target.Field ?: return false
        val field = byRegistryToken[target.token]?.let { entries[it] }?.field?.takeIf { it.enabled } ?: return false
        if (field.focused) return true
        // 欄を載せるのは描いた後（DisposableEffect）なので、requester はもう欄に付いている。
        return field.requester.requestFocus(FocusDirection.Enter)
    }

    private companion object {
        /** 待つフレームの数。 */
        const val FRAMES = 4
    }
}

/** `textField` が、どの画面の [SduiFocusTargets] に自分を載せるか。[id] は `id` で選べる欄（ノードに `id` があり、`template` の中でない）だけ持つ。 */
internal data class SduiFocusSlot(val id: String?, val targets: SduiFocusTargets)

/** 欄を [slot] の画面に載せ、その欄に付ける Modifier を返す。[enabled] は欄がフォーカスを受けられるか。 */
@Composable
internal fun Modifier.sduiFocusTarget(slot: SduiFocusSlot, enabled: Boolean): Modifier {
    if (LocalSduiMeasureOnly.current) return this
    val focusManager = LocalFocusManager.current
    val latestManager by rememberUpdatedState(focusManager)
    val field = remember(slot.targets) { SduiFocusTargets.Field(FocusRequester()) { latestManager.clearFocus() } }
    SideEffect { field.enabled = enabled }
    DisposableEffect(slot, field) {
        field.enabled = enabled
        val token = slot.targets.register(slot.id, field)
        onDispose { slot.targets.unregister(token) }
    }
    return focusRequester(field.requester).onFocusChanged { field.focused = it.isFocused }
}
