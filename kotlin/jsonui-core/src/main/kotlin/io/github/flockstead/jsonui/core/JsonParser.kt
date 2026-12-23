package io.github.flockstead.jsonui.core

/**
 * RFC 8259 の JSON パーサ。Swift 側の `JsonParser` と同じ文法・同じ結果にするため、自前で読みます。
 *
 * - 重複したキーは後の値が勝つ。
 * - 先頭の BOM（U+FEFF）は読み飛ばす。
 * - 対になっていないサロゲート（`"\ud800"`）は U+FFFD に置き換える（Swift の `String` は持てないため）。
 */
internal class JsonParser private constructor(private val s: String) {
    private var i = 0
    private var depth = 0

    private fun error(message: String) = JsonValueParseException("invalid JSON at $i: $message")

    private fun skipWhitespace() {
        while (i < s.length && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r')) i++
    }

    private fun parseValue(): JsonValue {
        if (i >= s.length) throw error("unexpected end")
        return when (s[i]) {
            '{' -> parseObject()
            '[' -> parseArray()
            '"' -> JsonValue.Str(parseString())
            't' -> word("true", JsonValue.Bool(true))
            'f' -> word("false", JsonValue.Bool(false))
            'n' -> word("null", JsonValue.Null)
            else -> JsonValue.Number(parseNumber())
        }
    }

    private fun word(w: String, value: JsonValue): JsonValue {
        if (!s.startsWith(w, i)) throw error("invalid literal")
        i += w.length
        return value
    }

    private fun enter() {
        depth++
        if (depth > MAX_DEPTH) throw error("nesting is too deep")
    }

    private fun parseObject(): JsonValue {
        enter()
        i++
        val fields = LinkedHashMap<String, JsonValue>()
        // 比較用の形（NFD）→ 最初の綴り。正規等価なキーは最初の綴りで後の値を持つ（Swift と同じ）。
        val spellings = HashMap<String, String>()
        skipWhitespace()
        if (i < s.length && s[i] == '}') {
            i++
            depth--
            return JsonValue.Object(fields)
        }
        while (true) {
            skipWhitespace()
            if (i >= s.length || s[i] != '"') throw error("expected key")
            val key = parseString()
            // 結合文字の長い並びのキーは断る（正規等価でキーをまとめる正規化が並びの長さの 2 乗の時間かかる。仕様 7 節、#544）。
            if (JsonKeys.exceedsCombiningRun(key)) {
                throw error("an object key has more than ${JsonKeys.MAX_COMBINING_RUN} combining marks in a row")
            }
            skipWhitespace()
            if (i >= s.length || s[i] != ':') throw error("expected ':'")
            i++
            skipWhitespace()
            val spelling = spellings.getOrPut(JsonKeys.canonical(key)) { key }
            fields[spelling] = parseValue()
            skipWhitespace()
            if (i >= s.length) throw error("unexpected end")
            when (s[i]) {
                ',' -> i++
                '}' -> {
                    i++
                    depth--
                    return JsonValue.Object(fields)
                }
                else -> throw error("expected ',' or '}'")
            }
        }
    }

    private fun parseArray(): JsonValue {
        enter()
        i++
        val items = ArrayList<JsonValue>()
        skipWhitespace()
        if (i < s.length && s[i] == ']') {
            i++
            depth--
            return JsonValue.Array(items)
        }
        while (true) {
            skipWhitespace()
            items += parseValue()
            skipWhitespace()
            if (i >= s.length) throw error("unexpected end")
            when (s[i]) {
                ',' -> i++
                ']' -> {
                    i++
                    depth--
                    return JsonValue.Array(items)
                }
                else -> throw error("expected ',' or ']'")
            }
        }
    }

    private fun parseString(): String {
        i++ // "
        val out = StringBuilder()
        while (i < s.length) {
            val c = s[i]
            when {
                c == '"' -> {
                    i++
                    return replaceLoneSurrogates(out)
                }
                c.code < 0x20 -> throw error("control character in string")
                c == '\\' -> {
                    if (i + 1 >= s.length) throw error("unexpected end")
                    val e = s[i + 1]
                    i += 2
                    when (e) {
                        '"' -> out.append('"')
                        '\\' -> out.append('\\')
                        '/' -> out.append('/')
                        'b' -> out.append('\b')
                        'f' -> out.append('\u000C')
                        'n' -> out.append('\n')
                        'r' -> out.append('\r')
                        't' -> out.append('\t')
                        'u' -> {
                            if (i + 4 > s.length) throw error("invalid \\u escape")
                            var v = 0
                            for (k in 0 until 4) {
                                val d = hexValue(s[i + k]) ?: throw error("invalid \\u escape")
                                v = v * 16 + d
                            }
                            out.append(v.toChar())
                            i += 4
                        }
                        else -> throw error("invalid escape")
                    }
                }
                else -> {
                    out.append(c)
                    i++
                }
            }
        }
        throw error("unterminated string")
    }

    private fun parseNumber(): Double {
        val start = i
        fun digits(): Int {
            val from = i
            while (i < s.length && s[i] in '0'..'9') i++
            return i - from
        }
        if (i < s.length && s[i] == '-') i++
        if (i >= s.length) throw error("invalid number")
        if (s[i] == '0') {
            i++
        } else if (digits() == 0) {
            throw error("invalid number")
        }
        if (i < s.length && s[i] == '.') {
            i++
            if (digits() == 0) throw error("invalid number")
        }
        if (i < s.length && (s[i] == 'e' || s[i] == 'E')) {
            i++
            if (i < s.length && (s[i] == '+' || s[i] == '-')) i++
            if (digits() == 0) throw error("invalid number")
        }
        val value = s.substring(start, i).toDouble()
        if (!value.isFinite()) throw error("number out of range")
        return value
    }

    companion object {
        /** 入れ子の深さの上限。これを超える JSON はエラー（スタックの溢れを防ぐ）。 */
        const val MAX_DEPTH: Int = 512

        fun parse(text: String): JsonValue {
            val parser = JsonParser(text)
            if (text.startsWith("﻿")) parser.i = 1
            parser.skipWhitespace()
            val value = parser.parseValue()
            parser.skipWhitespace()
            if (parser.i != text.length) throw parser.error("unexpected trailing characters")
            return value
        }

        private fun hexValue(c: Char): Int? = when (c) {
            in '0'..'9' -> c - '0'
            in 'a'..'f' -> c - 'a' + 10
            in 'A'..'F' -> c - 'A' + 10
            else -> null
        }

        /** 対になっていないサロゲートを U+FFFD に置き換える。 */
        fun replaceLoneSurrogates(sb: CharSequence): String {
            val out = StringBuilder(sb.length)
            var k = 0
            while (k < sb.length) {
                val c = sb[k]
                if (Character.isHighSurrogate(c) && k + 1 < sb.length && Character.isLowSurrogate(sb[k + 1])) {
                    out.append(c).append(sb[k + 1])
                    k += 2
                    continue
                }
                out.append(if (Character.isSurrogate(c)) '�' else c)
                k++
            }
            return out.toString()
        }
    }
}
