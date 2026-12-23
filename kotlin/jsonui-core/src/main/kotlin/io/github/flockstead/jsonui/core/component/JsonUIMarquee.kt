package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.style.PropReader

/** `marquee` の中身が進む向き。書字方向に従う（左から右の画面なら `START` は左）。 */
public enum class JsonUIMarqueeDirection(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 書き始めの端へ向かう（既定）。 */
    START("start"),

    /** 書き終わりの端へ向かう。 */
    END("end"),
}

/** `marquee` の `props`。`speed` は 0 より大きく 1000 以下の数、`direction` は `start` / `end`、`spacing`・`alignment` は `row` と同じ。 */
internal fun PropReader.marquee(): JsonUIComponent.Marquee {
    val cap = JsonUIComponent.Marquee.MAX_SPEED
    val speed = read("speed", "a number greater than 0 and at most ${cap.toInt()}") { v: JsonValue ->
        (v as? JsonValue.Number)?.value?.takeIf { it > 0 && it <= cap }
    }
    return JsonUIComponent.Marquee(
        speed = speed ?: JsonUIComponent.Marquee.DEFAULT_SPEED,
        direction = choice("direction", JsonUIMarqueeDirection.entries) { it.rawValue } ?: JsonUIMarqueeDirection.START,
        spacing = length("spacing") ?: 0.0,
        alignment = choice("alignment", JsonUIAlignment.entries) { it.rawValue } ?: JsonUIAlignment.CENTER,
    )
}

/**
 * 中身の位置（[JsonUIComponent.Marquee.offset]）。1 周は（中身の幅 + 帯の幅）を速さで進む時間。`START` は 0 から中身が先頭の端の外へ
 * 出切るまで進み、出切ったら末尾の端の外から入って 0 に戻る（`END` はその逆）。止めているとき・0 秒以下・幅が 0 以下・数でない値は 0。
 */
internal fun marqueeOffset(m: JsonUIComponent.Marquee, seconds: Double, contentWidth: Double, frameWidth: Double, paused: Boolean): Double {
    val finite = seconds.isFinite() && contentWidth.isFinite() && frameWidth.isFinite()
    if (paused || !finite || seconds <= 0 || contentWidth <= 0 || frameWidth <= 0) return 0.0
    val period = contentWidth + frameWidth
    // Kotlin の `%` は Swift の `truncatingRemainder` と同じ（被除数の符号。ここでは正）。
    val moved = (m.speed * seconds) % period
    return when (m.direction) {
        JsonUIMarqueeDirection.START -> if (moved <= contentWidth) -moved else period - moved
        JsonUIMarqueeDirection.END -> if (moved <= frameWidth) moved else moved - period
    }
}
