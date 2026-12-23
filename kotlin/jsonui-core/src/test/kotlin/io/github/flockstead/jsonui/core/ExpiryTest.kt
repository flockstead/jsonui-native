package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUIExpiry
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/events/expire.json`（と模型の表 `expire-model-random.json`）。Swift 側（`ExpiryTests`）と同じ表・同じ判定。 */
class ExpiryTest {
    private fun table(): JsonValue = Samples.load(File(Samples.root, "events/expire.json"))

    @Test
    fun decide() {
        val cases = table()["decide"]?.arrayValue ?: fail("decide is missing")
        assertTrue(cases.size > 20)
        // expire-model-random.json は Lean の模型（formal/events の Expiry.lean）が期待値を決めた表（decide と同じ形）。
        val model = Samples.load(File(Samples.root, "events/expire-model-random.json"))["decide"]?.arrayValue
            ?: fail("the model table is missing")
        assertTrue(model.size > 100)
        for (c in cases + model) {
            val name = c["name"]?.stringValue ?: "?"
            var mark: JsonUIExpiry.Mark? = null
            for ((i, step) in (c["steps"]?.arrayValue ?: fail("$name: steps are missing")).withIndex()) {
                val issues = mutableListOf<JsonUIIssue>()
                val decision = JsonUIExpiry.decide(
                    expiresAt = step["expiresAt"] ?: JsonValue.Null,
                    now = step["now"] ?: JsonValue.Null,
                    mark = mark,
                    location = "body.expiresAt",
                    report = { issues += it },
                )
                assertEquals(step["fires"] == JsonValue.Bool(true), decision.fires, "$name step $i")
                assertEquals((step["issues"]?.numberValue ?: 0.0).toInt(), issues.size, "$name step $i: issues")
                for (issue in issues) {
                    assertEquals(JsonUIIssue.Code.INVALID_PROP, issue.code, "$name step $i")
                    assertEquals("body.expiresAt", issue.location, "$name step $i")
                }
                assertEquals(step["fired"]?.numberValue, decision.mark.fired, "$name step $i: fired")
                mark = decision.mark
            }
        }
    }

    @Test
    fun watches() {
        val cases = table()["watches"]?.arrayValue ?: fail("watches are missing")
        assertTrue(cases.size > 4)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val node = c["node"] as? JsonValue.Object ?: fail("$name: node must be an object")
            val document = mutableMapOf<String, JsonValue>("version" to JsonValue.Number(1.0), "body" to node)
            c["components"]?.let { document["components"] = it }
            val body = JsonUIDocument.parse(JsonValue.Object(document)).body
            val expect = c["expect"] == JsonValue.Bool(true)
            assertEquals(expect, JsonUIExpiry.watches(body), name)
            assertEquals(expect, JsonUIExpiry.watches(node.fields), "$name: json")
        }
    }

    /** 報告を渡さなくても落ちず、同じ判定になる。 */
    @Test
    fun decideWithoutReporter() {
        val decision = JsonUIExpiry.decide(JsonValue.Str("x"), JsonValue.Number(1.0), null, "body.expiresAt", null)
        assertEquals(false, decision.fires)
        assertEquals(null, decision.mark.fired)
    }
}
