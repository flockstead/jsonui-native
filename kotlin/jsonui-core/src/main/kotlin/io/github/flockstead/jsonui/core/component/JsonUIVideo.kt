package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.style.PropReader

/** `video` の `props` を読む（仕様 13 節）。`url` の読み方は `image` と同じ（キーが無ければ報告、`null` は報告しない）。 */
internal fun PropReader.video(): JsonUIComponent.Video {
    fun url(key: String): String? = read(key, "a non-empty string") { v -> v.stringValue?.takeIf { it.isNotEmpty() } }
    if (!props.containsKey("url")) reportAt("url", "video needs a url")
    val autoplay = bool("autoplay") ?: false
    return JsonUIComponent.Video(
        url = url("url"),
        poster = url("poster"),
        autoplay = autoplay,
        loop = bool("loop") ?: false,
        muted = bool("muted") ?: autoplay,
        controls = bool("controls") ?: true,
        contentMode = choice("contentMode", JsonUIContentMode.entries) { it.rawValue } ?: JsonUIContentMode.FIT,
        alt = read("alt", "a string") { it.stringValue }?.takeIf { it.isNotEmpty() },
    )
}

/**
 * 画面の中で、どの動画を再生するか（仕様 13 節「動画の再生」）。同時に再生するのは 1 本だけ。Swift の `JsonUIVideoPlayback` と同じ。
 *
 * レンダラは、動画ごとに画面の中で一意な `id` を付け、見え方・利用者の操作・終わり・画面の表と裏を [Event] で渡し、
 * [next] が返した [playing] の動画だけを再生する（ほかは一時停止）。判定は純粋な遷移で、表は `schema/samples/video/playback.json`。
 *
 * - `id` は正規化せず、コードポイントの並びで比べる（NFC の「が」と NFD の「か + U+3099」は別の動画）。
 * - 自動の再生: `autoplay` の動画のうち、見えている割合が [VISIBLE_THRESHOLD] 以上のものから 1 本選ぶ（割合の大きい順、
 *   同じなら上・書き始め側・`id` のコードポイントの順）。選んだ動画が利用者に止められていれば、何も再生しない。
 * - 自動で再生している動画は、割合が [VISIBLE_THRESHOLD] を下回るまで替えない。利用者が再生した動画は、全く見えなくなる（割合 0）まで止めない。
 * - 利用者が止めた・最後まで再生した（`loop` でない）動画と、利用者が別の動画を再生して止めた動画は、割合が [VISIBLE_THRESHOLD] を
 *   下回るまで自動では再生しない。
 * - 画面が裏に回ると何も再生せず、表に戻ると自動の再生だけを選び直す。
 * - 準備（取得・デコーダ）してよい動画は [prepared]: 少しでも見えている（割合が 0 より大きい）動画と、再生している動画と、
 *   見えなくなった動画のうち新しく見えなくなった [RETAINED_LIMIT] 本まで（戻ってすぐ続きを出せるように）。再生できなかった動画は入れない。
 */
