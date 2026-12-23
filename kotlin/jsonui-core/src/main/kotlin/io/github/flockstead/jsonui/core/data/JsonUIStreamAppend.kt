package io.github.flockstead.jsonui.core.data

import io.github.flockstead.jsonui.core.JsonValue

/**
 * `mode` が `append` のデータソースが、購読で届いた値を今の値に足す規則（仕様 11.4 節。表は `schema/samples/stream/append.json`。
 * Swift の `JsonUIStreamAppend` と同じ）。
 */
internal object JsonUIStreamAppend {
    /** 足した結果。[problem] は型が合わない・`null` が届いたときの報告の文言（無ければ `null`）。 */
    data class Result(val value: JsonValue, val problem: String?)

    /** [current] に [incoming] を足し、[limit]（項目の数・コードポイントの数）を超えた古い側を捨てる。 */
    fun append(current: JsonValue, incoming: JsonValue, limit: Int): Result {
        if (incoming == JsonValue.Null) return Result(current, "a null value cannot be appended")
        val joined = joined(current, incoming)
        if (joined != null) return Result(trimmed(joined, limit), null)
        // 型が合わない。今の値が null だったとして足し直す（null となら必ず足せる）。
        val fresh = joined(JsonValue.Null, incoming) ?: incoming
        return Result(trimmed(fresh, limit), "cannot append ${kind(incoming)} to ${kind(current)}")
    }

    /** つないだ値。型が合わなければ `null`。 */
    private fun joined(current: JsonValue, incoming: JsonValue): JsonValue? = when (incoming) {
        is JsonValue.Array -> when (current) {
            is JsonValue.Array -> JsonValue.Array(current.items + incoming.items)
            JsonValue.Null -> incoming
            else -> null
        }
        is JsonValue.Str -> when (current) {
            is JsonValue.Str -> JsonValue.Str(current.value + incoming.value)
            JsonValue.Null -> incoming
            is JsonValue.Array -> JsonValue.Array(current.items + incoming)
            else -> null
        }
        else -> when (current) {
            is JsonValue.Array -> JsonValue.Array(current.items + incoming)
            JsonValue.Null -> JsonValue.Array(listOf(incoming))
            else -> null
        }
    }

    private fun trimmed(value: JsonValue, limit: Int): JsonValue = when (value) {
        is JsonValue.Array -> if (value.items.size > limit) JsonValue.Array(value.items.takeLast(maxOf(limit, 0))) else value
        is JsonValue.Str -> JsonValue.Str(trimmedText(value.value, limit))
        else -> value
    }

    /** 最後の [limit] コードポイントを残す。切った先頭が結合文字なら、それも捨てる（文字の途中から始めない）。 */
    private fun trimmedText(text: String, limit: Int): String {
        val count = text.codePointCount(0, text.length)
        if (count <= limit) return text
        var start = text.offsetByCodePoints(0, count - maxOf(limit, 0))
        while (start < text.length && isCombining(text.codePointAt(start))) start += Character.charCount(text.codePointAt(start))
        return text.substring(start)
    }

    /** 前の文字と組になるコードポイント（結合文字・異体字セレクタ・ZWJ・肌の色の修飾）。表の説明と同じ範囲。 */
    private fun isCombining(c: Int): Boolean = c in 0x0300..0x036F || c in 0x3099..0x309A || c in 0xFE00..0xFE0F || c == 0x200D ||
        c in 0x1F3FB..0x1F3FF || c in 0xE0100..0xE01EF

    private fun kind(value: JsonValue): String = when (value) {
        JsonValue.Null -> "null"
        is JsonValue.Bool -> "a boolean"
        is JsonValue.Number -> "a number"
        is JsonValue.Str -> "a string"
        is JsonValue.Array -> "an array"
        is JsonValue.Object -> "an object"
    }
}
