package io.github.flockstead.jsonui.core.expression

import io.github.flockstead.jsonui.core.JsonValue

/**
 * 式から呼べる、アプリが登録する純粋関数。
 *
 * 同じ引数には同じ値を返し、副作用を持たないものにしてください（描画のたびに何度も呼ばれます）。
 * 組み込み関数と同じ名前は登録できますが、組み込み関数が優先されます。
 */
public class JsonUIFunction(public val name: String, private val body: (List<JsonValue>) -> JsonValue) {
    internal fun call(args: List<JsonValue>): JsonValue = body(args)
}

/** アプリが登録した関数の表。 */
public class JsonUIFunctions(functions: List<JsonUIFunction> = emptyList()) {
    private val table: Map<String, JsonUIFunction> = functions.associateBy { it.name }

    public operator fun get(name: String): JsonUIFunction? = table[name]
}

/** 組み込み関数。引数の型が合わないときは `null` を返します。 */
internal object JsonUIBuiltinFunctions {
    /** 報告を出すので、評価器が直接扱う組み込み関数（[JsonUIPattern]）。 */
    const val MATCHES: String = "matches"

    /** 文言の表（スコープ）を引くので、評価器が直接扱う組み込み関数（16 節）。 */
    const val TRANSLATE: String = "t"

    /** 長すぎる結果を報告するので、評価器が直接扱う組み込み関数（5.4 節）。 */
    const val REPLACE: String = "replace"

    /**
     * `replace(s, a, b)`: `s` の中の `a` を、前から重ならずに全部 `b` に置き換えた文字列（UTF-16 のコード単位で比べ、正規化しない）。
     * 引数が 3 つの文字列でなければ `null`（[JsonValue.Null]）。`a` が空なら `s` のまま。結果が [JsonUITemplate.MAX_LENGTH]（UTF-16）を
     * 超えるなら Kotlin の `null`（評価器が `evaluationStepLimit` を報告して `null` にする）。
     */
    fun replace(args: List<JsonValue>): JsonValue? {
        if (args.size != 3) return JsonValue.Null
        val s = (args[0] as? JsonValue.Str)?.value ?: return JsonValue.Null
        val a = (args[1] as? JsonValue.Str)?.value ?: return JsonValue.Null
        val b = (args[2] as? JsonValue.Str)?.value ?: return JsonValue.Null
        if (a.isEmpty()) return JsonValue.Str(s)
        val out = StringBuilder(minOf(s.length, JsonUITemplate.MAX_LENGTH))
        var i = 0
        while (true) {
            val j = s.indexOf(a, i)
            if (j < 0) break
            if (out.length + (j - i) + b.length > JsonUITemplate.MAX_LENGTH) return null
            out.append(s, i, j).append(b)
            i = j + a.length
        }
        if (out.length + (s.length - i) > JsonUITemplate.MAX_LENGTH) return null
        out.append(s, i, s.length)
        return JsonValue.Str(out.toString())
    }

    val TABLE: Map<String, (List<JsonValue>) -> JsonValue> = mapOf(
        "length" to ::length,
        "isEmpty" to ::isEmpty,
        "lowercase" to { args -> mapString(args) { perCodePoint(it) { cp -> cp.lowercase() } } },
        "uppercase" to { args -> mapString(args) { perCodePoint(it) { cp -> cp.uppercase() } } },
        "trim" to { args -> mapString(args) { trim(it) } },
        "contains" to ::contains,
        "toNumber" to ::toNumber,
        "substring" to ::substring,
    )

    /**
     * `substring(s, from)`・`substring(s, from, to)`: コードポイントで数えた `from` 番目から `to` 番目の手前までの文字列（`slice` の文字版）。
     *
     * 負の添字は末尾から数える。範囲の外は端に収め、`to` が `from` 以下なら空文字。添字が整数でない・`s` が文字列でなければ `null`。
     */
    private fun substring(args: List<JsonValue>): JsonValue {
        if (args.size != 2 && args.size != 3) return JsonValue.Null
        val s = (args[0] as? JsonValue.Str)?.value ?: return JsonValue.Null
        val rawFrom = index(args[1]) ?: return JsonValue.Null
        val size = s.codePointCount(0, s.length).toLong()
        val rawTo = if (args.size == 3) index(args[2]) ?: return JsonValue.Null else size
        fun clamp(i: Long): Int = (if (i < 0) maxOf(0L, size + i) else minOf(size, i)).toInt()
        val from = clamp(rawFrom)
        val to = clamp(rawTo)
        if (from >= to) return JsonValue.Str("")
        val start = s.offsetByCodePoints(0, from)
        return JsonValue.Str(s.substring(start, s.offsetByCodePoints(start, to - from)))
    }

    /** 整数の数（`slice` の添字と同じ読み方）。それ以外は `null`。 */
    private fun index(v: JsonValue): Long? {
        if (v !is JsonValue.Number) return null
        val n = v.value
        if (!n.isFinite() || n != kotlin.math.floor(n)) return null
        return n.coerceIn(-MAX_SAFE_INDEX, MAX_SAFE_INDEX).toLong()
    }

