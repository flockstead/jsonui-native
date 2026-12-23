package io.github.flockstead.minisvg

import io.github.flockstead.minisvg.SvgDocument.Color
import io.github.flockstead.minisvg.SvgDocument.Matrix
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

/**
 * 数の並びを読む小さな字句の読み手（パスのデータ・`points`・`transform`・`viewBox` で使う）。
 * 数の文法は SVG と同じ：`[+-]? (数字 ('.' 数字*)? | '.' 数字) ([eE] [+-]? 数字)?`。`0.5.5` は 0.5 と .5。
 */
internal class SvgScanner(
    private val s: String,
) {
    var i: Int = 0

    val atEnd: Boolean get() = i >= s.length

    fun peek(): Char? = s.getOrNull(i)

    fun skipSpace() {
        while (i < s.length && isSpace(s[i])) i++
    }

    /** 空白と、多くて 1 つのカンマを読み飛ばす。 */
    fun skipCommaSpace() {
        skipSpace()
        if (peek() == ',') {
            i++
            skipSpace()
        }
    }

    /** 数を 1 つ読む。読めなければ位置を戻して `null`。数でない値（大きすぎて無限）も `null`。 */
    fun number(): Double? {
        val start = i
        var j = i
        if (j < s.length && (s[j] == '+' || s[j] == '-')) j++
        val intStart = j
        while (j < s.length && s[j] in '0'..'9') j++
        var digits = j - intStart
        if (j < s.length && s[j] == '.') {
            val fracStart = j + 1
            var k = fracStart
            while (k < s.length && s[k] in '0'..'9') k++
            if (k - fracStart > 0 || digits > 0) {
                digits += k - fracStart
                j = k
            }
        }
        if (digits == 0) return null
        if (j < s.length && (s[j] == 'e' || s[j] == 'E')) {
            var k = j + 1
            if (k < s.length && (s[k] == '+' || s[k] == '-')) k++
            val expStart = k
            while (k < s.length && s[k] in '0'..'9') k++
            if (k > expStart) j = k
        }
        val value = s.substring(start, j).toDoubleOrNull()
        if (value == null || !value.isFinite()) return null
        i = j
        return value
    }

    /** 円弧のフラグ（`0` か `1` の 1 文字）。 */
    fun flag(): Boolean? = when (peek()) {
        '0' -> {
            i++
            false
        }
        '1' -> {
            i++
            true
        }
        else -> null
    }

    companion object {
        /** SVG・CSS の空白（空白・タブ・LF・CR・FF）。Unicode の空白（U+3000 など）は含めない。 */
        fun isSpace(c: Char) = c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\u000C'
    }
}

/** 前後の SVG の空白（[SvgScanner.isSpace]）だけを外す。Kotlin の `trim()` は Unicode の空白も外すので使わない。 */
internal fun String.svgTrim(): String {
    var start = 0
    var end = length
    while (start < end && SvgScanner.isSpace(this[start])) start++
    while (end > start && SvgScanner.isSpace(this[end - 1])) end--
    return substring(start, end)
}

/** ASCII の英字だけを小文字にする（キーワード・色の名前に使う。Unicode の大文字小文字の規則は両 OS でずれうるので使わない）。 */
internal fun String.asciiLowercase(): String {
    if (none { it in 'A'..'Z' }) return this
    return String(CharArray(length) { k -> this[k].let { if (it in 'A'..'Z') it + 32 else it } })
}

/** SVG の空白で区切った語（空の語は除く）。 */
internal fun String.svgWords(): List<String> {
    val out = ArrayList<String>()
    var i = 0
    while (i < length) {
        while (i < length && SvgScanner.isSpace(this[i])) i++
        val start = i
        while (i < length && !SvgScanner.isSpace(this[i])) i++
        if (i > start) out.add(substring(start, i))
    }
    return out
}

