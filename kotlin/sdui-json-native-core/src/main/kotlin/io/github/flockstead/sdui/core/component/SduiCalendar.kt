package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.expression.SduiTemplate
import io.github.flockstead.sdui.core.style.PropReader

/** `calendar` で選んでいる日。1 日のときは [start] と [end] が同じ日。範囲で始まりだけ選んだ途中は [end] が `null`。 */
public data class SduiCalendarSelection(val start: SduiDate, val end: SduiDate?)

/** 升目の日に付ける選んだ印。 */
public enum class SduiCalendarMark(
    /** 表での書き方。 */
    public val rawValue: String,
) {
    /** 選んでいない。 */
    UNSELECTED("unselected"),

    /** 選んだ 1 日（範囲の始まりだけ選んだ途中、1 日の範囲も）。 */
    SINGLE("single"),

    /** 範囲の始まり。 */
    START("start"),

    /** 範囲の間。 */
    MIDDLE("middle"),

    /** 範囲の終わり。 */
    END("end"),
}

/** `calendar` の週の始まりの曜日。 */
public enum class SduiWeekStart(
    /** JSON での書き方。 */
    public val rawValue: String,
    /** [weekday] と同じ数え方（0 が日曜）。 */
    internal val weekday: Int,
) {
    SUNDAY("sunday", 0),
    MONDAY("monday", 1),
}

/** 年と月（`calendar` で出す月）。JSON では `"YYYY-MM"`。作るときは [of] か [parse]。 */
public class SduiCalendarMonth private constructor(
    public val year: Int,
    /** 1〜12。 */
    public val month: Int,
) : Comparable<SduiCalendarMonth> {
    /** [months] か月後（負なら前）の月。0001 年 1 月〜9999 年 12 月の外なら `null`。 */
    public fun adding(months: Int): SduiCalendarMonth? {
        val sum = (year.toLong() * 12 + month - 1) + months
        if (sum < 0) return null
        return of((sum / 12).toInt(), (sum % 12).toInt() + 1)
    }

    override fun compareTo(other: SduiCalendarMonth): Int = compareValuesBy(this, other, SduiCalendarMonth::year, SduiCalendarMonth::month)

    override fun equals(other: Any?): Boolean = other is SduiCalendarMonth && year == other.year && month == other.month

    override fun hashCode(): Int = year * 13 + month

    /** `"YYYY-MM"`。 */
    override fun toString(): String = SduiDate.valid(year, month, 1).toString().take(7)

    public companion object {
        /** 年（1〜9999）・月（1〜12）から作ります。範囲の外は `null`。 */
        public fun of(year: Int, month: Int): SduiCalendarMonth? =
            if (year in 1..9999 && month in 1..12) SduiCalendarMonth(year, month) else null

        /** [day] の月。 */
        public fun of(day: SduiDate): SduiCalendarMonth = SduiCalendarMonth(day.year, day.month)

        /** `"YYYY-MM"` を読みます（ASCII の数字だけ）。それ以外は `null`。 */
        public fun parse(text: String): SduiCalendarMonth? = SduiDate.parse("$text-01")?.let(::of)

        internal val FIRST = SduiCalendarMonth(1, 1)
        internal val LAST = SduiCalendarMonth(9999, 12)
    }
}

/** [SduiComponent.Calendar.selection]。Swift の `selection(of:location:report:)` と同じ。 */
internal fun calendarSelection(c: SduiComponent.Calendar, value: JsonValue, location: String, report: SduiIssueReporter?): SduiCalendarSelection? {
    if (value.isNull) return null
    fun issue(message: String) = report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, location, message))
    if (!c.isRange) {
        value.stringValue?.let(SduiDate::parse)?.let { return SduiCalendarSelection(it, it) }
        issue("a calendar shows a date as \"YYYY-MM-DD\"")
        return null
    }
    val expected = "a range calendar shows {\"start\": \"YYYY-MM-DD\", \"end\": \"YYYY-MM-DD\" or null}"
    val fields = value.objectValue
    val start = fields?.get("start")?.stringValue?.let(SduiDate::parse)
    if (fields == null || start == null) {
        issue(expected)
        return null
    }
    val rawEnd = fields["end"] ?: JsonValue.Null
    if (rawEnd.isNull) return SduiCalendarSelection(start, null)
    val end = rawEnd.stringValue?.let(SduiDate::parse)
    if (end == null) {
        issue(expected)
        return SduiCalendarSelection(start, null)
    }
    if (end < start) {
        issue("the end of a range must not be before the start")
        return SduiCalendarSelection(end, start)
    }
    return SduiCalendarSelection(start, end)
}

