package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.PropReader
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.truncate

/** スケルトン（`skeleton`）の形。 */
public enum class JsonUISkeletonShape(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 文字の行の帯（既定）。幅いっぱい、`lines` 行。 */
    TEXT("text"),

    /** 角の丸い箱（画像・カードの代わり）。枠いっぱい。 */
    RECT("rect"),

    /** 丸（アイコン・顔写真の代わり）。枠に収まる大きさ。 */
    CIRCLE("circle"),
}

/** `skeleton` の `props` を読む。`lines` は 1〜20 の整数（`text` 以外では使わないが、読めなければ報告する）。 */
internal fun PropReader.skeleton(): JsonUIComponent.Skeleton {
    val cap = JsonUIComponent.Skeleton.MAX_LINES
    val lines = read("lines", "an integer from 1 to $cap") { v: JsonValue ->
        v.numberValue?.takeIf { it >= 1 && it <= cap && it == truncate(it) }?.toInt()
    }
    return JsonUIComponent.Skeleton(
        shape = choice("shape", JsonUISkeletonShape.entries) { it.rawValue } ?: JsonUISkeletonShape.TEXT,
        lines = lines ?: 1,
        color = color("color"),
    )
}

/** 明滅の不透明度の計算（[JsonUIComponent.Skeleton.pulseOpacity]）。 */
internal fun skeletonPulse(seconds: Double, reduceMotion: Boolean): Double {
    if (reduceMotion || !seconds.isFinite()) return 1.0
    val period = JsonUIComponent.Skeleton.PULSE_PERIOD
    val phase = (seconds % period) / period
    val middle = (1 + JsonUIComponent.Skeleton.PULSE_MIN_OPACITY) / 2
    return middle + (1 - middle) * cos(2 * PI * phase)
}

/** 既定の塗りの色（`#78788033`）。 */
internal val SKELETON_DEFAULT_COLOR: JsonUIColor = JsonUIColor(0x78, 0x78, 0x80, 0x33)
