package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.document.JsonUIStateReads
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/screen/state-reads.json`（と模型の表 `reads-model-random.json`）。Swift 側（`StateReadsTests`）と同じ表・同じ判定。 */
class StateReadsTest {
    private fun table(name: String = "state-reads.json"): JsonValue {
        val file = Samples.files("screen").firstOrNull { it.name == name } ?: fail("$name is missing")
        return Samples.load(file)
    }

    /** 読む範囲を表の形（キーの並びか "all"）にする。 */
    private fun shape(reads: JsonUIStateReads): JsonValue =
        if (reads.all) JsonValue.Str("all") else JsonValue.Array(reads.keys.map { JsonValue.Str(it) })

    @Test
    fun nodes() = checkNodes("nodes", 20) { it.stateReads }

    /** 画面の `data` を読む範囲（[JsonUINode.dataReads]。仕様 2.2 節）。 */
    @Test
    fun dataNodes() = checkNodes("dataNodes", 15) { it.dataReads }

    /** `env` を読む範囲（[JsonUINode.envReads]。仕様 2.2 節）。 */
    @Test
    fun envNodes() = checkNodes("envNodes", 5) { it.envReads }

    /** Lean の模型（formal/expression の Reads.lean）が決めた、式が読むキーの表 `reads-model-random.json`（同じ形）。 */
    @Test
    fun modelNodes() {
        checkNodes("nodes", 50, "reads-model-random.json") { it.stateReads }
        checkNodes("dataNodes", 50, "reads-model-random.json") { it.dataReads }
    }

    private fun checkNodes(
        key: String,
        atLeast: Int,
        file: String = "state-reads.json",
        reads: (JsonUINode) -> JsonUIStateReads,
    ) {
        val cases = table(file)[key]?.arrayValue ?: fail("$key are missing")
        assertTrue(cases.size > atLeast)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val body = JsonUIDocument.parse(c["document"] ?: JsonValue.Null).body
            val found = LinkedHashMap<String, JsonValue>()
            fun walk(node: JsonUINode, location: String) {
                val r = reads(node)
                if (!r.isEmpty) found[location] = shape(r)
                node.children.forEachIndexed { i, child -> walk(child, "$location.children.$i") }
                node.slots.keys.sorted().forEach { key -> walk(node.slots.getValue(key), "$location.$key") }
            }
            walk(body, "body")
            val expect = (c["expect"] as? JsonValue.Object)?.fields ?: fail("$name: expect must be an object")
            assertEquals(expect.keys.sorted(), found.keys.sorted(), name)
            for ((location, r) in found) {
                assertTrue(expect[location]?.strictlyEquals(r) == true, "$name: $location read $r")
            }
        }
    }

    @Test
    fun changes() {
        val cases = table()["changes"]?.arrayValue ?: fail("changes are missing")
        assertTrue(cases.size > 10)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val changed = JsonUIStateReads.changedKeys(c["old"] ?: JsonValue.Null, c["new"] ?: JsonValue.Null)
            val actual = changed?.let { keys -> JsonValue.Array(keys.map { JsonValue.Str(it) }) } ?: JsonValue.Null
            assertTrue(actual.strictlyEquals(c["expect"] ?: JsonValue.Null), "$name: $actual")
        }
    }

    /** アプリが渡す `env` の変化は、`now` を読むノードを描き直すかと、変わったキー（`now` だけなら空）にする（仕様 2.2 節・5.4 節）。 */
    @Test
    fun envChanges() {
        val cases = table()["envChanges"]?.arrayValue ?: fail("envChanges are missing")
        assertTrue(cases.size > 8)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val change = JsonUIStateReads.envChange(c["old"] ?: JsonValue.Null, c["new"] ?: JsonValue.Null)
            val actual = change?.let {
                JsonValue.Object(mapOf("now" to JsonValue.Bool(it.now), "keys" to JsonValue.Array(it.keys.map { k -> JsonValue.Str(k) })))
            } ?: JsonValue.Null
            assertTrue(actual.strictlyEquals(c["expect"] ?: fail("$name: expect is missing")), "$name: $actual")
        }
    }

    /** ノードの `data`（nodeData）の変化は、変わったデータソースの名前（持ち主をまたいで合わせる）にする。 */
    @Test
    fun nodeDataChanges() {
        val cases = table()["nodeDataChanges"]?.arrayValue ?: fail("nodeDataChanges are missing")
        assertTrue(cases.size > 10)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val changed = JsonUIStateReads.changedNodeDataNames(c["old"] ?: JsonValue.Null, c["new"] ?: JsonValue.Null)
            val actual = changed?.let { keys -> JsonValue.Array(keys.map { JsonValue.Str(it) }) } ?: JsonValue.Null
            assertTrue(actual.strictlyEquals(c["expect"] ?: fail("$name: expect is missing")), "$name: $actual")
        }
    }

    /** 読む範囲に入るキーが変わったときだけ描き直す（空の変化では描き直さない。キーはコードポイントの並びで比べる）。 */
    @Test
    fun affected() {
        val cat = JsonUIStateReads.of(node("""{"type":"text","props":{"text":"${'$'}{state.cat}"}}"""))
        assertTrue(cat.isAffectedBy(listOf("cat")))
        assertTrue(cat.isAffectedBy(listOf("lp", "cat")))
        assertFalse(cat.isAffectedBy(listOf("lp")))
        assertFalse(cat.isAffectedBy(emptyList()))
        val nfc = JsonUIStateReads.of(node("""{"type":"text","props":{"text":"${'$'}{state['が']}"}}"""))
        val nfd = JsonUIStateReads.of(node("""{"type":"text","props":{"text":"${'$'}{state['が']}"}}"""))
        assertFalse(nfc.isAffectedBy(listOf("が")))
        assertNotEquals(nfc, nfd)
        assertTrue(JsonUIStateReads.EVERYTHING.isAffectedBy(listOf("何か")))
        assertFalse(JsonUIStateReads.EVERYTHING.isAffectedBy(emptyList()))
        assertFalse(JsonUIStateReads.NONE.isAffectedBy(listOf("cat")))
    }

    private fun node(json: String): JsonUINode = JsonUIDocument.parse("""{"version":1,"body":$json}""").body
}
