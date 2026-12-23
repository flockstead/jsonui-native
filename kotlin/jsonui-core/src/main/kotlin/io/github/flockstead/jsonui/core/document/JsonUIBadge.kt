package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonNumberFormat
import io.github.flockstead.jsonui.core.JsonValue

/**
 * バッジの値を描く文字にする決まり（タブの `badge`・ナビゲーションバーのボタンの `badge` で同じ。仕様 18 節・1.4 節）。
 * Swift の `JsonUIBadge` と同じ。
 */
internal object JsonUIBadge {
    /** 配列・オブジェクトのバッジの報告の文言（タブとボタンで同じ）。 */
    const val MESSAGE: String = "badge must be a number, string or bool"

    /**
     * 評価したバッジの値を描く文字にします。`null` は出さない、空文字は印（点）だけ。
     *
     * `null`・`false`・空文字・1 未満の数・整数でない数・有限でない数は出さない。`true` は印だけ。1 以上の整数は数字
     * （99 を超えたら `99+`）、文字列はそのまま。配列・オブジェクトは [invalid] を呼んで出さない（報告は呼ぶ側が決める）。
     */
    fun text(value: JsonValue, invalid: () -> Unit): String? =
        when (value) {
            JsonValue.Null -> {
                null
            }

            is JsonValue.Bool -> {
                if (value.value) "" else null
            }

            is JsonValue.Number -> {
                val n = value.value
                if (n.isFinite() && n >= 1 && n % 1.0 == 0.0) (if (n > 99) "99+" else JsonNumberFormat.canonical(n)) else null
            }

            is JsonValue.Str -> {
                value.value.ifEmpty { null }
            }

            is JsonValue.Array, is JsonValue.Object -> {
                invalid()
                null
            }
        }
}
