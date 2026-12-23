package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIDate
import io.github.flockstead.jsonui.core.component.JsonUISliderThumb
import io.github.flockstead.jsonui.core.component.dismisses
import io.github.flockstead.jsonui.core.component.drawerWidth
import io.github.flockstead.jsonui.core.component.isOpen
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/inputs/` の表。Swift 側（`InputTests`）と同じ表・同じ判定。 */
class InputTest {
    @Test
    fun inputValueTables() {
        val files = Samples.files("inputs")
        assertTrue(files.isNotEmpty(), "input tables are missing")
        for (file in files) {
            val cases = Samples.load(file)["cases"]?.arrayValue ?: fail(file.name)
            assertTrue(cases.isNotEmpty(), file.name)
            for (c in cases) {
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val issues = mutableListOf<JsonUIIssue>()
                val report: JsonUIIssueReporter = { issues += it }
                val actual: JsonValue = when (c["fn"]?.stringValue) {
                    "text" -> JsonValue.Str(JsonUIComponent.TextField.text(c["value"] ?: JsonValue.Null, "props.bind", report))
                    "isOn" -> JsonValue.Bool(JsonUIComponent.Toggle.isOn(c["value"] ?: JsonValue.Null, "props.bind", report))
                    "selected" -> {
                        val options = (c["options"]?.arrayValue ?: fail("$name: options")).map { JsonUIComponent.Picker.Option(it, "") }
                        JsonUIComponent.Picker.selectedIndex(c["value"] ?: JsonValue.Null, options, "props.bind", report)
                            ?.let { JsonValue.Number(it.toDouble()) } ?: JsonValue.Null
                    }
                    "select" -> {
                        val options = (c["options"]?.arrayValue ?: fail("$name: options")).map { JsonUIComponent.Picker.Option(it, "") }
                        val index = c["index"]?.numberValue?.toInt() ?: fail("$name: index")
                        val written = JsonUIComponent.Picker(bind = null, options = options).select(index, c["value"] ?: JsonValue.Null)
                        // 書かない（null）と null を書く（JsonValue.Null）を分けて見る。
                        if (c["written"]?.boolValue == false) {
                            assertNull(written, "$name: must not write")
                            continue
                        }
                        written ?: fail("$name: must write")
                    }
                    "date" -> JsonUIComponent.DatePicker.date(c["value"] ?: JsonValue.Null, "props.bind", report)
                        ?.let { JsonValue.Str(it.toString()) } ?: JsonValue.Null
                    "pickDate" -> {
                        val picked = c["picked"]?.stringValue?.let(JsonUIDate::parse) ?: fail("$name: picked")
                        val picker = JsonUIComponent.DatePicker(
                            bind = null,
                            min = day(c["min"], name),
                            max = day(c["max"], name),
                        )
                        picker.select(picked, c["value"] ?: JsonValue.Null)?.let { JsonValue.Str(it) } ?: JsonValue.Null
                    }
                    "display" -> {
                        // props から読む（format・locale の報告の場所も確かめる）。
                        val props = mutableMapOf<String, JsonValue>("bind" to JsonValue.Str("d"))
                        c["format"]?.takeIf { !it.isNull }?.let { props["format"] = it }
                        c["locale"]?.takeIf { !it.isNull }?.let { props["locale"] = it }
                        val picker = JsonUIComponent.resolve("datePicker", props, "props", null, report) as? JsonUIComponent.DatePicker
                            ?: fail("$name: not a date picker")
                        JsonValue.Str(picker.display(day(c["value"], name) ?: fail("$name: value")))
                    }
                    "opening" -> {
                        val picker = JsonUIComponent.DatePicker(bind = null, min = day(c["min"], name), max = day(c["max"], name))
                        val range = picker.pickableRange
                        JsonValue.Object(
                            mapOf(
                                "day" to JsonValue.Str(picker.openingDay(day(c["value"], name), day(c["today"], name)).toString()),
                                "lower" to JsonValue.Str(range.start.toString()),
                                "upper" to JsonValue.Str(range.endInclusive.toString()),
                            ),
                        )
                    }
                    "page" -> {
                        val count = c["count"]?.numberValue?.toInt() ?: fail("$name: count")
                        JsonValue.Number(JsonUIComponent.Pager.page(c["value"] ?: JsonValue.Null, count, "props.bind", report).toDouble())
                    }
                    "accept" -> {
                        val field = JsonUIComponent.TextField(bind = null, maxLength = c["maxLength"]?.numberValue?.toInt())
                        val composing = c["composing"]?.boolValue ?: fail("$name: composing")
                        val result = field.accept(c["input"]?.stringValue ?: fail(name), c["current"]?.stringValue ?: fail(name), composing)
                        JsonValue.Object(
                            mapOf(
                                "write" to (result.write?.let { JsonValue.Str(it) } ?: JsonValue.Null),
                                "revert" to (result.revert?.let { JsonValue.Str(it) } ?: JsonValue.Null),
                            ),
                        )
                    }
                    "syncsDisplay" -> JsonValue.Bool(
                        JsonUIComponent.TextField.syncsDisplay(
                            c["shown"]?.stringValue ?: fail(name),
                            c["value"]?.stringValue ?: fail(name),
                            c["composing"]?.boolValue ?: fail("$name: composing"),
                            c["outside"]?.boolValue ?: fail("$name: outside"),
                        ),
                    )
                    "settle" -> {
                        val count = c["count"]?.numberValue?.toInt() ?: fail("$name: count")
                        val settled = c["settled"]?.numberValue?.toInt() ?: fail("$name: settled")
                        val bound = c["bound"]?.boolValue ?: fail("$name: bound")
                        JsonUIComponent.Pager.settle(settled, c["value"] ?: JsonValue.Null, count, bound)
                            ?.let { JsonValue.Number(it.toDouble()) } ?: JsonValue.Null
                    }
                    "sliderValue", "sliderBounds", "slide", "slideThumb", "nudge" -> {
                        val slider = slider(c, name, report)
                        val current = c["value"] ?: JsonValue.Null
                        val thumb = c["thumb"]?.stringValue?.let { t -> JsonUISliderThumb.entries.firstOrNull { it.rawValue == t } ?: fail("$name: thumb") }
                        val result = when (c["fn"]?.stringValue) {
                            "sliderValue" -> JsonValue.Number(slider.value(current, "props.bind", report))
                            "sliderBounds" -> slider.bounds(current, "props.bind", report).let {
                                JsonValue.Array(listOf(JsonValue.Number(it.start), JsonValue.Number(it.endInclusive)))
                            }
                            "slide" -> slider.slide(c["raw"]?.numberValue ?: fail("$name: raw"), current) ?: JsonValue.Null
                            "slideThumb" -> slider.slide(thumb ?: fail("$name: thumb"), c["raw"]?.numberValue ?: fail("$name: raw"), current) ?: JsonValue.Null
                            else -> slider.nudge(thumb, c["up"]?.boolValue ?: fail("$name: up"), current) ?: JsonValue.Null
                        }
                        // 0 は符号も比べる（-0 を書かない・出さない）。
                        val numbers = (result.arrayValue ?: listOf(result)).mapNotNull { it.numberValue }
                        assertTrue(numbers.none { it == 0.0 && 1.0 / it < 0 }, "$name: -0")
                        result
                    }
                    "nearestThumb" -> {
                        fun n(key: String) = c[key]?.numberValue ?: fail("$name: $key")
                        JsonUIComponent.Slider.nearestThumb(n("x"), n("lower"), n("upper"))?.let { JsonValue.Str(it.rawValue) } ?: JsonValue.Null
                    }
                    "thumbMovingBy" -> JsonUIComponent.Slider.thumbMovingBy(
                        c["dx"]?.numberValue ?: fail("$name: dx"),
                        c["rightToLeft"]?.boolValue ?: fail("$name: rightToLeft"),
                    )?.let { JsonValue.Str(it.rawValue) } ?: JsonValue.Null
                    "release" -> JsonValue.Bool(
                        JsonUIComponent.Slider.shouldRunOnChange(c["start"] ?: JsonValue.Null, c["end"] ?: JsonValue.Null),
                    )
                    "edit" -> {
                        val field = JsonUIComponent.TextField(bind = null, maxLength = c["maxLength"]?.numberValue?.toInt())
                        field.edit(c["input"]?.stringValue ?: fail(name), c["current"]?.stringValue ?: fail(name))?.let { JsonValue.Str(it) } ?: JsonValue.Null
                    }
                    "panelOpen" -> JsonValue.Bool(JsonUIComponent.Panel.isOpen(c["value"] ?: fail("$name: value"), "props.bind", report))
                    "panelDismiss" -> JsonValue.Bool(
                        JsonUIComponent.Panel.dismisses(c["value"] ?: fail("$name: value"), c["bound"]?.boolValue ?: fail("$name: bound")),
                    )
                    "drawerWidth" -> JsonValue.Number(JsonUIComponent.Panel.drawerWidth(number(c["windowWidth"], name)))
                    else -> fail("$name: unknown fn")
                }
                val expected = c["expected"] ?: JsonValue.Null
                assertTrue(actual.strictlyEquals(expected), "$name: $actual, expected $expected")
                assertEquals(
                    c["issues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }.sorted(),
                    issues.map { "${it.code.rawValue}@${it.location}" }.sorted(),
                    name,
                )
            }
        }
    }

    /** 表の `props` から `slider` を読む（`bind` は足す。props の読み方の報告も [report] に流す）。 */
    private fun slider(c: JsonValue, name: String, report: JsonUIIssueReporter): JsonUIComponent.Slider {
        val props = (c["props"]?.objectValue ?: fail("$name: props")) + ("bind" to JsonValue.Str("v"))
        return JsonUIComponent.resolve("slider", props, "props", null, report) as? JsonUIComponent.Slider ?: fail("$name: not a slider")
    }

    /** 表の日付（`null` は指定なし）。読めない文字列は表の誤りとして失敗にする（黙って指定なしにしない）。 */
    private fun day(value: JsonValue?, name: String): JsonUIDate? {
        if (value == null || value.isNull) return null
        return value.stringValue?.let(JsonUIDate::parse) ?: fail("$name: bad date in the table")
    }

    // 数か、"Infinity" / "-Infinity" / "NaN" と書いた数。書き忘れは失敗にする。
    private fun number(value: JsonValue?, label: String): Double = when (value) {
        is JsonValue.Number -> value.value
        JsonValue.Str("Infinity") -> Double.POSITIVE_INFINITY
        JsonValue.Str("-Infinity") -> Double.NEGATIVE_INFINITY
        JsonValue.Str("NaN") -> Double.NaN
        else -> fail("$label: not a number")
    }
}
