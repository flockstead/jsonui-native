package io.github.flockstead.sdui.core.style

import io.github.flockstead.sdui.core.JsonValue

/**
 * 利用者の文字の大きさの設定に、どこまで従うか（仕様 12 節の `textScaling`）。書いたノードと子孫の文字に効く。Swift の
 * `SduiTextScaling` と同じ。
 */
public sealed interface SduiTextScaling {
    /** 設定のとおりに拡大する（`"system"`。既定）。外側のノードの指定を打ち消すのにも使う。 */
    public data object System : SduiTextScaling

    /** 拡大・縮小しない（`"fixed"`）。 */
    public data object Fixed : SduiTextScaling

    /** 標準の大きさの [scale] 倍までは設定に従う（数。1〜[MAX_SCALE]）。 */
    public data class UpTo(val scale: Double) : SduiTextScaling

    public companion object {
        /** `props` のキー。 */
        public const val KEY: String = "textScaling"

        /** 上限の倍率の上限。 */
        public const val MAX_SCALE: Double = 10.0

        /** 評価済みの値を読みます。読めなければ `null`（報告は [SduiStyle.resolve] が出す）。 */
        public fun parse(value: JsonValue?): SduiTextScaling? = when (value) {
            is JsonValue.Str -> when (value.value) {
                "system" -> System
                "fixed" -> Fixed
                else -> null
            }
            is JsonValue.Number -> value.value.takeIf { it >= 1 && it <= MAX_SCALE }?.let { UpTo(it) }
            else -> null
        }
    }
}

/** 枠・`maxLines` に入りきらない文字の切り方（仕様 12 節の `textOverflow`）。Swift の `SduiTextOverflow` と同じ。 */
public enum class SduiTextOverflow(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 最後に見える行の末尾を `…` にする（既定）。 */
    ELLIPSIS("ellipsis"),

    /** `…` を付けず、入る行だけを描く。 */
    CLIP("clip"),
}