/** 値の読み方（長さ・数の並び・変換・色・寄せ方）。Swift の `SVGValues` と同じ規則。 */
internal object SvgValues {
    /** 長さの単位を利用者空間の数に直す倍率。`%` は呼び出し側が決める。em は 16px、ex は 8px とみなす。 */
    private val UNITS = mapOf(
        "" to 1.0,
        "px" to 1.0,
        "pt" to 4.0 / 3.0,
        "pc" to 16.0,
        "mm" to 96.0 / 25.4,
        "cm" to 96.0 / 2.54,
        "in" to 96.0,
        "em" to 16.0,
        "rem" to 16.0,
        "ex" to 8.0,
    )

    /** 長さ。`%` は [percentBase] の割合。読めなければ `null`。 */
    fun length(
        text: String,
        percentBase: Double,
    ): Double? {
        val t = text.svgTrim()
        val scanner = SvgScanner(t)
        val n = scanner.number() ?: return null
        val unit = t.substring(scanner.i)
        val value = if (unit == "%") n / 100.0 * percentBase else n * (UNITS[unit.asciiLowercase()] ?: return null)
        // 1e308in のように単位を掛けて無限になったものは読めない値。
        return value.takeIf { it.isFinite() }
    }

    /** 数（単位なし）か `%`（0〜1 の割合に直す）。不透明度・グラデーションの位置に使う。 */
    fun numberOrPercent(text: String): Double? {
        val t = text.svgTrim()
        val scanner = SvgScanner(t)
        val n = scanner.number() ?: return null
        return when (t.substring(scanner.i)) {
            "" -> n
            "%" -> n / 100.0
            else -> null
        }
    }

    /** 空白・カンマ区切りの数の並び。1 つでも読めなければ、読めた所までと `false`。 */
    fun numbers(text: String): Pair<List<Double>, Boolean> {
        val scanner = SvgScanner(text)
        val out = ArrayList<Double>()
        scanner.skipSpace()
        while (!scanner.atEnd) {
            val n = scanner.number() ?: return out to false
            out.add(n)
            scanner.skipCommaSpace()
        }
        return out to true
    }

    /** `transform` の値。読めなければ `null`（属性が無いものとして扱う）。 */
    fun transform(text: String): Matrix? {
        val s = text
        var i = 0
        var result = Matrix.IDENTITY
        fun skip() {
            while (i < s.length && (SvgScanner.isSpace(s[i]) || s[i] == ',')) i++
        }
        skip()
        while (i < s.length) {
            val nameStart = i
            while (i < s.length && (s[i] in 'a'..'z' || s[i] in 'A'..'Z')) i++
            val name = s.substring(nameStart, i)
            while (i < s.length && SvgScanner.isSpace(s[i])) i++
            if (i >= s.length || s[i] != '(') return null
            val close = s.indexOf(')', i)
            if (close < 0) return null
            val (args, ok) = numbers(s.substring(i + 1, close))
            if (!ok) return null
            val m = when (name) {
                "matrix" -> if (args.size == 6) Matrix(args[0], args[1], args[2], args[3], args[4], args[5]) else null
                "translate" -> when (args.size) {
                    1 -> Matrix(1.0, 0.0, 0.0, 1.0, args[0], 0.0)
                    2 -> Matrix(1.0, 0.0, 0.0, 1.0, args[0], args[1])
                    else -> null
                }
                "scale" -> when (args.size) {
                    1 -> Matrix(args[0], 0.0, 0.0, args[0], 0.0, 0.0)
                    2 -> Matrix(args[0], 0.0, 0.0, args[1], 0.0, 0.0)
                    else -> null
                }
                "rotate" -> when (args.size) {
                    1 -> rotate(args[0])
                    3 -> translate(args[1], args[2]) * rotate(args[0]) * translate(-args[1], -args[2])
                    else -> null
                }
                "skewX" -> if (args.size == 1) Matrix(1.0, 0.0, tan(args[0] * PI / 180.0), 1.0, 0.0, 0.0) else null
                "skewY" -> if (args.size == 1) Matrix(1.0, tan(args[0] * PI / 180.0), 0.0, 1.0, 0.0, 0.0) else null
                else -> null
            } ?: return null
            result *= m
            i = close + 1
            skip()
        }
        return result
    }

