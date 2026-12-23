package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.style.PropReader
import kotlin.math.floor

/**
 * 1 次元のバーコードの線（仕様 13 節の `barcode`）。今は Code 128 だけ。値は ASCII の表示できる文字（U+0020〜U+007E）を
 * 1〜[MAX_LENGTH] 文字。符号の組は B から始め、数字が続く所だけ C にする（決め方は共有の表 `schema/samples/barcode/code128.json`）。
 * Swift の `JsonUIBarcode` と同じ線になる。
 */
public class JsonUIBarcode private constructor(
    /** 開始・中身・検査の値（終了は含まない）。 */
    internal val symbols: List<Int>,
    private val modules: BooleanArray,
) {
    /** 横に並ぶ升の数（終了の線まで。前後の余白は含まない）。 */
    public val size: Int get() = modules.size

    /** 左から [x] 番目（0 から）の升が黒か。範囲の外は白。 */
    public fun isDark(x: Int): Boolean = x in modules.indices && modules[x]

    override fun equals(other: Any?): Boolean = other is JsonUIBarcode && other.modules.contentEquals(modules)

    override fun hashCode(): Int = modules.contentHashCode()

    override fun toString(): String = "JsonUIBarcode(size=$size)"

    /** バーコードの種類。 */
    public enum class Format(
        /** JSON での書き方。 */
        public val rawValue: String,
    ) {
        CODE128("code128"),
    }

    /** 描く枠の中での線の置き方（画素）。[module] は 1 升の幅、[x] は左端。 */
    public data class Layout(public val module: Double, public val x: Double)

    public companion object {
        /** 符号にできる文字の数の上限。 */
        internal const val MAX_LENGTH: Int = 80

        /**
         * 幅 [width]（画素）に [modules] 升を並べるときの置き方（Swift の `JsonUIBarcode.layout` と同じ。共有の表の `layout`）。
         * 1 升は幅を [modules] で割って切り捨てた整数の画素（線の間に細い隙間が出ないように）。それが 0 になる狭い枠だけ端数。
         * 余りは半分ずつ空け、左端は画素に切り捨てる。
         */
        public fun layout(width: Double, modules: Int): Layout {
            // 幅の無い枠・NaN・無限大は何も描かない置き方にする（Swift と同じ）。
            if (!width.isFinite() || width <= 0.0) return Layout(0.0, 0.0)
            val n = modules.coerceAtLeast(1)
            val whole = floor(width / n)
            val module = if (whole >= 1.0) whole else width / n
            // 端数の升では余りが丸めの誤差でわずかに負になりうるので、左端は 0 より左にしない。
            return Layout(module, maxOf(0.0, floor((width - module * n) / 2)))
        }

        /** [text] を [format] で符号にする。符号にできなければ `null`。 */
        internal fun encode(text: String, format: Format): JsonUIBarcode? = when (format) {
            Format.CODE128 -> code128(text)
        }

        private fun code128(text: String): JsonUIBarcode? {
            if (text.isEmpty() || text.length > MAX_LENGTH || text.any { it.code !in 32..126 }) return null
            val body = code128Body(text)
            val start = body.first
            val values = body.second
            var sum = start
            values.forEachIndexed { i, v -> sum += v * (i + 1) }
            val sequence = listOf(start) + values + (sum % 103)
            val widths = StringBuilder()
            sequence.forEach { widths.append(CODE128_PATTERNS[it]) }
            widths.append(CODE128_STOP)
            val bits = ArrayList<Boolean>()
            var dark = true
            for (c in widths) {
                repeat(c - '0') { bits.add(dark) }
                dark = !dark
            }
            return JsonUIBarcode(sequence, bits.toBooleanArray())
        }

        /** 開始の値と、中身の値の列（Swift の `code128Body` と同じ手順）。 */
        private fun code128Body(s: String): Pair<Int, List<Int>> {
            val out = ArrayList<Int>()
            var start = -1
            var inC = false
            fun use(c: Boolean) {
                if (start < 0) {
                    start = if (c) START_C else START_B
                } else if (c != inC) {
                    out.add(if (c) CODE_C else CODE_B)
                }
                inC = c
            }
            var i = 0
            while (i < s.length) {
                var n = 0
                while (i + n < s.length && s[i + n] in '0'..'9') n++
                val atStart = i == 0
                val atEnd = i + n == s.length
                val useC = (n >= 4 && (atStart || atEnd)) || n >= 6 || (atStart && atEnd && n >= 2 && n % 2 == 0)
                if (useC) {
                    if (n % 2 == 1 && !atStart) {
                        // 途中・末尾の奇数けた: 1 けた目を B で書いてから C にする。
                        use(false)
                        out.add(s[i].code - 32)
                        i++
                        n--
                    }
                    // 先頭の奇数けたは、偶数ぶんを C で書き、残りの 1 けたは次の回に B で書く。
                    use(true)
                    repeat(n / 2) {
                        out.add((s[i] - '0') * 10 + (s[i + 1] - '0'))
                        i += 2
                    }
                    continue
                }
                use(false)
                out.add(s[i].code - 32)
                i++
            }
            return start to out
        }

        private const val START_B = 104
        private const val START_C = 105
        private const val CODE_B = 100
        private const val CODE_C = 99
        private const val CODE128_STOP = "2331112"

        /** 値 0〜105 の線と隙間の幅（黒から始めて 6 本。どれも合計 11 升）。 */
        private val CODE128_PATTERNS = (
            "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 " +
                "123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 " +
                "232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 " +
                "313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 " +
                "111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 " +
                "111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 " +
                "114311 411113 411311 113141 114131 311141 411131 211412 211214 211232"
            ).split(' ')
    }
}

/**
 * `barcode` の `props`。`value` は文字（数値・bool は文字にする）、`format` は `code128`（既定）、`color` は色。`value` が空でなく
 * 符号にできないときは、`value` の場所に報告する（何も描かない）。
 */
internal fun PropReader.barcode(): JsonUIComponent.Barcode {
    val value = text("value")
    val format = choice("format", JsonUIBarcode.Format.entries) { it.rawValue } ?: JsonUIBarcode.Format.CODE128
    if (value.isNotEmpty() && JsonUIBarcode.encode(value, format) == null) {
        reportAt(
            "value",
            "cannot be a ${format.rawValue} barcode (1 to ${JsonUIBarcode.MAX_LENGTH} printable ASCII characters, U+0020 to U+007E)",
        )
    }
    return JsonUIComponent.Barcode(value, format, color("color"))
}
