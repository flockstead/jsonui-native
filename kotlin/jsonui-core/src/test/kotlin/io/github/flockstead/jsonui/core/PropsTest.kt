package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIProps
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/props/` の表。Swift 側（`PropsTests`）と同じ表・同じ判定。 */
class PropsTest {
    @Test
    fun customPropsTables() {
        val files = Samples.files("props")
        assertTrue(files.isNotEmpty(), "props tables are missing")
        var total = 0
        for (file in files) {
            val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("${file.name}: cases are missing")
            for (c in cases) {
                total += 1
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val props = c["props"]?.objectValue ?: fail("$name: props is missing")
                val issues = mutableListOf<JsonUIIssue>()
                val reader = JsonUIProps(props, "props", StyleTest.theme(c, name)) { issues += it }
                val actual = read(reader, c["read"] ?: fail("$name: read is missing"), name)
                val expected = c["expect"] ?: fail("$name: expect is missing")
                // strictlyEquals は -0 と 0 を同じとみなすので、符号も比べる。
                val sameSign = actual !is JsonValue.Number || expected !is JsonValue.Number ||
                    actual.value.toRawBits() == expected.value.toRawBits() || actual.value != 0.0
                assertTrue(actual.strictlyEquals(expected) && sameSign, "$name: $actual, expected $expected")
                assertEquals(c["issues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }, issues.map { it.key }, name)
            }
        }
        assertTrue(total > 100)
    }

    /** アプリ独自の確かめは、同じ場所に invalidProp として報告する。 */
    @Test
    fun reportUsesTheKeyLocation() {
        val issues = mutableListOf<JsonUIIssue>()
        JsonUIProps(emptyMap(), "body.props", reporter = { issues += it }).report("rating", "expected 1 to 5 stars")
        assertEquals(listOf("invalidProp@body.props.rating"), issues.map { it.key })
    }

    /** 表の read の通りに読み、結果を表の expect と同じ形にする。 */
    private fun read(reader: JsonUIProps, read: JsonValue, name: String): JsonValue {
        val key = read["key"]?.stringValue ?: fail("$name: key is missing")
        val range = read["range"]?.arrayValue?.let { r ->
            val bounds = r.mapNotNull { it.numberValue }
            if (bounds.size != 2) fail("$name: range needs [lower, upper]")
            bounds
        }
        return when (val kind = read["kind"]?.stringValue) {
            "value" -> reader.value(key) ?: JsonValue.Null
            "string" -> str(reader.string(key))
            "text" -> str(reader.text(key))
            "number" -> num(if (range != null) reader.number(key, range[0]..range[1]) else reader.number(key))
            "integer" -> num(
                (if (range != null) reader.integer(key, range[0].toInt()..range[1].toInt()) else reader.integer(key))?.toDouble(),
            )
            "bool" -> reader.bool(key)?.let { JsonValue.Bool(it) } ?: JsonValue.Null
            "color" -> str(reader.color(key)?.toString())
            "length" -> num(reader.length(key))
            "choice" -> str(reader.choice(key, read["names"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }))
            "array" -> reader.array(key)?.let { JsonValue.Array(it) } ?: JsonValue.Null
            "fields" -> reader.fields(key)?.let { JsonValue.Object(it) } ?: JsonValue.Null
            "props" -> reader.props(key)?.let { read(it, read["inner"] ?: fail("$name: inner is missing"), name) } ?: JsonValue.Null
            else -> fail("$name: unknown kind $kind")
        }
    }

    private fun str(s: String?): JsonValue = s?.let { JsonValue.Str(it) } ?: JsonValue.Null

    private fun num(n: Double?): JsonValue = n?.let { JsonValue.Number(it) } ?: JsonValue.Null
}
