package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.style.PropReader

/** 時刻とタイムゾーンを持たない日付（先発グレゴリオ暦。年は 1〜9999）。JSON では `"YYYY-MM-DD"`。作るときは [of] か [parse]。 */
public class JsonUIDate private constructor(
    public val year: Int,
    /** 1〜12。 */
    public val month: Int,
    /** 1〜その月の日数。 */
    public val day: Int,
) : Comparable<JsonUIDate> {
    override fun compareTo(other: JsonUIDate): Int =
        compareValuesBy(this, other, JsonUIDate::year, JsonUIDate::month, JsonUIDate::day)

    override fun equals(other: Any?): Boolean = other is JsonUIDate && year == other.year && month == other.month && day == other.day

    override fun hashCode(): Int = (year * 13 + month) * 32 + day

    /** `"YYYY-MM-DD"`。 */
    override fun toString(): String =
        "${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}"

    public companion object {
        /** 年・月・日から作ります。暦に無い日（2 月 30 日など）・範囲の外の年は `null`。 */
        public fun of(year: Int, month: Int, day: Int): JsonUIDate? {
            if (year !in 1..9999 || month !in 1..12 || day < 1 || day > days(year, month)) return null
            return JsonUIDate(year, month, day)
        }

        /** 暦にあると分かっている日から作る（定数のため）。 */
        internal fun valid(year: Int, month: Int, day: Int): JsonUIDate = JsonUIDate(year, month, day)

        /** `"YYYY-MM-DD"`（ASCII の数字だけ。年は 4 桁、月・日は 2 桁）を読みます。それ以外の形・暦に無い日は `null`。 */
        public fun parse(text: String): JsonUIDate? {
            if (text.length != 10 || text[4] != '-' || text[7] != '-') return null
            fun number(range: IntRange): Int? {
                var n = 0
                for (i in range) {
                    val c = text[i]
                    if (c !in '0'..'9') return null
                    n = n * 10 + (c - '0')
                }
                return n
            }
            val year = number(0..3) ?: return null
            val month = number(5..6) ?: return null
            val day = number(8..9) ?: return null
            return of(year, month, day)
        }

        internal fun days(year: Int, month: Int): Int = when (month) {
            2 -> if ((year % 4 == 0 && year % 100 != 0) || year % 400 == 0) 29 else 28
            4, 6, 9, 11 -> 30
            else -> 31
        }
    }
}

/** `"YYYY-MM-DD"` の日付。無い・`null` は `null`。読めなければ報告して `null`。 */
internal fun PropReader.date(key: String): JsonUIDate? = read(key, "a date as \"YYYY-MM-DD\"") { v -> v.stringValue?.let(JsonUIDate::parse) }

/** `datePicker` の `min`・`max`。`min` が `max` より後なら `max` に報告して、`max` を使わない。 */
internal fun PropReader.dateRange(): Pair<JsonUIDate?, JsonUIDate?> {
    val min = date("min")
    val max = date("max")
    if (min != null && max != null && max < min) {
        reportAt("max", "max must not be before min")
        return min to null
    }
    return min to max
}