/** [SduiComponent.Calendar.isSelectable]。`disabled` でなく、`min`〜`max` の中で、`disabledDates` に無い日。 */
internal fun calendarSelectable(c: SduiComponent.Calendar, day: SduiDate): Boolean {
    if (c.disabled) return false
    if (c.min != null && day < c.min) return false
    if (c.max != null && day > c.max) return false
    return day !in c.disabledDates
}

/** [SduiComponent.Calendar.select]。Swift の `select(_:current:)` と同じ規則。 */
internal fun calendarSelect(c: SduiComponent.Calendar, day: SduiDate, current: JsonValue): JsonValue? {
    if (!calendarSelectable(c, day)) return null
    val next: JsonValue = if (c.isRange) {
        val now = calendarSelection(c, current, "", null)
        if (now != null && now.end == null && now.start <= day && c.disabledDates.none { it > now.start && it < day }) {
            JsonValue.Object(mapOf("start" to JsonValue.Str(now.start.toString()), "end" to JsonValue.Str(day.toString())))
        } else {
            JsonValue.Object(mapOf("start" to JsonValue.Str(day.toString()), "end" to JsonValue.Null))
        }
    } else {
        JsonValue.Str(day.toString())
    }
    return if (next == current) null else next
}

/** [SduiComponent.Calendar.mark]。 */
internal fun calendarMark(day: SduiDate, selection: SduiCalendarSelection?): SduiCalendarMark {
    if (selection == null) return SduiCalendarMark.UNSELECTED
    val end = selection.end
    if (end == null || end == selection.start) return if (day == selection.start) SduiCalendarMark.SINGLE else SduiCalendarMark.UNSELECTED
    return when {
        day == selection.start -> SduiCalendarMark.START
        day == end -> SduiCalendarMark.END
        day > selection.start && day < end -> SduiCalendarMark.MIDDLE
        else -> SduiCalendarMark.UNSELECTED
    }
}

/** [SduiComponent.Calendar.openingMonth]。選んでいる日（範囲なら始まり）・`today`・端末の今日の順に見て、送れる月に収める。 */
internal fun calendarOpeningMonth(c: SduiComponent.Calendar, selection: SduiCalendarSelection?, deviceToday: SduiDate?): SduiCalendarMonth {
    val day = selection?.start ?: c.today ?: deviceToday ?: return c.firstMonth
    return minOf(maxOf(SduiCalendarMonth.of(day), c.firstMonth), c.lastMonth)
}

/** [SduiComponent.Calendar.weeks]。週ごとに 7 つ（`weekStart` の曜日から）並べ、月の外の升は `null`。 */
internal fun calendarWeeks(c: SduiComponent.Calendar, month: SduiCalendarMonth): List<List<SduiDate?>> {
    val first = SduiDate.valid(month.year, month.month, 1)
    val blanks = (first.weekday - c.weekStart.weekday + 7) % 7
    val days = SduiDate.days(month.year, month.month)
    val cells = ArrayList<SduiDate?>()
    repeat(blanks) { cells.add(null) }
    for (d in 1..days) cells.add(SduiDate.valid(month.year, month.month, d))
    repeat((7 - cells.size % 7) % 7) { cells.add(null) }
    return cells.chunked(7)
}

/** [SduiComponent.Calendar.weekdayNames]。2023-01-01 は日曜。 */
internal fun calendarWeekdayNames(c: SduiComponent.Calendar): List<String> {
    val format = fixedFormat("E", c.language)
    return (0 until 7).map { format.format(SduiDate.valid(2023, 1, 1 + (it + c.weekStart.weekday) % 7)) }
}

/** [SduiComponent.Calendar.title]（`en` は `December 2026`、`ja` は `2026年12月`）。 */
internal fun calendarTitle(c: SduiComponent.Calendar, month: SduiCalendarMonth): String =
    fixedFormat(if (c.language == SduiDateFormat.Language.JA) "y年M月" else "MMMM y", c.language).format(SduiDate.valid(month.year, month.month, 1))

