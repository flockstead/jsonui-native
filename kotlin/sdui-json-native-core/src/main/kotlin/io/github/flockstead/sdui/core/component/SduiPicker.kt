package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.expression.SduiTemplate
import io.github.flockstead.sdui.core.style.PropReader

/**
 * `picker` の `options`（13.1 節）。無い・`null` は空。配列でなければ報告して空。要素は `{value, label}` で、読めない要素・
 * `value` が前の要素と等しい要素は報告して除く。[SduiComponent.Picker.MAX_OPTIONS] を超えた分は `options` に 1 回報告して読まない。
 */
internal fun PropReader.pickerOptions(): List<SduiComponent.Picker.Option> {
    val items = read("options", "an array of {value, label}") { it.arrayValue } ?: return emptyList()
    val cap = SduiComponent.Picker.MAX_OPTIONS
    if (items.size > cap) reportAt("options", "at most $cap options")
    val options = mutableListOf<SduiComponent.Picker.Option>()
    // 式の `==` で等しい値を同じキーにする（描き直しのたびに読むので、前の要素すべてとは比べない）。
    // 文字列はコードポイントの並び（String の equals）、数値は -0 と 0 を同じに。文字列と数値（"1" と 1）は別。
    val seen = HashSet<JsonValue>()
    for ((i, item) in items.take(cap).withIndex()) {
        val fields = item.objectValue
        if (fields == null) {
            reportAt("options.$i", "expected {value, label}")
            continue
        }
        val value = fields["value"] ?: JsonValue.Null
        if (value !is JsonValue.Str && value !is JsonValue.Number && value !is JsonValue.Bool) {
            reportAt("options.$i.value", "expected a string, number or bool")
            continue
        }
        val key = if (value is JsonValue.Number && value.value == 0.0) JsonValue.Number(0.0) else value
        if (!seen.add(key)) {
            reportAt("options.$i.value", "the same value is already an option")
            continue
        }
        val label = when (val raw = fields["label"]) {
            null, JsonValue.Null -> SduiTemplate.embed(value)
            is JsonValue.Array, is JsonValue.Object -> {
                reportAt("options.$i.label", "expected a string, number or bool")
                SduiTemplate.embed(value)
            }
            else -> SduiTemplate.embed(raw)
        }
        options += SduiComponent.Picker.Option(value, label)
    }
    return options
}
