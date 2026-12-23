package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.style.PropReader

/**
 * `datePicker` の `format`・`locale`（`docs/spec/schema-v1.md` の 13.1 節）。選んでいる日を、書式の文字列どおりに出します。
 *
 * 端末のロケール・暦・タイムゾーンは使わず、書式と言語（`locale`）だけで結果が決まります（同じ JSON なら iOS と Android で
 * 同じ文字列になるように）。書式は Unicode の日付の書式の一部です。
 *
 * - `y`: 年（`y` は 0 を詰めない、`yy` は下 2 桁、`yyy`・`yyyy` はその桁数まで 0 を詰める）
 * - `M`: 月（`M`・`MM` は数字、`MMM` は短い名前、`MMMM` は長い名前）
 * - `d`: 日（`d`・`dd`）
 * - `E`: 曜日（`E`〜`EEE` は短い名前、`EEEE` は長い名前）
 * - `'…'` の中はそのまま出す（`''` は `'` 1 つ）。ほかの ASCII の英字は使えない。英字でない文字はそのまま出す。
 *
 * 作るときは [parse]。
 */
public class JsonUIDateFormat private constructor(
    /** 読んだ書式の文字列。 */
    public val pattern: String,
    /** 月・曜日の名前の言語（`locale`）。 */
    public val language: Language,
    private val tokens: List<Token>,
) {
    /** 月・曜日の名前の言語。 */
    public enum class Language(public val rawValue: String) {
        EN("en"),
        JA("ja"),
        ;

        public companion object {
            /**
             * 言語のタグ（`"ja"`・`"ja-JP"`・`"en_US"` など）の最初の部分を、ASCII の大文字小文字を区別せずに読みます。
             * 対応していない言語・空の文字列は `null`。
             */
            public fun of(tag: String): Language? {
                val primary = StringBuilder()
                for (c in tag) {
                    if (c == '-' || c == '_') break
                    // ASCII の大文字だけを小文字にする（端末のロケールに左右されないように）。
                    primary.append(if (c in 'A'..'Z') c + ('a' - 'A') else c)
                }
                val text = primary.toString()
                return entries.firstOrNull { it.rawValue == text }
            }
        }
    }

    private sealed interface Token {
        data class Literal(val text: String) : Token
        data class Year(val count: Int) : Token
        data class Month(val count: Int) : Token
        data class Day(val count: Int) : Token
        data class Weekday(val count: Int) : Token

        // 時刻（`formatDate` の書式だけで使える。5.4 節）。
        data class Hour24(val count: Int) : Token

        data class Hour12(val count: Int) : Token

        data class Minute(val count: Int) : Token

        data class Second(val count: Int) : Token

        data object DayPeriod : Token
    }

    /** [date] を書式どおりの文字列にします。 */
    public fun format(date: JsonUIDate): String = format(date, 0, 0, 0)

    /** 日付と時刻（[hour] は 0〜23、[minute]・[second] は 0〜59）を書式どおりの文字列にします。 */
    internal fun format(date: JsonUIDate, hour: Int, minute: Int, second: Int): String {
        val out = StringBuilder()
        for (token in tokens) {
            when (token) {
                is Token.Literal -> out.append(token.text)
                // `yy` は下 2 桁。ほかは count 桁まで 0 を詰める（`y` は詰めない）。
                is Token.Year -> out.append(if (token.count == 2) pad(date.year % 100, 2) else pad(date.year, token.count))
                is Token.Month -> out.append(if (token.count <= 2) pad(date.month, token.count) else monthName(date.month, token.count == 4))
                is Token.Day -> out.append(pad(date.day, token.count))
                is Token.Weekday -> out.append(weekdayName(date.weekday, token.count == 4))
                is Token.Hour24 -> out.append(pad(hour, token.count))
                // 12 時間制は 0 時・12 時を 12 と書く。
                is Token.Hour12 -> out.append(pad(if (hour % 12 == 0) 12 else hour % 12, token.count))
                is Token.Minute -> out.append(pad(minute, token.count))
                is Token.Second -> out.append(pad(second, token.count))
                Token.DayPeriod -> out.append(
                    when (language) {
                        Language.EN -> if (hour < 12) "AM" else "PM"
                        Language.JA -> if (hour < 12) "午前" else "午後"
                    },
                )
            }
        }
        return out.toString()
    }

    // 月は 1〜12、曜日は 0〜6（JsonUIDate の不変条件）なので、添字は配列の中に収まる。
    private fun monthName(month: Int, long: Boolean): String = when (language) {
        Language.EN -> EN_MONTHS[month - 1].let { if (long) it else it.take(3) }
        Language.JA -> "${month}月"
    }

    private fun weekdayName(weekday: Int, long: Boolean): String = when (language) {
        Language.EN -> EN_WEEKDAYS[weekday].let { if (long) it else it.take(3) }
        Language.JA -> if (long) JA_WEEKDAYS[weekday] + "曜日" else JA_WEEKDAYS[weekday]
    }

    override fun equals(other: Any?): Boolean = other is JsonUIDateFormat && pattern == other.pattern && language == other.language

    override fun hashCode(): Int = pattern.hashCode() * 31 + language.hashCode()

    override fun toString(): String = "JsonUIDateFormat($pattern, ${language.rawValue})"

    public companion object {
        private val EN_MONTHS = listOf(
            "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
        )
        private val EN_WEEKDAYS = listOf("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")
        private val JA_WEEKDAYS = listOf("日", "月", "火", "水", "木", "金", "土")

        private fun pad(n: Int, width: Int): String = n.toString().padStart(width, '0')

        /** 書式の文字列を読みます。使えない英字・字数（`MMMMM` など）・閉じていない `'`・空の文字列は `null`。 */
        public fun parse(pattern: String, language: Language = Language.EN): JsonUIDateFormat? = parse(pattern, language, allowsTime = false)

        /** [allowsTime] なら、時刻の字（`H`・`h`・`m`・`s`・`a`）も読む（`formatDate`）。`datePicker` の書式では使えない。 */
        internal fun parse(pattern: String, language: Language, allowsTime: Boolean): JsonUIDateFormat? {
            if (pattern.isEmpty()) return null
            val tokens = mutableListOf<Token>()
            val literal = StringBuilder()
            fun flush() {
                if (literal.isNotEmpty()) tokens += Token.Literal(literal.toString())
                literal.clear()
            }
            var i = 0
            while (i < pattern.length) {
                val c = pattern[i]
                if (c == '\'') {
                    // `''` は `'` 1 つ。`'…'` の中はそのまま（中の `''` も `'` 1 つ）。
                    if (i + 1 < pattern.length && pattern[i + 1] == '\'') {
                        literal.append('\'')
                        i += 2
                        continue
                    }
                    i += 1
                    var closed = false
                    while (i < pattern.length) {
                        if (pattern[i] == '\'') {
                            if (i + 1 < pattern.length && pattern[i + 1] == '\'') {
                                literal.append('\'')
                                i += 2
                                continue
                            }
                            closed = true
                            i += 1
                            break
                        }
                        literal.append(pattern[i])
                        i += 1
                    }
                    if (!closed) return null
                    continue
                }
                if (c !in 'A'..'Z' && c !in 'a'..'z') {
                    // サロゲートの組もそのまま 1 文字ずつ写す（並びは変わらない）。
                    literal.append(c)
                    i += 1
                    continue
                }
                var count = 1
                while (i + count < pattern.length && pattern[i + count] == c) count += 1
                val token = when {
                    c == 'y' && count in 1..4 -> Token.Year(count)
                    c == 'M' && count in 1..4 -> Token.Month(count)
                    c == 'd' && count in 1..2 -> Token.Day(count)
                    c == 'E' && count in 1..4 -> Token.Weekday(count)
                    allowsTime && c == 'H' && count in 1..2 -> Token.Hour24(count)
                    allowsTime && c == 'h' && count in 1..2 -> Token.Hour12(count)
                    allowsTime && c == 'm' && count in 1..2 -> Token.Minute(count)
                    allowsTime && c == 's' && count in 1..2 -> Token.Second(count)
                    allowsTime && c == 'a' && count == 1 -> Token.DayPeriod
                    else -> return null
                }
                flush()
                tokens += token
                i += count
            }
            flush()
            return JsonUIDateFormat(pattern, language, tokens)
        }
    }
}

/** 曜日。0 が日曜、6 が土曜（先発グレゴリオ暦で数える）。 */
public val JsonUIDate.weekday: Int
    get() {
        // Sakamoto の方法。年は 1〜9999 なので、途中の値は負にならない。
        val offsets = intArrayOf(0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4)
        val y = if (month < 3) year - 1 else year
        return (y + y / 4 - y / 100 + y / 400 + offsets[month - 1] + day) % 7
    }

/** `datePicker` の `format`・`locale`。`format` が無ければ `null`（`"YYYY-MM-DD"` で出す）。読めなければ報告して `null`。`locale` が読めなければ報告して `en`。 */
internal fun PropReader.dateFormat(): JsonUIDateFormat? {
    val language = read("locale", "a language tag such as \"ja\" or \"en\"") { v -> v.stringValue?.let(JsonUIDateFormat.Language::of) }
        ?: JsonUIDateFormat.Language.EN
    return read("format", "a date format such as \"M/d (E)\" (letters y, M, d and E)") { v ->
        v.stringValue?.let { JsonUIDateFormat.parse(it, language) }
    }
}
