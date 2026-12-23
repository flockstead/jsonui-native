package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIStateLimits
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/state/` の表（state の保存と復元）。Swift 側（`StateSnapshotTests`）と同じ表・同じ判定。 */
class StateSnapshotTest {
    @Test
    fun snapshotTables() {
        val files = Samples.files("state")
        assertTrue(files.isNotEmpty(), "state tables are missing")
        for (file in files) {
            val cases = Samples.load(file)["cases"]?.arrayValue ?: fail(file.name)
            assertTrue(cases.isNotEmpty(), file.name)
            for (c in cases) {
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val issues = mutableListOf<JsonUIIssue>()
                val report: JsonUIIssueReporter = { issues += it }
                val initial = c["initial"] ?: fail("$name: initial")
                val maxBytes = c["maxBytes"]?.numberValue?.toInt() ?: JsonUIStateSnapshot.MAX_BYTES

                // 深い state は表のファイルの入れ子の上限に掛からないように、JSON の文字列（stateText・expectedText）で書く
                fun value(key: String): JsonValue? = c[key] ?: c["${key}Text"]?.stringValue?.let { JsonValue.parse(it) }
                val actual: JsonValue = when (c["fn"]?.stringValue) {
                    "encode" -> JsonUIStateSnapshot.encode(initial, value("state") ?: fail(name), report, maxBytes)
                        ?.let { JsonValue.Str(it) } ?: JsonValue.Null
                    "decode" -> JsonUIStateSnapshot.decode(c["text"]?.stringValue ?: fail(name), initial, report, maxBytes)
                        ?: JsonValue.Null
                    else -> fail("$name: unknown fn")
                }
                val expected = value("expected") ?: JsonValue.Null
                assertTrue(actual.strictlyEquals(expected), "$name: $actual, expected $expected")
                assertEquals(
                    c["issues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }.sorted(),
                    issues.map { "${it.code.rawValue}@${it.location}" }.sorted(),
                    name,
                )
            }
        }
    }

    /** 保存した文字列は、同じ初めの state で読むと元の state に戻る（往復）。 */
    @Test
    fun encodeThenDecodeRoundTrips() {
        val initial = JsonValue.parse("""{"n":0,"名前":""}""")
        val state = JsonValue.parse("""{"n":3,"名前":"たろう❤️","list":[1,{"a":null}]}""")
        val text = JsonUIStateSnapshot.encode(initial, state, null) ?: fail("not saved")
        val back = JsonUIStateSnapshot.decode(text, initial, null) ?: fail("not restored")
        assertTrue(back.strictlyEquals(state))
    }

    /**
     * 保存した文字列は、同じ初めの state で読むと元の state に戻る。`setState` が通す深さの上限（512）の前後でも同じ（#457）。
     * 包むと `state` が 1 段深くなるので、512 は読み戻せない。そのときは保存しないで報告する（Swift の同名のテストと同じ）。
     */
    @Test
    fun deepStatesAreRestoredOrNotSavedAtTheDepthLimit() {
        val initial = JsonValue.Object(emptyMap())
        for (depth in listOf(JsonUIStateLimits.MAX_DEPTH - 1, JsonUIStateLimits.MAX_DEPTH)) {
            // 深さ depth の state: {"a": [[…]]}（オブジェクト 1 段 + 配列 depth - 1 段）。
            var inner: JsonValue = JsonValue.Array(emptyList())
            repeat(depth - 2) { inner = JsonValue.Array(listOf(inner)) }
            val state = JsonValue.Object(mapOf("a" to inner))
            assertNull(JsonUIStateLimits.violation(state), "depth $depth: setState が通す state")
            val issues = mutableListOf<String>()
            val text = JsonUIStateSnapshot.encode(initial, state, { issues += "${it.code.rawValue}@${it.location}" })
            if (depth == JsonUIStateLimits.MAX_DEPTH) {
                assertNull(text, "depth $depth cannot be read back, so it is not saved")
                assertEquals(listOf("invalidState@state"), issues)
                continue
            }
            val back = JsonUIStateSnapshot.decode(text ?: fail("depth $depth: not saved"), initial, { issues += "${it.code.rawValue}@${it.location}" })
            assertEquals(emptyList(), issues, "depth $depth")
            assertTrue(back?.strictlyEquals(state) == true, "depth $depth: the saved state is not restored")
        }
    }

    /** 入れ子の深さは、文字列の中の括弧・エスケープした引用符を数えない。 */
    @Test
    fun nestingDepthSkipsBracketsInStrings() {
        assertEquals(3, JsonUIStateSnapshot.nestingDepth("""{"a":"[[{\"}]]","b":[["か\u3099😀"]]}"""))
        assertEquals(2, JsonUIStateSnapshot.nestingDepth("""{"a":"\\","b":[1]}"""))
        assertEquals(0, JsonUIStateSnapshot.nestingDepth("1"))
    }
}