    fun translate(
        x: Double,
        y: Double,
    ) = Matrix(1.0, 0.0, 0.0, 1.0, x, y)

    private fun rotate(degrees: Double): Matrix {
        val r = degrees * PI / 180.0
        val c = cos(r)
        val s = sin(r)
        return Matrix(c, s, -s, c, 0.0, 0.0)
    }

    /** `viewBox`（4 つの数）。幅・高さが 0 以下かは呼び出し側が見る（0 は描かない、負は読めない値）。 */
    fun viewBox(text: String): SvgDocument.Rect? {
        val (n, ok) = numbers(text)
        if (!ok || n.size != 4) return null
        return SvgDocument.Rect(n[0], n[1], n[2], n[3])
    }

    /** [box] を幅 [width]・高さ [height] に [ratio] で合わせる行列。大きさが 0 以下・数でなければ単位行列。 */
    fun fit(
        box: SvgDocument.Rect,
        ratio: SvgDocument.AspectRatio,
        width: Double,
        height: Double,
    ): Matrix {
        if (!(width > 0 && height > 0 && width.isFinite() && height.isFinite())) return Matrix.IDENTITY
        if (!(box.width > 0 && box.height > 0)) return Matrix.IDENTITY
        val sx = width / box.width
        val sy = height / box.height
        if (ratio.align == SvgDocument.Align.NONE) return Matrix(sx, 0.0, 0.0, sy, -box.x * sx, -box.y * sy)
        val s = if (ratio.slice) maxOf(sx, sy) else minOf(sx, sy)
        val tx = -box.x * s + (width - box.width * s) * ratio.align.x
        val ty = -box.y * s + (height - box.height * s) * ratio.align.y
        return Matrix(s, 0.0, 0.0, s, tx, ty)
    }

    /** `preserveAspectRatio`。 */
    fun aspectRatio(text: String): SvgDocument.AspectRatio? {
        val words = text.svgWords().toMutableList()
        if (words.firstOrNull() == "defer") words.removeAt(0)
        val align = SvgDocument.Align.entries.firstOrNull { it.rawValue == words.firstOrNull() } ?: return null
        val slice = when (words.getOrNull(1)) {
            null, "meet" -> false
            "slice" -> true
            else -> return null
        }
        if (words.size > 2) return null
        return SvgDocument.AspectRatio(align, slice)
    }

    // ---- 色 ----

    /** 0〜255 に丸める（0.5 は上へ）。両 OS で同じ丸め。 */
    fun channel(value: Double): Int = floor(value.coerceIn(0.0, 255.0) + 0.5).toInt()

    /**
     * CSS の色。`#rgb`・`#rgba`・`#rrggbb`・`#rrggbbaa`・`rgb()`・`rgba()`・`hsl()`・`hsla()`・色の名前（大文字小文字は問わない）・
     * `transparent`。`currentColor`・`none` はここでは読まない（呼び出し側）。
     */
    fun color(text: String): Color? {
        val t = text.svgTrim()
        if (t.startsWith("#")) return hex(t.substring(1))
        val lower = t.asciiLowercase()
        if (lower == "transparent") return Color(0, 0, 0, 0)
        val open = lower.indexOf('(')
        if (open > 0 && lower.endsWith(")")) {
            val name = lower.substring(0, open).svgTrim()
            val parts = lower.substring(open + 1, lower.length - 1)
            return function(name, parts)
        }
        val hex = NAMED[lower] ?: return null
        return hex(hex)
    }

    private fun hex(digits: String): Color? {
        val v = digits.map { c ->
            when (c) {
                in '0'..'9' -> c - '0'
                in 'a'..'f' -> c - 'a' + 10
                in 'A'..'F' -> c - 'A' + 10
                else -> return null
            }
        }
        return when (v.size) {
            3, 4 -> Color(v[0] * 17, v[1] * 17, v[2] * 17, if (v.size == 4) v[3] * 17 else 255)
            6, 8 -> Color(
                v[0] * 16 + v[1],
                v[2] * 16 + v[3],
                v[4] * 16 + v[5],
                if (v.size == 8) v[6] * 16 + v[7] else 255,
            )
            else -> null
        }
    }

