package io.github.flockstead.jsonui.core.action

import io.github.flockstead.jsonui.core.document.JsonUIActionList
import io.github.flockstead.jsonui.core.document.JsonUIConcurrency

/**
 * 同じイベントが続けて来たときに、アクション列の実行をどうするかを決めます（`concurrency`・`debounceMs`）。
 *
 * 時刻を受け取って指示を返すだけの型で、タイマーもコルーチンも持ちません。レンダラはイベントが来たら [trigger]、
 * 実行が終わったら [finished]、予約した時刻になったら [tick] を呼び、返った指示どおりに実行を始める・取り消す・
 * タイマーを予約します。決まりは `docs/spec/schema-v1.md` の 10 節と、共有の表 `schema/samples/events/` にあります。
 *
 * - 時刻は単調な時計（`SystemClock.uptimeMillis()` など）のミリ秒で、[trigger] と [tick] に同じ時計を使ってください。
 * - 状態を持つので、イベントごとに 1 つを持ち続けてください。メインスレッドから呼びます。
 * - 画面の JSON が差し替わって設定が変わったら、前のゲートで実行中のものを取り消してから作り直してください。
 */
public class JsonUIEventGate(
    public val concurrency: JsonUIConcurrency = JsonUIConcurrency.DROP,
    debounceMs: Int? = null,
) {
    /** アクション列に書かれた設定で作ります。 */
    public constructor(list: JsonUIActionList) : this(list.concurrency, list.debounceMs)

    /** 0 以下なら debounce しない。 */
    public val debounceMs: Int = maxOf(debounceMs ?: 0, 0)

    /** レンダラへの指示。 */
    public sealed interface Effect {
        /** 番号 [id] の実行を始める。 */
        public data class Start(val id: Long) : Effect

        /** 番号 [id] の実行を取り消す。 */
        public data class Cancel(val id: Long) : Effect

        /** この時刻（ミリ秒）に [tick] を呼ぶ。前に予約したものは捨ててよい（呼ばれても何もしない）。 */
        public data class Schedule(val at: Long) : Effect
    }

    private var running: Long? = null
    private var deadline: Long? = null
    private var lastId = 0L

    /**
     * 実行中の列か、debounce で待っているイベントがあるか。引っ張って更新（`onRefresh`）のインジケータを
     * 出し続けるかの判定に使う（仕様 14.1 節）。
     */
    public val isBusy: Boolean get() = running != null || deadline != null

    /**
     * 直前の [trigger]・[tick] で、前の列がまだ走っていたので入力を捨てたか（`concurrency` が `drop`）。
     * `debounceMs` があると捨てるのは期限の [tick] なので、`onEndReached` の見直し（仕様 14.1 節）はこれで見分ける。
     * [finished] では変わらない。
     */
    public var droppedLast: Boolean = false
        private set

    /** イベントが来た。 */
    public fun trigger(now: Long): List<Effect> {
        droppedLast = false
        if (debounceMs > 0) {
            // 時刻はアプリが渡す値なので、足して溢れたら最大値に丸める（Swift とそろえる）。
            val at = if (now > Long.MAX_VALUE - debounceMs) Long.MAX_VALUE else now + debounceMs
            deadline = at
            return listOf(Effect.Schedule(at))
        }
        return fire()
    }

    /**
     * 予約した時刻になった。待っているイベントがあり、その期限を過ぎていれば実行する。
     * 期限より前なら、同じ期限をもう一度予約する（タイマーが早く起きてもイベントを失わない）。
     */
    public fun tick(now: Long): List<Effect> {
        droppedLast = false
        val d = deadline ?: return emptyList()
        if (now < d) return listOf(Effect.Schedule(d))
        deadline = null
        return fire()
    }

    /** 番号 [id] の実行が終わった（成功・失敗・取り消しを問わない）。 */
    public fun finished(id: Long): List<Effect> {
        if (running == id) running = null
        return emptyList()
    }

    private fun fire(): List<Effect> {
        val effects = mutableListOf<Effect>()
        running?.let { current ->
            when (concurrency) {
                JsonUIConcurrency.DROP -> {
                    droppedLast = true
                    return emptyList()
                }
                JsonUIConcurrency.REPLACE -> effects += Effect.Cancel(current)
            }
        }
        lastId++
        running = lastId
        effects += Effect.Start(lastId)
        return effects
    }
}
