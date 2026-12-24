package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.component.SduiCalendarMonth
import io.github.flockstead.sdui.core.component.SduiCalendarSelection
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** 共有の表 `schema/samples/calendar/behavior.json`（月のカレンダーの振る舞い）と、模型が決めた `model-random.json`。Swift の `CalendarTests` と同じ。 */
class CalendarTest {
    @Test
    fun behaviorTable() {
        // 手で書いた表と、Lean の模型（formal/calendar）が期待値を決めた表。
        val files = Samples.files("calendar").filter { it.name == "behavior.json" || it.name == "model-random.json" }
        assertEquals(2, files.size, "calendar tables")
        val cases = files.flatMap { Samples.load(it)["cases"]?.arrayValue ?: fail("${it.name}: cases") }
        assertTrue(cases.size > 50, "cases")
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val props = (c["props"]?.objectValue ?: emptyMap()) + ("bind" to JsonValue.Str("d"))
            val calendar = SduiComponent.resolve("calendar", props, "props", report = null) as? SduiComponent.Calendar ?: fail("$name: not a calendar")
            fun day(key: String): SduiDate = c[key]?.stringValue?.let(SduiDate::parse) ?: fail("$name: $key")
            fun month(key: String): SduiCalendarMonth = c[key]?.stringValue?.let(SduiCalendarMonth::parse) ?: fail("$name: $key")
            fun selection(s: SduiCalendarSelection?): JsonValue = s?.let {
                JsonValue.Object(mapOf("start" to JsonValue.Str(it.start.toString()), "end" to (it.end?.let { e -> JsonValue.Str(e.toString()) } ?: JsonValue.Null)))
            } ?: JsonValue.Null
            val issues = mutableListOf<SduiIssue>()
            val report: SduiIssueReporter = { issues += it }
            val actual: JsonValue = when (c["fn"]?.stringValue) {
                "selection" -> selection(calendar.selection(c["value"] ?: JsonValue.Null, "bind", report))
                "selectable" -> JsonValue.Bool(calendar.isSelectable(day("day")))
                "select" -> calendar.select(day("day"), c["current"] ?: JsonValue.Null) ?: JsonValue.Null
                "mark" -> {
                    val o = c["selection"]?.objectValue
                    val s = o?.get("start")?.stringValue?.let(SduiDate::parse)?.let { SduiCalendarSelection(it, o["end"]?.stringValue?.let(SduiDate::parse)) }
                    JsonValue.Str(calendar.mark(day("day"), s).rawValue)
                }
                "weeks" -> JsonValue.Array(
                    calendar.weeks(month("month")).map { week -> JsonValue.Array(week.map { d -> d?.let { JsonValue.Number(it.day.toDouble()) } ?: JsonValue.Null }) },
                )
                "opening" -> {
                    val s = calendar.selection(c["value"] ?: JsonValue.Null, "bind", null)
                    JsonValue.Str(calendar.openingMonth(s, c["deviceToday"]?.stringValue?.let(SduiDate::parse)).toString())
                }
                "move" -> calendar.month(month("month"), c["delta"]?.numberValue?.toInt() ?: fail("$name: delta"))
                    ?.let { JsonValue.Str(it.toString()) } ?: JsonValue.Null
                "names" -> JsonValue.Object(
                    mapOf(
                        "weekdays" to JsonValue.Array(calendar.weekdayNames.map { JsonValue.Str(it) }),
                        "title" to JsonValue.Str(calendar.title(month("month"))),
                        "spoken" to JsonValue.Str(calendar.accessibilityLabel(day("day"))),
                        "previous" to JsonValue.Str(calendar.previousMonthLabel),
                        "next" to JsonValue.Str(calendar.nextMonthLabel),
                    ),
                )
                else -> fail("$name: unknown fn")
            }
            assertEquals(c["expect"] ?: JsonValue.Null, actual, name)
            assertEquals(c["issues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }, issues.map { "${it.code.rawValue}@${it.location}" }, name)
        }
    }

    /** 月の足し算は、Int の端でも落ちない。 */
    @Test
    fun monthAddingDoesNotOverflow() {
        val month = SduiCalendarMonth.of(2026, 12) ?: fail("month")
        assertNull(month.adding(Int.MAX_VALUE))
        assertNull(month.adding(Int.MIN_VALUE))
    }
}