    /** `rgb(…)`・`hsl(…)`。カンマ区切りと、空白区切り + `/ 不透明度` の両方。 */
    private fun function(
        name: String,
        body: String,
    ): Color? {
        val slash = body.split('/')
        if (slash.size > 2) return null
        val main = slash[0].svgTrim()
        val tokens = (if (main.contains(',')) main.split(',').map { it.svgTrim() } else main.svgWords())
            .filter { it.isNotEmpty() }
        val alphaText = when {
            slash.size == 2 -> slash[1].svgTrim()
            tokens.size == 4 && main.contains(',') -> tokens[3]
            else -> null
        }
        val channels = if (alphaText != null && slash.size == 1) tokens.dropLast(1) else tokens
        if (channels.size != 3) return null
        val alpha = if (alphaText == null) 1.0 else numberOrPercent(alphaText) ?: return null
        val a = channel(alpha.coerceIn(0.0, 1.0) * 255.0)
        return when (name) {
            "rgb", "rgba" -> {
                val v = channels.map { token ->
                    if (token.endsWith("%")) {
                        (numberOrPercent(token) ?: return null) * 255.0
                    } else {
                        SvgScanner(token).let { sc -> sc.number()?.takeIf { sc.atEnd } } ?: return null
                    }
                }
                Color(channel(v[0]), channel(v[1]), channel(v[2]), a)
            }
            "hsl", "hsla" -> {
                val hText = channels[0].removeSuffix("deg")
                val h = SvgScanner(hText).let { sc -> sc.number()?.takeIf { sc.atEnd } } ?: return null
                if (!channels[1].endsWith("%") || !channels[2].endsWith("%")) return null
                val sat = (numberOrPercent(channels[1]) ?: return null).coerceIn(0.0, 1.0)
                val light = (numberOrPercent(channels[2]) ?: return null).coerceIn(0.0, 1.0)
                val (r, g, b) = hslToRgb(h, sat, light)
                Color(channel(r * 255.0), channel(g * 255.0), channel(b * 255.0), a)
            }
            else -> null
        }
    }

    private fun hslToRgb(
        hue: Double,
        s: Double,
        l: Double,
    ): Triple<Double, Double, Double> {
        val h = ((hue % 360.0) + 360.0) % 360.0 / 360.0
        if (s == 0.0) return Triple(l, l, l)
        val q = if (l < 0.5) l * (1 + s) else l + s - l * s
        val p = 2 * l - q
        fun component(t0: Double): Double {
            var t = t0
            if (t < 0) t += 1.0
            if (t > 1) t -= 1.0
            return when {
                t < 1.0 / 6.0 -> p + (q - p) * 6.0 * t
                t < 0.5 -> q
                t < 2.0 / 3.0 -> p + (q - p) * (2.0 / 3.0 - t) * 6.0
                else -> p
            }
        }
        return Triple(component(h + 1.0 / 3.0), component(h), component(h - 1.0 / 3.0))
    }

    /** 対角の長さ（`%` の長さのうち、横でも縦でもないもの。r・stroke-width など）。 */
    fun diagonal(
        w: Double,
        h: Double,
    ): Double = sqrt((w * w + h * h) / 2.0)

    /** CSS の色の名前（148 個）。Swift の `SVGValues.named` と同じ文字列。 */
    internal val NAMED: Map<String, String> by lazy {
        NAMED_TEXT.split(',').associate { entry ->
            val colon = entry.indexOf(':')
            entry.substring(0, colon) to entry.substring(colon + 1)
        }
    }