    private const val MAX_SAFE_INDEX: Double = 9_007_199_254_740_992.0

    /** 数値はそのまま。文字列は前後の空白を除いて `-?[0-9]+(\.[0-9]+)?`（ASCII の数字だけ）なら数値。ほかは `null`。 */
    private fun toNumber(args: List<JsonValue>): JsonValue {
        if (args.size != 1) return JsonValue.Null
        return when (val v = args[0]) {
            is JsonValue.Number -> v
            is JsonValue.Str -> {
                val t = trim(v.value)
                if (!DECIMAL.matches(t)) return JsonValue.Null
                val n = t.toDoubleOrNull() ?: return JsonValue.Null
                if (n.isFinite()) JsonValue.Number(n) else JsonValue.Null
            }
            else -> JsonValue.Null
        }
    }

    /** `-?[0-9]+(\.[0-9]+)?`（`[0-9]` は ASCII だけ）。 */
    private val DECIMAL = Regex("-?[0-9]+(\\.[0-9]+)?")

    /** 文字列はコードポイントの数、配列・オブジェクトは要素の数。 */
    private fun length(args: List<JsonValue>): JsonValue {
        if (args.size != 1) return JsonValue.Null
        return when (val v = args[0]) {
            is JsonValue.Str -> JsonValue.Number(v.value.codePointCount(0, v.value.length).toDouble())
            is JsonValue.Array -> JsonValue.Number(v.items.size.toDouble())
            is JsonValue.Object -> JsonValue.Number(v.fields.size.toDouble())
            else -> JsonValue.Null
        }
    }

    /** `null`・空文字列・空の配列・空のオブジェクトなら `true`。 */
    private fun isEmpty(args: List<JsonValue>): JsonValue {
        if (args.size != 1) return JsonValue.Null
        return JsonValue.Bool(
            when (val v = args[0]) {
                JsonValue.Null -> true
                is JsonValue.Str -> v.value.isEmpty()
                is JsonValue.Array -> v.items.isEmpty()
                is JsonValue.Object -> v.fields.isEmpty()
                else -> false
            },
        )
    }

    /** 配列なら要素に含まれるか（`==` と同じ比較）、文字列なら部分文字列か。 */
    private fun contains(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val (haystack, needle) = args
        return when {
            haystack is JsonValue.Array -> JsonValue.Bool(haystack.items.any { it.strictlyEquals(needle) })
            haystack is JsonValue.Str && needle is JsonValue.Str -> JsonValue.Bool(containsText(haystack.value, needle.value))
            else -> JsonValue.Null
        }
    }

    /**
     * `needle` が `haystack` の部分文字列か。KMP で、長さの和に比例する時間で決める（#444。String.contains は最悪で
     * 長さの積の時間かかり、長い文字列で評価が戻らなかった）。UTF-16 のコード単位で比べるが、UTF-16 は文字の途中から
     * 一致しない形なので、正しい文字列ならコードポイントで比べる Swift と同じ結果になる。
     */
    internal fun containsText(haystack: String, needle: String): Boolean {
        if (needle.isEmpty()) return true
        if (haystack.length < needle.length) return false
        // fail[i]: needle[0..i] の、真の接頭辞かつ接尾辞であるもののうち最長の長さ。
        val fail = IntArray(needle.length)
        var k = 0
        for (i in 1 until needle.length) {
            while (k > 0 && needle[i] != needle[k]) k = fail[k - 1]
            if (needle[i] == needle[k]) k++
            fail[i] = k
        }
        k = 0
        for (c in haystack) {
            while (k > 0 && c != needle[k]) k = fail[k - 1]
            if (c == needle[k]) k++
            if (k == needle.length) return true
        }
        return false
    }

    private inline fun mapString(args: List<JsonValue>, f: (String) -> String): JsonValue {
        val s = (args.singleOrNull() as? JsonValue.Str)?.value ?: return JsonValue.Null
        return JsonValue.Str(f(s))
    }

    /**
     * コードポイントごとに変換してつなぐ。文脈で変わる規則（ギリシャ語の語末の Σ → ς）を使わず、
     * Swift の `lowercased()` / `uppercased()` と同じ結果にするため。
     */
    private inline fun perCodePoint(s: String, f: (String) -> String): String {
        val out = StringBuilder(s.length)
        var k = 0
        while (k < s.length) {
            val cp = s.codePointAt(k)
            val n = Character.charCount(cp)
            out.append(f(s.substring(k, k + n)))
            k += n
        }
        return out.toString()
    }

    /** Unicode の White_Space に当たる文字（全角スペース U+3000 を含む）。Swift 側と同じ表。 */
    fun isWhitespace(c: Char): Boolean = when (c.code) {
        in 0x09..0x0D, 0x20, 0x85, 0xA0, 0x1680, in 0x2000..0x200A, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000 -> true
        else -> false
    }

    /** 前後の空白（[isWhitespace]）を除きます。 */
    fun trim(s: String): String = s.trim { isWhitespace(it) }
}
