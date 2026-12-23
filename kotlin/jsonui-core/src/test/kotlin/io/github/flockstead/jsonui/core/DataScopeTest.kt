package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.data.JsonUIDataScope
import io.github.flockstead.jsonui.core.data.JsonUIDataSources
import io.github.flockstead.jsonui.core.document.JsonUIDataSource
import io.github.flockstead.jsonui.core.expression.JsonUIBinding
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

class DataScopeTest {
    @Test
    fun dataScopeTables() {
        val files = Samples.files("datascope")
        assertTrue(files.isNotEmpty(), "data scope tables are missing")
        for (file in files) {
            val cases = Samples.load(file)["cases"]?.arrayValue ?: fail(file.name)
            assertTrue(cases.isNotEmpty(), file.name)
            for (c in cases) {
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val store = JsonUIStore()
                (c["screen"] as? JsonValue.Object)?.fields.orEmpty().forEach { (key, value) -> store.setData(value, key) }
                var scope = JsonUIDataScope()
                for (layer in c["layers"]?.arrayValue.orEmpty()) {
                    val owner = layer["owner"]?.stringValue ?: fail(name)
                    val names = layer["names"]?.arrayValue.orEmpty().map { it.stringValue ?: fail(name) }
                    scope = scope.entering(owner, names)
                    (layer["values"] as? JsonValue.Object)?.fields.orEmpty().forEach { (key, value) -> store.setData(value, key, owner) }
                }
                val evaluation = store.scope(testFunctions, scope)
                for (e in c["expressions"]?.arrayValue.orEmpty()) {
                    val expr = e["expr"]?.stringValue ?: fail(name)
                    val actual = JsonUIBinding.compile(JsonValue.Str(expr), "e").evaluate(evaluation)
                    val expected = e["expected"] ?: JsonValue.Null
                    assertTrue(actual.strictlyEquals(expected), "$name: $expr = $actual, expected $expected")
                }
                for (l in c["lookups"]?.arrayValue.orEmpty()) {
                    val key = l["name"]?.stringValue ?: fail(name)
                    val target = scope.target(key)
                    if (l["hidden"] == JsonValue.Bool(true)) {
                        assertEquals(null, target, "$name: $key should be hidden")
                        continue
                    }
                    val found = target ?: fail("$name: $key not found")
                    assertEquals(l["owner"]?.stringValue, found.owner, "$name: owner of $key")
                    val path = l["path"]?.arrayValue.orEmpty().map { it.stringValue ?: fail(name) }
                    assertEquals(path, found.path.segments, "$name: path of $key")
                }
                val keys = (evaluation.values["data"] as? JsonValue.Object)?.fields?.keys.orEmpty().sorted()
                val expectedKeys = c["dataKeys"]?.arrayValue.orEmpty().map { it.stringValue ?: fail(name) }.sorted()
                assertEquals(expectedKeys, keys, "$name: data keys")
            }
            // Lean の模型が決めた scope-model-random.json は owner の表を持たない（owners は scope.json だけ）。
            if (file.name == "scope-model-random.json") continue
            val owners = Samples.load(file)["owners"]?.arrayValue ?: fail(file.name)
            assertTrue(owners.isNotEmpty(), file.name)
            for (o in owners) {
                val location = o["location"]?.stringValue ?: fail(file.name)
                val keys = o["itemKeys"]?.arrayValue.orEmpty().map { it.stringValue ?: fail(file.name) }
                assertEquals(o["expected"]?.stringValue, JsonUIDataScope.owner(location, keys), "owner($location, $keys)")
            }
        }
    }

    /** 式から nodeData は直接見えない。 */
    @Test
    fun nodeDataIsNotAName() {
        val store = JsonUIStore()
        store.setData(JsonValue.parse("""{"status": "success", "value": 1, "error": null}"""), "x", "a")
        assertEquals(JsonValue.Null, JsonUIBinding.compile(JsonValue.Str("\${nodeData}"), "e").evaluate(store.scope()))
    }

    /** ノードの data は nodeData.<owner> に書き、request は外側の範囲で評価する。 */
    @Test
    fun nodeDataSourcesWriteUnderTheOwner() = runBlocking {
        withTimeout(10_000) {
            val store = JsonUIStore()
            store.setData(JsonValue.parse("""{"status": "success", "value": "外", "error": null}"""), "q")
            val outer = JsonUIDataScope()
            val issues = mutableListOf<JsonUIIssue>()
            val table = JsonUIDataSource.parseTable(JsonValue.parse("""{"q": {"request": "${'$'}{data.q.value}"}}"""), "n.data", issues)
            val fetcher = JsonUIDataFetcher { request -> JsonValue.Object(mapOf("echo" to request)) }
            val data = JsonUIDataSources(store, table, fetcher, this, owner = "block❤️", dataScope = outer)
            assertEquals(JsonValue.Str("idle"), store.value(JsonPath.of("nodeData", "block❤️", "q", "status")))
            data.start()
            store.values(JsonPath.of("nodeData", "block❤️", "q", "value")).first { !it.isNull }
            assertEquals(JsonValue.parse("""{"echo": "外"}"""), store.value(JsonPath.of("nodeData", "block❤️", "q", "value")))
            assertEquals(JsonValue.Str("外"), store.value(JsonPath.of("data", "q", "value")))
            val inner = outer.entering("block❤️", listOf("q"))
            assertEquals(
                JsonValue.Str("外"),
                JsonUIBinding.compile(JsonValue.Str("\${data.q.value.echo}"), "e").evaluate(store.scope(data = inner)),
            )
            data.stop()
        }
    }

    /** template の中のノードの data は、request から item・index が見え、報告の場所はそのノードの data。 */
    @Test
    fun nodeDataSourcesSeeLocalsAndReportTheirLocation() = runBlocking {
        withTimeout(10_000) {
            val store = JsonUIStore()
            val table = JsonUIDataSource.parseTable(
                JsonValue.parse("""{"s": {"request": {"id": "${'$'}{item.id}", "i": "${'$'}{index}"}}}"""),
                "n.data",
                mutableListOf(),
            )
            val owner = JsonUIDataScope.owner("root.template", listOf("k:7"))
            val fetcher = JsonUIDataFetcher { request -> JsonValue.Object(mapOf("echo" to request)) }
            val locals = mapOf("item" to JsonValue.parse("""{"id": 7}"""), "index" to JsonValue.Number(2.0))
            val data = JsonUIDataSources(store, table, fetcher, this, owner = owner, locals = locals, location = "root.template.data")
            data.start()
            store.values(JsonPath.of("nodeData", owner, "s", "value")).first { !it.isNull }
            assertEquals(JsonValue.parse("""{"echo": {"id": 7, "i": 2}}"""), store.value(JsonPath.of("nodeData", owner, "s", "value")))
            data.stop()

            val issues = mutableListOf<JsonUIIssue>()
            val failing = JsonUIDataSources(store, table, null, this, report = { issues += it }, owner = owner, location = "root.template.data")
            failing.start()
            store.values(JsonPath.of("nodeData", owner, "s", "status")).first { it == JsonValue.Str("error") }
            assertEquals(listOf("dataSourceFailed@root.template.data.s"), issues.map { "${it.code.rawValue}@${it.location}" })
            failing.stop()
        }
    }
}
