package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import io.github.flockstead.jsonui.core.style.JsonUIStyle
import io.github.flockstead.jsonui.core.style.JsonUITextStyle
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

class StyleNaNTest {
    @Test
    fun gradientStopsRejectNaN() {
        fun num(n: Double) = JsonValue.Number(n)
        val colors = JsonValue.Array(listOf(JsonValue.Str("#000"), JsonValue.Str("#888"), JsonValue.Str("#FFF")))
        val rows = listOf(
            "first" to listOf(num(Double.NaN), num(0.5), num(1.0)),
            "middle" to listOf(num(0.5), num(Double.NaN), num(0.2)),
            "last" to listOf(num(0.0), num(0.5), num(Double.NaN)),
        )
        for ((name, stops) in rows) {
            for (key in listOf("background", "color")) {
                val issues = mutableListOf<JsonUIIssue>()
                val linear = JsonValue.Object(mapOf("colors" to colors, "stops" to JsonValue.Array(stops)))
                val props = mapOf(key to JsonValue.Object(mapOf("linear" to linear)))
                val gradient = if (key == "background") {
                    JsonUIStyle.resolve(props, "props", null) { issues += it }.backgroundGradient
                } else {
                    JsonUITextStyle.resolve(props, "props", null) { issues += it }.colorGradient
                }
                assertEquals(listOf(0.0, 0.5, 1.0), gradient?.stops?.map { it.location }, "$key $name")
                assertEquals(listOf("invalidProp@props.$key.linear.stops"), issues.map { it.key }, "$key $name")
            }
        }
    }

    @Test
    fun gradientStopsRejectNaNFromState() {
        val document = JsonUIDocument.parse(
            JsonValue.parse(
                """{"body": {"type": "stack", "props": {"background": {"linear": {"colors": ["#000", "#FFF"], "stops": ["${'$'}{state.at}", 1]}}}}}""",
            ),
        )
        assertEquals(emptyList(), document.issues.map { it.key })
        val issues = mutableListOf<JsonUIIssue>()
        val scope = JsonUIScope(mapOf("state" to JsonValue.Object(mapOf("at" to JsonValue.Number(Double.NaN)))))
        val props = document.body.resolvedProps(scope, "body.props", null) { issues += it }
        val style = JsonUIStyle.resolve(props, "body.props", null) { issues += it }
        assertEquals(listOf(0.0, 1.0), style.backgroundGradient?.stops?.map { it.location })
        assertEquals(listOf("invalidProp@body.props.background.linear.stops"), issues.map { it.key })
    }

    @Test
    fun progressValueIsNeverNaN() {
        fun read(props: Map<String, JsonValue>, location: String): Pair<Double?, List<String>> {
            val issues = mutableListOf<JsonUIIssue>()
            val component = JsonUIComponent.resolve("progress", props, location, null) { issues += it }
            val progress = component as? JsonUIComponent.Progress ?: fail("not a progress: $component")
            return progress.value to issues.map { it.key }
        }
        assertEquals(1.0 to listOf("invalidProp@props.value"), read(mapOf("value" to JsonValue.Number(Double.POSITIVE_INFINITY)), "props"))
        assertEquals(0.0 to listOf("invalidProp@props.value"), read(mapOf("value" to JsonValue.Number(Double.NEGATIVE_INFINITY)), "props"))
        val (value, issues) = read(mapOf("value" to JsonValue.Number(Double.NaN)), "props")
        assertTrue(value == null || (value >= 0.0 && value <= 1.0), "value must be null or 0...1, got $value")
        assertEquals(listOf("invalidProp@props.value"), issues)
        val parseIssues = mutableListOf<JsonUIIssue>()
        val node = JsonUINode.parse(JsonValue.parse("""{"type": "progress", "props": {"value": "${'$'}{state.ratio}"}}"""), "body", parseIssues)
            ?: fail("the node must parse: $parseIssues")
        val scope = JsonUIScope(mapOf("state" to JsonValue.Object(mapOf("ratio" to JsonValue.Number(0.0 / 0.0)))))
        val (bound, _) = read(node.resolvedProps(scope, "body.props", null, null), "body.props")
        assertTrue(bound == null || (bound >= 0.0 && bound <= 1.0), "value must be null or 0...1, got $bound")
    }
}