public class JsonUIVideoPlayback private constructor(
    /** 再生する動画の `id`。`null` なら何も再生しない。 */
    public val playing: String?,
    /** [playing] を利用者が再生したか（`false` なら自動の再生。何も再生していなければ `false`）。 */
    public val startedByUser: Boolean,
    /** 自動では再生しない動画の `id`（利用者が止めた・最後まで再生した・別の動画に替えられた）。 */
    private val held: Set<String>,
    /** 画面が表に出ているか。 */
    public val isActive: Boolean,
    private val entries: Map<String, Entry>,
    /** 再生できなかった動画の `id`（描かなくなるまで候補にしない）。 */
    private val failed: Set<String>,
    /** 見えなくなっても準備しておく動画の `id`（見えなくなった順。古いものから手放す）。 */
    private val retained: List<String>,
) {
    /** 空の状態（何も見えておらず、画面は表）。 */
    public constructor() : this(null, false, emptySet(), true, emptyMap(), emptySet(), emptyList())

    /**
     * 準備（取得・デコーダの用意）してよい動画の `id`（`id` のコードポイントの順）。ここに無い動画は、プロバイダが読み込みを
     * 始めず、読み込んだものは手放す（仕様 13 節「動画の再生」。#618）。
     */
    public val prepared: List<String> by lazy {
        val ids = entries.filter { it.value.fraction > 0.0 }.keys + retained + listOfNotNull(playing)
        ids.filter { it !in failed }.distinct().sortedWith { a, b -> compareCodePoints(a, b) }
    }

    /** [id] の動画を準備してよいか（[prepared] に入っているか）。 */
    public fun isPrepared(id: String): Boolean = id !in failed &&
        (playing == id || (entries[id]?.fraction ?: 0.0) > 0.0 || id in retained)

    private data class Entry(val fraction: Double, val top: Double, val leading: Double, val autoplay: Boolean)

    /** レンダラが渡す出来事。 */
    public sealed interface Event {
        /**
         * 動画の見え方が変わった。[fraction] は見えている割合（0〜1。外の値は収める。数でなければ 0）、[top]・[leading] は
         * 画面の中の枠の上端・書き始め側の端（pt / dp。同じ割合の動画の順を決める）。[autoplay] はその動画の `props.autoplay`。
         */
        public data class Visible(val id: String, val fraction: Double, val top: Double, val leading: Double, val autoplay: Boolean) : Event

        /** 利用者が再生の操作で再生した。 */
        public data class Play(val id: String) : Event

        /** 利用者が再生の操作で止めた。 */
        public data class Pause(val id: String) : Event

        /** 最後まで再生した（`loop` の動画は渡さない）。 */
        public data class Ended(val id: String) : Event

        /** 再生できなかった（プロバイダが失敗を知らせた）。描かなくなるまで、自動でも利用者の操作でも再生しない。 */
        public data class Failed(val id: String) : Event

        /** 動画が画面から外れた（描かなくなった）。 */
        public data class Removed(val id: String) : Event

        /** 画面が表に出た（`true`）・裏に回った（`false`）。 */
        public data class Active(val active: Boolean) : Event

        /**
         * 同じコマに届いた出来事のまとめ（ふつうは画面に出た・動いた動画の [Visible]）。中の出来事を順に受け、自動の再生はまとめの
         * 終わりに 1 度だけ選ぶ。同時に現れた動画のうち、届いた順ではなく仕様の順（割合の大きい順、同じなら上から）で選ぶため。空なら何もしない。
         */
        public data class Batch(val events: List<Event>) : Event
    }

    /** 出来事を 1 つ受けた後の状態を返します。 */
    public fun next(event: Event): JsonUIVideoPlayback = applied(event).picked()

    /** 出来事を受けた後の状態（自動の再生はまだ選ばない）。 */
    private fun applied(event: Event): JsonUIVideoPlayback {
        if (event is Event.Batch) return event.events.fold(this) { s, e -> s.applied(e) }
        var playing = playing
        var byUser = startedByUser
        val held = held.toMutableSet()
        var active = isActive
        val entries = entries.toMutableMap()
        val failed = failed.toMutableSet()
        val retained = retained.toMutableList()
        when (event) {
            is Event.Visible -> {
                val f = if (event.fraction.isFinite()) event.fraction.coerceIn(0.0, 1.0) else 0.0
                val wasShown = (entries[event.id]?.fraction ?: 0.0) > 0.0
                if (f > 0.0) {
                    retained.remove(event.id)
                } else if (wasShown && event.id !in failed) {
                    retained.remove(event.id)
                    retained.add(event.id)
                    while (retained.size > RETAINED_LIMIT) retained.removeAt(0)
                }
                entries[event.id] = Entry(f, event.top.takeIf { it.isFinite() } ?: 0.0, event.leading.takeIf { it.isFinite() } ?: 0.0, event.autoplay)
                if (f < VISIBLE_THRESHOLD) held.remove(event.id)
                if (playing == event.id && (if (byUser) f <= 0.0 else f < VISIBLE_THRESHOLD)) {
                    playing = null
                    byUser = false
                }
            }
            is Event.Play -> {
                if (!active || event.id in failed) return this
                val current = playing
                if (current != null && current != event.id) held.add(current)
                held.remove(event.id)
                playing = event.id
                byUser = true
            }
            is Event.Pause, is Event.Ended -> {
                val id = if (event is Event.Pause) event.id else (event as Event.Ended).id
                if (playing != id) return this
                playing = null
                byUser = false
                held.add(id)
            }
            is Event.Failed -> {
                failed.add(event.id)
                retained.remove(event.id)
                if (playing == event.id) {
                    playing = null
                    byUser = false
                }
            }
            is Event.Removed -> {
                entries.remove(event.id)
                held.remove(event.id)
                failed.remove(event.id)
                retained.remove(event.id)
                if (playing == event.id) {
                    playing = null
                    byUser = false
                }
            }
            is Event.Active -> {
                active = event.active
                if (!active) {
                    playing = null
                    byUser = false
                }
            }
            // まとめは先頭で受けた。
            is Event.Batch -> Unit
        }
        return JsonUIVideoPlayback(playing, byUser, held, active, entries, failed, retained)
    }

    /** 何も再生していなければ、自動で再生する動画を選んだ状態。 */
    private fun picked(): JsonUIVideoPlayback {
        if (!isActive || playing != null) return this
        var best: Map.Entry<String, Entry>? = null
        for (e in entries) {
            if (!e.value.autoplay || e.value.fraction < VISIBLE_THRESHOLD || e.key in failed) continue
            val b = best
            if (b == null || precedes(e.key, e.value, b.key, b.value)) best = e
        }
        val chosen = best
        if (chosen == null || chosen.key in held) return this
        return JsonUIVideoPlayback(chosen.key, false, held, isActive, entries, failed, retained)
    }

    override fun equals(other: Any?): Boolean = other is JsonUIVideoPlayback && other.playing == playing &&
        other.startedByUser == startedByUser && other.held == held && other.isActive == isActive && other.entries == entries &&
        other.failed == failed && other.retained == retained

    override fun hashCode(): Int = listOf(playing, startedByUser, held, isActive, entries, failed, retained).hashCode()

    override fun toString(): String = "JsonUIVideoPlayback(playing=$playing, startedByUser=$startedByUser, isActive=$isActive)"

    /** 窓の座標の四角（pt / dp）。 */
    public data class Rect(val x: Double, val y: Double, val width: Double, val height: Double)

    public companion object {
        /** 自動で再生する、見えている割合（動画の枠の面積のうち、画面に見えている面積の割合）の下限。この値ちょうどは再生する。 */
        public const val VISIBLE_THRESHOLD: Double = 0.5

        /** 見えなくなっても準備しておく動画の数（[prepared]）。 */
        public const val RETAINED_LIMIT: Int = 2

        /**
         * 動画の枠 [frame] と窓 [window]（同じ座標）から、見え方の出来事を作る（表は `schema/samples/video/visibility.json`）。
         * 割合は枠のうち窓に入っている面積の割合（面積が 0 以下、または数でない・無限大の値があれば 0）。`top` は窓の上端から、`leading` は書き始め側の
         * 端から（[rightToLeft] なら窓の右端から枠の右端まで）。
         */
        public fun visible(id: String, frame: Rect, window: Rect, rightToLeft: Boolean, autoplay: Boolean): Event.Visible {
            val area = frame.width * frame.height
            val shownWidth = maxOf(0.0, minOf(frame.x + frame.width, window.x + window.width) - maxOf(frame.x, window.x))
            val shownHeight = maxOf(0.0, minOf(frame.y + frame.height, window.y + window.height) - maxOf(frame.y, window.y))
            // 数でない値があれば 0（min・max の NaN の扱いは Swift と Kotlin で違うので、先に外す）。
            val finite = listOf(frame.x, frame.y, frame.width, frame.height, window.x, window.y, window.width, window.height).all { it.isFinite() }
            val fraction = if (finite && area > 0) minOf(1.0, shownWidth * shownHeight / area) else 0.0
            val leading = if (rightToLeft) (window.x + window.width) - (frame.x + frame.width) else frame.x - window.x
            return Event.Visible(id, fraction, frame.y - window.y, leading, autoplay)
        }

        /** 自動の再生で `a` を `b` より先に選ぶか（割合の大きい順、上・書き始め側・`id` のコードポイントの順）。 */
        private fun precedes(aId: String, a: Entry, bId: String, b: Entry): Boolean = when {
            a.fraction != b.fraction -> a.fraction > b.fraction
            a.top != b.top -> a.top < b.top
            a.leading != b.leading -> a.leading < b.leading
            else -> compareCodePoints(aId, bId) < 0
        }

        private fun compareCodePoints(a: String, b: String): Int {
            val x = a.codePoints().toArray()
            val y = b.codePoints().toArray()
            for (i in 0 until minOf(x.size, y.size)) {
                if (x[i] != y[i]) return x[i].compareTo(y[i])
            }
            return x.size.compareTo(y.size)
        }
    }
}
