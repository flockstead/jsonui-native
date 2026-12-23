package io.github.flockstead.jsonui.core.testing

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIDate

/**
 * 画面のテストの `input` で、描画では選べない日を入れようとしていれば、その日（文言用）を返す（仕様 `docs/spec/screen-tests.md`、#1479）。
 * - `calendar`（1 日）：`"YYYY-MM-DD"` の値が押せない日（`min`〜`max` の外・`disabledDates`）。
 * - `calendar`（範囲）：`{start, end}` の始まり・終わりのどちらかが押せない日、終わりが始まりより前、間に `disabledDates` がある。
 * - `datePicker`：`"YYYY-MM-DD"` の値が `min`〜`max` の外。
 * 日付として読めない値・ほかの部品は見ない（値は変換せずにそのまま書く）。
 */
internal fun unselectableDate(type: String, props: Map<String, JsonValue>, location: String, value: JsonValue): String? {
    if (type != "calendar" && type != "datePicker") return null
    fun day(v: JsonValue?): JsonUIDate? = v?.stringValue?.let(JsonUIDate::parse)
    return when (val c = JsonUIComponent.resolve(type, props, location, report = null)) {
        is JsonUIComponent.Calendar -> if (!c.isRange) {
            day(value)?.takeIf { !c.isSelectable(it) }?.toString()
        } else {
            val fields = value.objectValue ?: return null
            val start = day(fields["start"])
            val end = day(fields["end"])
            when {
                start != null && !c.isSelectable(start) -> start.toString()
                end != null && !c.isSelectable(end) -> end.toString()
                start != null && end != null && (end < start || c.disabledDates.any { it > start && it < end }) -> "$start〜$end"
                else -> null
            }
        }
        is JsonUIComponent.DatePicker -> day(value)?.takeIf { d -> c.min?.let { d < it } == true || c.max?.let { d > it } == true }?.toString()
        else -> null
    }
}