    private const val NAMED_TEXT =
        "aliceblue:f0f8ff,antiquewhite:faebd7,aqua:00ffff,aquamarine:7fffd4,azure:f0ffff,beige:f5f5dc," +
            "bisque:ffe4c4,black:000000,blanchedalmond:ffebcd,blue:0000ff,blueviolet:8a2be2,brown:a52a2a," +
            "burlywood:deb887,cadetblue:5f9ea0,chartreuse:7fff00,chocolate:d2691e,coral:ff7f50," +
            "cornflowerblue:6495ed,cornsilk:fff8dc,crimson:dc143c,cyan:00ffff,darkblue:00008b,darkcyan:008b8b," +
            "darkgoldenrod:b8860b,darkgray:a9a9a9,darkgreen:006400,darkgrey:a9a9a9,darkkhaki:bdb76b," +
            "darkmagenta:8b008b,darkolivegreen:556b2f,darkorange:ff8c00,darkorchid:9932cc,darkred:8b0000," +
            "darksalmon:e9967a,darkseagreen:8fbc8f,darkslateblue:483d8b,darkslategray:2f4f4f," +
            "darkslategrey:2f4f4f,darkturquoise:00ced1,darkviolet:9400d3,deeppink:ff1493,deepskyblue:00bfff," +
            "dimgray:696969,dimgrey:696969,dodgerblue:1e90ff,firebrick:b22222,floralwhite:fffaf0," +
            "forestgreen:228b22,fuchsia:ff00ff,gainsboro:dcdcdc,ghostwhite:f8f8ff,gold:ffd700,goldenrod:daa520," +
            "gray:808080,green:008000,greenyellow:adff2f,grey:808080,honeydew:f0fff0,hotpink:ff69b4," +
            "indianred:cd5c5c,indigo:4b0082,ivory:fffff0,khaki:f0e68c,lavender:e6e6fa,lavenderblush:fff0f5," +
            "lawngreen:7cfc00,lemonchiffon:fffacd,lightblue:add8e6,lightcoral:f08080,lightcyan:e0ffff," +
            "lightgoldenrodyellow:fafad2,lightgray:d3d3d3,lightgreen:90ee90,lightgrey:d3d3d3,lightpink:ffb6c1," +
            "lightsalmon:ffa07a,lightseagreen:20b2aa,lightskyblue:87cefa,lightslategray:778899," +
            "lightslategrey:778899,lightsteelblue:b0c4de,lightyellow:ffffe0,lime:00ff00,limegreen:32cd32," +
            "linen:faf0e6,magenta:ff00ff,maroon:800000,mediumaquamarine:66cdaa,mediumblue:0000cd," +
            "mediumorchid:ba55d3,mediumpurple:9370db,mediumseagreen:3cb371,mediumslateblue:7b68ee," +
            "mediumspringgreen:00fa9a,mediumturquoise:48d1cc,mediumvioletred:c71585,midnightblue:191970," +
            "mintcream:f5fffa,mistyrose:ffe4e1,moccasin:ffe4b5,navajowhite:ffdead,navy:000080,oldlace:fdf5e6," +
            "olive:808000,olivedrab:6b8e23,orange:ffa500,orangered:ff4500,orchid:da70d6,palegoldenrod:eee8aa," +
            "palegreen:98fb98,paleturquoise:afeeee,palevioletred:db7093,papayawhip:ffefd5,peachpuff:ffdab9," +
            "peru:cd853f,pink:ffc0cb,plum:dda0dd,powderblue:b0e0e6,purple:800080,rebeccapurple:663399,red:ff0000," +
            "rosybrown:bc8f8f,royalblue:4169e1,saddlebrown:8b4513,salmon:fa8072,sandybrown:f4a460," +
            "seagreen:2e8b57,seashell:fff5ee,sienna:a0522d,silver:c0c0c0,skyblue:87ceeb,slateblue:6a5acd," +
            "slategray:708090,slategrey:708090,snow:fffafa,springgreen:00ff7f,steelblue:4682b4,tan:d2b48c," +
            "teal:008080,thistle:d8bfd8,tomato:ff6347,turquoise:40e0d0,violet:ee82ee,wheat:f5deb3,white:ffffff," +
            "whitesmoke:f5f5f5,yellow:ffff00,yellowgreen:9acd32"
}