/** [SduiComponent.Calendar.accessibilityLabel]（`en` は `Saturday, December 5, 2026`、`ja` は `2026年12月5日(土)`。`labels` の文字を後ろに続ける）。 */
internal fun calendarSpoken(c: SduiComponent.Calendar, day: SduiDate): String {
    val name = fixedFormat(if (c.language == SduiDateFormat.Language.JA) "y年M月d日(E)" else "EEEE, MMMM d, y", c.language).format(day)
    val label = c.labels[day]
    return if (label.isNullOrEmpty()) name else "$name, $label"
}

/** 固定の書式（言語ごとに 1 回だけ読んで覚える）。不変条件: ここに渡す書式は `y`・`M`・`d`・`E` だけで書いてあり、いつも読める（表のテストが通る）。 */
private val FIXED_FORMATS = java.util.concurrent.ConcurrentHashMap<Pair<String, SduiDateFormat.Language>, SduiDateFormat>()

private fun fixedFormat(pattern: String, language: SduiDateFormat.Language): SduiDateFormat =
    FIXED_FORMATS.getOrPut(pattern to language) { SduiDateFormat.parse(pattern, language)!! }

/** `calendar` の `props`。`min`・`max` は `datePicker` と同じ、`locale` は `datePicker` の `locale` と同じ。 */
internal fun PropReader.calendar(): SduiComponent.Calendar {
    val (min, max) = dateRange()
    return SduiComponent.Calendar(
        bind = bind(),
        isRange = bool("range") ?: false,
        min = min,
        max = max,
        disabledDates = disabledDates(),
        labels = dateLabels(),
        weekStart = choice("weekStart", SduiWeekStart.entries) { it.rawValue } ?: SduiWeekStart.SUNDAY,
        language = read("locale", "a language tag such as \"ja\" or \"en\"") { v -> v.stringValue?.let(SduiDateFormat.Language::of) }
            ?: SduiDateFormat.Language.EN,
        today = date("today"),
        disabled = bool("disabled") ?: false,
        tint = color("tint"),
    )
}

/** `disabledDates`: `"YYYY-MM-DD"` の配列。1000 個を超えたら先に 1 回報告して 1001 個目からは読まず、読めない要素は `disabledDates.<i>` に報告して除く。 */
internal fun PropReader.disabledDates(): Set<SduiDate> {
    val list = read("disabledDates", "an array of dates as \"YYYY-MM-DD\"") { it.arrayValue } ?: return emptySet()
    val cap = SduiComponent.Calendar.MAX_DATES
    if (list.size > cap) reportAt("disabledDates", "at most $cap dates")
    val out = HashSet<SduiDate>()
    for ((i, element) in list.take(cap).withIndex()) {
        val day = element.stringValue?.let(SduiDate::parse)
        if (day != null) out.add(day) else reportAt("disabledDates.$i", "expected a date as \"YYYY-MM-DD\"")
    }
    return out
}

/**
 * `labels`: 日付（`"YYYY-MM-DD"`）→ 文字（`text` と同じ読み方）。キーは UTF-16 の順に読み、日付でないキー・配列・オブジェクトの値は
 * `labels.<キー>` に報告して除く（`null` の値は報告せずに除く）。1000 個を超えたら先に 1 回報告し、1001 個目からは読まない。
 */
internal fun PropReader.dateLabels(): Map<SduiDate, String> {
    val fields = read("labels", "an object from dates (\"YYYY-MM-DD\") to texts") { it.objectValue } ?: return emptyMap()
    val cap = SduiComponent.Calendar.MAX_DATES
    if (fields.size > cap) reportAt("labels", "at most $cap labels")
    val out = HashMap<SduiDate, String>()
    // Kotlin の String の比べ方は UTF-16 の順（Swift の utf16Less と同じ）。
    for (key in fields.keys.sorted().take(cap)) {
        val day = SduiDate.parse(key)
        if (day == null) {
            reportAt("labels.$key", "a label key is a date as \"YYYY-MM-DD\"")
            continue
        }
        when (val value = fields[key] ?: JsonValue.Null) {
            JsonValue.Null -> Unit
            is JsonValue.Array, is JsonValue.Object -> reportAt("labels.$key", "expected a string, number or bool")
            else -> out[day] = SduiTemplate.embed(value)
        }
    }
    return out
}
