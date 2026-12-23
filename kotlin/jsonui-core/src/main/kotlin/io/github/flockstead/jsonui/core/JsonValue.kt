package io.github.flockstead.jsonui.core

/**
 * JSON の値。Store・式・データソースで共通に使う表現です。
 *
 * 数値は常に `Double` で持ちます（整数と小数を区別しません）。
 * 値として比べるとき（式の `==`、Store の変化の判定）は [strictlyEquals] を使います。
 */
public sealed interface JsonValue {
    public data object Null : JsonValue

    public data class Bool(val value: Boolean) : JsonValue

    public data class Number(val value: Double) : JsonValue

    public data class Str(val value: String) : JsonValue

    public data class Array(val items: List<JsonValue>) : JsonValue

    /**
     * オブジェクト。正規等価なキー（NFC と NFD など）を 2 つ入れないこと（仕様 7 節。Swift では作れない値で、
     * 入れたときの結果は決めない）。JSON のパースとパスへの書き込みは、正規等価なキーを 1 つにまとめる。
     */
    public data class Object(val fields: Map<String, JsonValue>) : JsonValue

    public val isNull: Boolean get() = this == Null

    public val boolValue: Boolean? get() = (this as? Bool)?.value

    public val numberValue: Double? get() = (this as? Number)?.value

    public val stringValue: String? get() = (this as? Str)?.value

    public val arrayValue: List<JsonValue>? get() = (this as? Array)?.items

    public val objectValue: Map<String, JsonValue>? get() = (this as? Object)?.fields

    /** オブジェクトのキーで引きます。オブジェクト以外やキーがない場合は `null`。 */
    public operator fun get(key: String): JsonValue? = objectValue?.get(key)

    /** 配列の添字で引きます。範囲外や配列以外の場合は `null`。 */
    public operator fun get(index: Int): JsonValue? = arrayValue?.getOrNull(index)

    /** 式言語での真偽値。`null` と `false` だけが偽です。 */
    public val isTruthy: Boolean
        get() = when (this) {
            Null -> false
            is Bool -> value
            else -> true
        }

    /** キーを辞書順（UTF-16）に並べた、空白なしの JSON 文字列。Swift 側と同じ結果になります。 */
    public val canonicalJson: String
        get() = StringBuilder().also { writeCanonical(it) }.toString()

    /**
     * 式言語の `==`。文字列はコードポイントの並びで比べ（正規化しない）、数値は整数・小数を区別しません
     * （`-0.0` と `0.0` も等しい）。
     */
    public fun strictlyEquals(other: JsonValue): Boolean = when (this) {
        Null -> other == Null
        is Bool -> other is Bool && value == other.value
        is Number -> other is Number && value == other.value
        is Str -> other is Str && value == other.value
        is Array ->
            other is Array && items.size == other.items.size &&
                items.indices.all { items[it].strictlyEquals(other.items[it]) }
        is Object ->
            other is Object && fields.size == other.fields.size &&
                fields.all { (k, v) -> other.fields[k]?.let { v.strictlyEquals(it) } ?: false }
    }

    public companion object {
        /** JSON 文字列からパースします（RFC 8259。Swift 側と同じ文法）。 */
        public fun parse(text: String): JsonValue = JsonParser.parse(text)

        /** JSON のバイト列（UTF-8）からパースします。不正な UTF-8 は U+FFFD に置き換えます。 */
        public fun parse(bytes: ByteArray): JsonValue = parse(String(bytes, Charsets.UTF_8))
    }
}

/** JSON として読めない。 */
public class JsonValueParseException(message: String, cause: Throwable? = null) : Exception(message, cause)

private fun JsonValue.writeCanonical(out: StringBuilder) {
    when (this) {
        JsonValue.Null -> out.append("null")
        is JsonValue.Bool -> out.append(if (value) "true" else "false")
        is JsonValue.Number -> out.append(JsonNumberFormat.canonical(value))
        is JsonValue.Str -> writeQuoted(value, out)
        is JsonValue.Array -> {
            out.append('[')
            items.forEachIndexed { i, item ->
                if (i > 0) out.append(',')
                item.writeCanonical(out)
            }
            out.append(']')
        }
        is JsonValue.Object -> {
            out.append('{')
            fields.keys.sorted().forEachIndexed { i, key ->
                if (i > 0) out.append(',')
                writeQuoted(key, out)
                out.append(':')
                fields.getValue(key).writeCanonical(out)
            }
            out.append('}')
        }
    }
}

