package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUICalendarMonth
import io.github.flockstead.jsonui.core.component.JsonUICalendarSelection
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIDate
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
            val calendar = JsonUIComponent.resolve("calendar", props, "props", report = null) as? JsonUIComponent.Calendar ?: fail("$name: not a calendar")
            fun day(key: String): JsonUIDate = c[key]?.stringValue?.let(JsonUIDate::parse) ?: fail("$name: $key")
            fun month(key: String): JsonUICalendarMonth = c[key]?.stringValue?.let(JsonUICalendarMonth::parse) ?: fail("$name: $key")
            fun selection(s: JsonUICalendarSelection?): JsonValue = s?.let {
                JsonValue.Object(mapOf("start" to JsonValue.Str(it.start.toString()), "end" to (it.end?.let { e -> JsonValue.Str(e.toString()) } ?: JsonValue.Null)))
            } ?: JsonValue.Null
            val issues = mutableListOf<JsonUIIssue>()
            val report: JsonUIIssueReporter = { issues += it }
            val actual: JsonValue = when (c["fn"]?.stringValue) {
                "selection" -> selection(calendar.selection(c["value"] ?: JsonValue.Null, "bind", report))
                "selectable" -> JsonValue.Bool(calendar.isSelectable(day("day")))
                "select" -> calendar.select(day("day"), c["current"] ?: JsonValue.Null) ?: JsonValue.Null
                "mark" -> {
                    val o = c["selection"]?.objectValue
                    val s = o?.get("start")?.stringValue?.let(JsonUIDate::parse)?.let { JsonUICalendarSelection(it, o["end"]?.stringValue?.let(JsonUIDate::parse)) }
                    JsonValue.Str(calendar.mark(day("day"), s).rawValue)
                }
                "weeks" -> JsonValue.Array(
                    calendar.weeks(month("month")).map { week -> JsonValue.Array(week.map { d -> d?.let { JsonValue.Number(it.day.toDouble()) } ?: JsonValue.Null }) },
                )
                "opening" -> {
                    val s = calendar.selection(c["value"] ?: JsonValue.Null, "bind", null)
                    JsonValue.Str(calendar.openingMonth(s, c["deviceToday"]?.stringValue?.let(JsonUIDate::parse)).toString())
                }
                "move" -> calendar.month(month("month"), c["delta"]?.numberValue?.toInt() ?: fail("$name: delta"))
                    ?.let { JsonValue.Str(it.toString()) } ?: JsonValue.Null
                "names" -> JsonValue.Object(
                    mapOf(
                        "weekdays" to JsonValue.Array(calendar.weekdayNames.map { JsonValue.Str(it) }),
                        "title" to JsonValue.Str(calendar.title(month("month"))),
                        "spoken" to JsonValue.Str(calendar.accessibilityLabel(day("day"))),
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
        val month = JsonUICalendarMonth.of(2026, 12) ?: fail("month")
        assertNull(month.adding(Int.MAX_VALUE))
        assertNull(month.adding(Int.MIN_VALUE))
    }
}
