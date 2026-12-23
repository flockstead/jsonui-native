package io.github.flockstead.jsonui.core.expression

import io.github.flockstead.jsonui.core.JsonNumberFormat
import io.github.flockstead.jsonui.core.JsonValue

/**
 * 数値・金額を整形する組み込み関数（仕様 5.4 節の `formatNumber`・`formatCurrency`）。
 *
 * OS の整形器（`java.text.NumberFormat`）を使わず、決まった書き方で出す。端末のロケールや ICU の版で、空白の種類・
 * 記号の位置が変わらないように。書き方は `ja`・`en` の形（3 桁ごとに `,`、小数点は `.`、負の数は先頭に `-`）。
 *
 * 丸めは、数値の最短の 10 進表記（[JsonNumberFormat.canonical] と同じ桁）を四捨五入する（0 から遠い方へ）。
 * `1.005` は 2 進では 1.00499… だが、書いた桁どおり `1.01` になる。丸めて 0 になった値には `-` を付けない。
 * 引数の数・型が合わないときは、ほかの関数と同じく報告なしで `null`。Swift の `JsonUINumberFormat` と同じ。
 */
internal object JsonUINumberFormat {
    /** 小数の桁数の上限。 */
    const val MAX_FRACTION: Int = 20

    /** 通貨の記号と小数の桁数。ここに無い ISO 4217 のコードは、コードと空白を前に付け、小数 2 桁で出す。 */
    val CURRENCIES: Map<String, Pair<String, Int>> = mapOf(
        "JPY" to ("¥" to 0),
        "USD" to ("$" to 2),
        "EUR" to ("€" to 2),
        "GBP" to ("£" to 2),
        "KRW" to ("₩" to 0),
        "CNY" to ("CN¥" to 2),
    )

    val TABLE: Map<String, (List<JsonValue>) -> JsonValue> = mapOf(
        "formatNumber" to ::formatNumber,
        "formatCurrency" to ::formatCurrency,
    )

    /** `formatNumber(x)`・`formatNumber(x, 小数の桁数)`。 */
    fun formatNumber(args: List<JsonValue>): JsonValue {
        if (args.size !in 1..2) return JsonValue.Null
        val x = (args[0] as? JsonValue.Number)?.value?.takeIf { it.isFinite() } ?: return JsonValue.Null
        val fraction = if (args.size == 2) digitsCount(args[1]) ?: return JsonValue.Null else null
        val (negative, body) = format(x, fraction)
        return JsonValue.Str((if (negative) "-" else "") + body)
    }

    /** `formatCurrency(x, 通貨のコード)`。コードは ASCII の大文字 3 文字（ISO 4217）。 */
    fun formatCurrency(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val x = (args[0] as? JsonValue.Number)?.value?.takeIf { it.isFinite() } ?: return JsonValue.Null
        val code = (args[1] as? JsonValue.Str)?.value?.takeIf(::isCurrencyCode) ?: return JsonValue.Null
        val known = CURRENCIES[code]
        val (negative, body) = format(x, known?.second ?: 2)
        val prefix = known?.first ?: "$code "
        return JsonValue.Str((if (negative) "-" else "") + prefix + body)
    }

    /** 0〜[MAX_FRACTION] の整数の数値なら、その数。 */
    private fun digitsCount(v: JsonValue): Int? {
        val n = (v as? JsonValue.Number)?.value ?: return null
        if (n != kotlin.math.truncate(n) || n < 0 || n > MAX_FRACTION) return null
        return n.toInt()
    }

    private fun isCurrencyCode(s: String): Boolean = s.length == 3 && s.all { it in 'A'..'Z' }

    /** 符号と、符号を除いた整形した文字。[fraction] が `null` なら、最短の表記の桁をそのまま出す。 */
    fun format(x: Double, fraction: Int?): Pair<Boolean, String> {
        val (negative, digits, point) = decimal(JsonNumberFormat.canonical(x))
        // 整数部と小数部の数字（0〜9 の数で持つ）。
        var whole: MutableList<Int>
        var frac: MutableList<Int>
        when {
            point <= 0 -> {
                whole = mutableListOf(0)
                frac = (List(-point) { 0 } + digits).toMutableList()
            }
            point >= digits.size -> {
                whole = (digits + List(point - digits.size) { 0 }).toMutableList()
                frac = mutableListOf()
            }
            else -> {
                whole = digits.subList(0, point).toMutableList()
                frac = digits.subList(point, digits.size).toMutableList()
            }
        }
        if (fraction != null) {
            if (frac.size > fraction) {
                val up = frac[fraction] >= 5
                frac = frac.subList(0, fraction).toMutableList()
                if (up) increment(whole, frac)
            } else {
                repeat(fraction - frac.size) { frac.add(0) }
            }
        }
        while (whole.size > 1 && whole[0] == 0) whole.removeAt(0)
        val zero = whole.all { it == 0 } && frac.all { it == 0 }
        val out = StringBuilder()
        whole.forEachIndexed { i, d ->
            if (i > 0 && (whole.size - i) % 3 == 0) out.append(',')
            out.append(d)
        }
        if (frac.isNotEmpty()) out.append('.').append(frac.joinToString(""))
        return (negative && !zero) to out.toString()
    }

    /** 末尾の桁に 1 を足す（繰り上がりは整数部の頭まで）。 */
    private fun increment(whole: MutableList<Int>, frac: MutableList<Int>) {
        for (i in frac.indices.reversed()) {
            if (frac[i] < 9) {
                frac[i] += 1
                return
            }
            frac[i] = 0
        }
        for (j in whole.indices.reversed()) {
            if (whole[j] < 9) {
                whole[j] += 1
                return
            }
            whole[j] = 0
        }
        whole.add(0, 1)
    }

    /**
     * `canonical` の文字（`-1.5`・`0.000001`・`1e+21`・`1.5e-7`）を、符号・数字の並び・小数点の位置
     * （数字の並びの頭から数えた位置）にする。
     */
    fun decimal(s: String): Triple<Boolean, List<Int>, Int> {
        var rest = s
        val negative = rest.startsWith("-")
        if (negative) rest = rest.substring(1)
        var exponent = 0
        val e = rest.indexOf('e')
        if (e >= 0) {
            exponent = rest.substring(e + 1).replace("+", "").toIntOrNull() ?: 0
            rest = rest.substring(0, e)
        }
        val digits = mutableListOf<Int>()
        var point: Int? = null
        for (c in rest) {
            if (c == '.') point = digits.size else digits.add(c - '0')
        }
        return Triple(negative, digits, (point ?: digits.size) + exponent)
    }
}