private fun writeQuoted(s: String, out: StringBuilder) {
    out.append('"')
    for (c in s) {
        when {
            c == '"' -> out.append("\\\"")
            c == '\\' -> out.append("\\\\")
            c == '\n' -> out.append("\\n")
            c == '\r' -> out.append("\\r")
            c == '\t' -> out.append("\\t")
            c.code < 0x20 -> out.append("\\u").append(c.code.toString(16).padStart(4, '0'))
            else -> out.append(c)
        }
    }
    out.append('"')
}

/**
 * 数値を「ロケール非依存の最短表現」にします（`1.0` ではなく `1`）。
 *
 * 指数表記は JavaScript の `Number#toString` と同じ規則（絶対値が 10^-6 未満か 10^21 以上のときだけ指数表記）に
 * 揃えます。Swift 側の `JsonNumberFormat` と同じ結果になります。
 */
public object JsonNumberFormat {
    private const val MAX_SAFE_INTEGER = 9_007_199_254_740_992.0

    public fun canonical(value: Double): String {
        if (value.isNaN() || value.isInfinite()) return "null"
        if (value == 0.0) return "0"
        if (value % 1.0 == 0.0 && kotlin.math.abs(value) < MAX_SAFE_INTEGER) {
            return value.toLong().toString()
        }
        return normalize(shortest(value))
    }

    /**
     * 元の値に戻る最短の 10 進表記（桁数が同じなら最も近いもの）。Swift の `description` と同じ桁になる。
     *
     * `Double.toString()` は小数部を最低 1 桁出すため、`5e-324` が `4.9E-324` になるなど、最短にならないことがある。
     */
    private fun shortest(value: Double): String {
        val exact = java.math.BigDecimal(value)
        for (precision in 1..17) {
            // 2 の累乗は元の値に戻る範囲が上下で非対称なので、最も近い候補だけでなく切り捨て・切り上げも試す。
            val candidates = listOf(
                java.math.RoundingMode.HALF_EVEN,
                java.math.RoundingMode.FLOOR,
                java.math.RoundingMode.CEILING,
            ).map { exact.round(java.math.MathContext(precision, it)) }
                .filter { it.toDouble() == value }
            val best = candidates.minByOrNull { (it - exact).abs() } ?: continue
            return best.stripTrailingZeros().toString()
        }
        return value.toString()
    }

    /** `1.5e-07` / `1.0E-7` のような表現を共通の形にそろえる。 */
    internal fun normalize(raw: String): String {
        var s = raw
        var negative = false
        if (s.startsWith("-")) {
            negative = true
            s = s.substring(1)
        }
        var exponent = 0
        val e = s.indexOfFirst { it == 'e' || it == 'E' }
        if (e >= 0) {
            exponent = s.substring(e + 1).replace("+", "").toIntOrNull() ?: 0
            s = s.substring(0, e)
        }
        val dot = s.indexOf('.')
        val intPart = if (dot >= 0) s.substring(0, dot) else s
        val fracPart = if (dot >= 0) s.substring(dot + 1) else ""
        var digits = intPart + fracPart
        var pointPos = intPart.length + exponent
        while (digits.length > 1 && digits.first() == '0') {
            digits = digits.substring(1)
            pointPos -= 1
        }
        while (digits.length > 1 && digits.last() == '0') {
            digits = digits.dropLast(1)
        }
        val n = digits.length
        val sci = pointPos - 1
        val result = when {
            sci >= 21 || sci < -6 -> {
                val mantissa = if (n == 1) digits else digits.substring(0, 1) + "." + digits.substring(1)
                mantissa + "e" + (if (sci >= 0) "+" else "-") + kotlin.math.abs(sci)
            }
            pointPos <= 0 -> "0." + "0".repeat(-pointPos) + digits
            pointPos >= n -> digits + "0".repeat(pointPos - n)
            else -> digits.substring(0, pointPos) + "." + digits.substring(pointPos)
        }
        return if (negative) "-$result" else result
    }
}
