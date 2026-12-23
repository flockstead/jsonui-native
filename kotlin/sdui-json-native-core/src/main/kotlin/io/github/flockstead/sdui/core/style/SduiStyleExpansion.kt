package io.github.flockstead.sdui.core.style

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter

/** [SduiStyle.expand] の中身（仕様 15.1 節）。 */
internal fun expandStyles(
    props: Map<String, JsonValue>,
    type: String,
    location: String,
    theme: SduiTheme?,
    report: SduiIssueReporter?,
): Map<String, JsonValue> {
    val defaults = SduiTheme.defaultStyles(type, theme)
    val at = "$location.${SduiStyle.STYLE_KEY}"
    val references = props[SduiStyle.STYLE_KEY]?.let { styleReferences(it, at, report) }
    if (defaults.isEmpty() && references == null) return props
    val merged = linkedMapOf<String, JsonValue>()
    for (style in defaults) merged.putAll(style)
    val fromReferences = mutableSetOf<String>()
    for ((name, itemAt) in references.orEmpty()) {
        val style = theme?.style(name)
        if (style == null) {
            report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, itemAt, "expected a @style/ token defined in the theme"))
            continue
        }
        merged.putAll(style)
        fromReferences += style.keys
    }
    // 組み込みの既定の文字の大きさ・太さは、後ろ（props.style・ノード）に typography か、面の見た目（background・border・material）が
    // あれば重ねない（typography を効かせる。見た目を書いたボタンは両 OS で同じ文字にする。仕様 15.2 節）。
    fun written(key: String): Boolean = (props[key]?.let { !it.isNull } ?: false) || key in fromReferences
    if (theme?.defaults?.containsKey(type) != true && (listOf("typography") + STANDARD_DROP_TRIGGERS).any(::written)) {
        for (key in listOf("fontSize", "fontWeight")) if (key !in fromReferences) merged.remove(key)
    }
    for ((key, value) in props) {
        if (references != null && key == SduiStyle.STYLE_KEY) continue
        if (value.isNull && key in merged) continue
        merged[key] = value
    }
    return merged
}

/** ノードか `props.style` に書くと、組み込みの既定の文字の大きさ・太さを重ねなくなる面の見た目のキー（仕様 15.2 節）。 */
private val STANDARD_DROP_TRIGGERS = listOf("background", "border", "material")

private const val PREFIX = "@style/"

/** `props.style` の値が名前付きのスタイルの参照なら、名前（`@style/` の後ろ。空のこともある）と場所の列。参照でなければ `null`。 */
private fun styleReferences(value: JsonValue, at: String, report: SduiIssueReporter?): List<Pair<String, String>>? {
    fun name(item: JsonValue): String? = item.stringValue?.takeIf { it.startsWith(PREFIX) }?.substring(PREFIX.length)
    return when (value) {
        is JsonValue.Str -> name(value)?.let { listOf(it to at) }
        is JsonValue.Array -> {
            val names = mutableListOf<Pair<String, String>>()
            for ((i, item) in value.items.withIndex()) {
                if (item.isNull) continue
                names += (name(item) ?: return null) to "$at.$i"
            }
            when {
                names.isEmpty() -> null
                names.size > SduiStyle.MAX_STYLE_REFERENCES -> {
                    report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, at, "too many styles (up to ${SduiStyle.MAX_STYLE_REFERENCES})"))
                    names.take(SduiStyle.MAX_STYLE_REFERENCES)
                }
                else -> names
            }
        }
        else -> null
    }
}
