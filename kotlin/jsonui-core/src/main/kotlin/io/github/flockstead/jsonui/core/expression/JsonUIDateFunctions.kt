package io.github.flockstead.jsonui.core.expression

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.component.JsonUIDate
import io.github.flockstead.jsonui.core.component.JsonUIDateFormat

/**
 * 日付と時刻を整形する組み込み関数（仕様 5.4 節の `formatDate`）。
 *
 * `formatDate(値, 書式)`・`formatDate(値, 書式, 言語)`・`formatDate(値, 書式, 言語, 時差)`。
 * 端末のロケール・暦・タイムゾーンの表は使わない（同じ JSON と state なら iOS と Android で同じ文字列になるように）。
 * 時差は `Z`・`UTC`・`±HH:MM` の決まった値だけで、夏時間の表は持たない。
 * 引数の数・型が合わない・読めない値は、ほかの関数と同じく報告なしで `null`。Swift の `JsonUIDateFunctions` と同じ。
 */
internal object JsonUIDateFunctions {
    val TABLE: Map<String, (List<JsonValue>) -> JsonValue> = mapOf(
        "formatDate" to ::formatDate,
    )

    fun formatDate(args: List<JsonValue>): JsonValue {
        if (args.size !in 2..4) return JsonValue.Null
        val text = (args[0] as? JsonValue.Str)?.value ?: return JsonValue.Null
        val pattern = (args[1] as? JsonValue.Str)?.value ?: return JsonValue.Null
        var moment = Moment.parse(text) ?: return JsonValue.Null
        var language = JsonUIDateFormat.Language.EN
        if (args.size >= 3) {
            when (val tag = args[2]) {
                JsonValue.Null -> {}
                // 対応していない言語は `en`（`datePicker` の `locale` と同じ読み方。関数なので報告はしない）。
                is JsonValue.Str -> language = JsonUIDateFormat.Language.of(tag.value) ?: JsonUIDateFormat.Language.EN
                else -> return JsonValue.Null
            }
        }
        if (args.size == 4) {
            when (val zone = args[3]) {
                JsonValue.Null -> {}
                is JsonValue.Str -> {
                    val offset = offsetMinutes(zone.value) ?: return JsonValue.Null
                    moment = moment.shifted(offset) ?: return JsonValue.Null
                }
                else -> return JsonValue.Null
            }
        }
        val format = JsonUIDateFormat.parse(pattern, language, allowsTime = true) ?: return JsonValue.Null
        return JsonValue.Str(format.format(moment.date, moment.minutes / 60, moment.minutes % 60, moment.second))
    }

    /** `Z`・`UTC`・`±HH:MM`（時は 00〜23、分は 00〜59）の時差を分で。ほかは `null`。 */
    fun offsetMinutes(zone: String): Int? {
        if (zone == "Z" || zone == "UTC") return 0
        if (zone.length != 6 || (zone[0] != '+' && zone[0] != '-') || zone[3] != ':') return null
        val h = digits(zone, 1, 2) ?: return null
        val m = digits(zone, 4, 2) ?: return null
        if (h > 23 || m > 59) return null
        return (if (zone[0] == '-') -1 else 1) * (h * 60 + m)
    }

    /** `s` の `from` から `count` 文字が ASCII の数字だけなら、その数。 */
    fun digits(s: String, from: Int, count: Int): Int? {
        if (from + count > s.length) return null
        var n = 0
        for (i in from until from + count) {
            val c = s[i]
            if (c !in '0'..'9') return null
            n = n * 10 + (c - '0')
        }
        return n
    }

    /** 読んだ日時。[offset] は値に書いてあった時差（分。日付だけ・時差の無い日時は `null`）。[minutes] はその日の 0 時からの分。 */
    data class Moment(
        val date: JsonUIDate,
        val minutes: Int,
        val second: Int,
        val offset: Int?,
        /** 小数の秒の上 3 桁（ミリ秒。書式には出さず、`timestamp` だけが使う）。 */
        val millisecond: Int = 0,
    ) {
        /** 時差 [target]（分）の時刻にする。値に時差が無ければそのまま。暦の外（年が 1〜9999 の外）に出たら `null`。 */
        fun shifted(target: Int): Moment? {
            val from = offset ?: return this
            val total = days(date).toLong() * 1440 + minutes - from + target
            val day = Math.floorDiv(total, 1440L)
            val shifted = date(day) ?: return null
            return Moment(shifted, (total - day * 1440).toInt(), second, target, millisecond)
        }

        companion object {
            /** `YYYY-MM-DD`、または `YYYY-MM-DDTHH:mm`（`:ss`・`.` と 1〜9 桁の小数の秒・`Z` か `±HH:MM` を続けてよい）。 */
            fun parse(text: String): Moment? {
                // 日付の部分は ASCII だけなので、10 文字目までを UTF-16 で切ってよい（ほかの文字があれば読めない）。
                if (text.length < 10) return null
                val date = JsonUIDate.parse(text.substring(0, 10)) ?: return null
                if (text.length == 10) return Moment(date, 0, 0, null)
                if (text.length < 16 || text[10] != 'T' || text[13] != ':') return null
                val h = digits(text, 11, 2) ?: return null
                val m = digits(text, 14, 2) ?: return null
                if (h > 23 || m > 59) return null
                var second = 0
                var millisecond = 0
                var i = 16
                if (i < text.length && text[i] == ':') {
                    second = digits(text, i + 1, 2)?.takeIf { it <= 59 } ?: return null
                    i += 3
                    if (i < text.length && text[i] == '.') {
                        // 小数の秒は、上 3 桁をミリ秒として持つ（4 桁目からは切り捨てる）。
                        var j = i + 1
                        while (j < text.length && text[j] in '0'..'9') j += 1
                        if (j - i - 1 !in 1..9) return null
                        for (k in 0 until 3) millisecond = millisecond * 10 + (if (i + 1 + k < j) text[i + 1 + k] - '0' else 0)
                        i = j
                    }
                }
                if (i == text.length) return Moment(date, h * 60 + m, second, null, millisecond)
                if (text[i] == 'U') return null
                val zone = offsetMinutes(text.substring(i)) ?: return null
                return Moment(date, h * 60 + m, second, zone, millisecond)
            }
        }
    }

    /** 1970-01-01 からの日数（先発グレゴリオ暦。H. Hinnant の days_from_civil）。 */
    fun days(date: JsonUIDate): Int {
        val y = if (date.month <= 2) date.year - 1 else date.year
        // 年は 0〜9999 なので、400 年の区切りは負にならない。
        val era = y / 400
        val yoe = y - era * 400
        val mp = if (date.month > 2) date.month - 3 else date.month + 9
        val doy = (153 * mp + 2) / 5 + date.day - 1
        val doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        return era * 146_097 + doe - 719_468
    }

    /** [days] の逆。年が 1〜9999 の外なら `null`。 */
    fun date(days: Long): JsonUIDate? {
        val z = days + 719_468
        if (z < 0 || z > Int.MAX_VALUE) return null
        val era = z / 146_097
        val doe = z - era * 146_097
        val yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365
        val doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
        val mp = (5 * doy + 2) / 153
        val day = doy - (153 * mp + 2) / 5 + 1
        val month = if (mp < 10) mp + 3 else mp - 9
        val year = yoe + era * 400 + (if (month <= 2) 1 else 0)
        return JsonUIDate.of(year.toInt(), month.toInt(), day.toInt())
    }
}
