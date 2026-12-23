package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.document.JsonUIComponentLibrary
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUIDocumentException
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.expression.JsonUIBinding
import io.github.flockstead.jsonui.core.expression.JsonUIFunction
import io.github.flockstead.jsonui.core.expression.JsonUIFunctions
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import io.github.flockstead.jsonui.core.expression.JsonUIStrings
import io.github.flockstead.jsonui.core.style.JsonUIStyle
import io.github.flockstead.jsonui.core.style.JsonUITextStyle
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/` の共有テスト表を読む。Swift 側（`SharedTableTests`）と同じ表・同じ判定。 */
internal object Samples {
    val root = File(requireNotNull(System.getProperty("jsonui.samplesDir")) { "jsonui.samplesDir is not set" })

    fun files(dir: String): List<File> =
        File(root, dir).listFiles { f -> f.extension == "json" }.orEmpty().sortedBy { it.name }

    fun load(file: File): JsonValue = JsonValue.parse(file.readBytes())
}

/** テスト表で使う、アプリ登録の関数。 */
internal val testFunctions = JsonUIFunctions(
    listOf(
        JsonUIFunction("double") { args ->
            val n = (args.singleOrNull() as? JsonValue.Number)?.value
            if (n == null) JsonValue.Null else JsonValue.Number(n * 2)
        },
        // 組み込みと同じ名前。組み込みが優先するので呼ばれない（expressions/arrays.json）。
        JsonUIFunction("append") { JsonValue.Str("app") },
        JsonUIFunction("filter") { JsonValue.Str("app") },
    ),
)

class SharedTableTest {
    /** `schema/samples/paths/` の表。 */
    @Test
    fun pathTables() {
        val files = Samples.files("paths")
        assertTrue(files.isNotEmpty(), "path tables are missing")
        var total = 0
        for (file in files) {
            val cases = Samples.load(file)["cases"]?.arrayValue ?: kotlin.test.fail("${file.name}: cases are missing")
            for (c in cases) {
                total++
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val path = c["path"]?.stringValue ?: kotlin.test.fail("$name: path is missing")
                // segments は必ず書く（null は「読めない」）。書き間違いで素通りしないように、キーが無いものは失敗にする。
                val raw = c["segments"] ?: kotlin.test.fail("$name: segments is missing")
                val expected = raw.arrayValue?.map { it.stringValue ?: kotlin.test.fail("$name: a segment is not a string") }
                if (expected == null) assertTrue(raw.isNull, "$name: segments must be an array or null")
                kotlin.test.assertEquals(expected, JsonPath.parse(path)?.segments, name)
            }
        }
        assertTrue(total >= 23, "only $total path cases")
    }

    @Test
    fun expressionTables() {
        val files = Samples.files("expressions")
        assertTrue(files.size >= 10, "expression tables are missing")
        var total = 0
        val failures = mutableListOf<String>()
        for (file in files) {
            val table = Samples.load(file)
            // 文言の表（16 節）。表の "strings" は キー → 文言。
            val strings = table["strings"]?.objectValue.orEmpty().mapValues { (key, value) ->
                value.stringValue ?: fail("${file.name}: strings.$key")
            }
            val scope = JsonUIScope(table["scope"]?.objectValue ?: emptyMap(), testFunctions, strings = JsonUIStrings(strings))
            val cases = table["cases"]?.arrayValue ?: fail("${file.name}: no cases")
            assertTrue(cases.isNotEmpty(), file.name)
            for (c in cases) {
                total++
                val template = c["template"]?.stringValue ?: fail("${file.name}: $c")
                val expected = c["expect"] ?: JsonValue.Null
                val expectedIssues = c["issues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }.sorted()
                val issues = mutableListOf<JsonUIIssue>()
                val binding = JsonUIBinding.compile(JsonValue.Str(template), "") { issues += it }
                val actual = binding.evaluate(scope) { issues += it }
                val label = "${file.name}: ${template.take(80)}"
                if (!actual.strictlyEquals(expected)) failures += "$label → $actual, expected $expected"
                val actualIssues = issues.map { it.code.rawValue }.sorted()
                if (actualIssues != expectedIssues) failures += "$label issues $actualIssues, expected $expectedIssues"
            }
        }
        assertEquals(emptyList(), failures)
        assertTrue(total > 100)
    }

    /** outline と同じ場所（子は読めた順の添字・スロットはキー）でノードを探す。 */
    private fun nodeAt(target: String, node: JsonUINode, location: String): JsonUINode? {
        if (location == target) return node
        node.children.forEachIndexed { i, child -> nodeAt(target, child, "$location.children.$i")?.let { return it } }
        for ((key, slot) in node.slots) nodeAt(target, slot, "$location.$key")?.let { return it }
        return null
    }

    @Test
    fun parseTables() {
        val files = Samples.files("parse")
        assertTrue(files.isNotEmpty())
        for (file in files) {
            val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("no cases")
            assertTrue(cases.isNotEmpty())
            for (c in cases) {
                val name = c["name"]?.stringValue ?: "?"
                val input = c["input"] ?: JsonValue.Null
                // 部品の束（component-library.json）: 束を読み、それを使って画面をパースする。
                val libraryError = c["libraryError"]?.stringValue
                if (libraryError != null) {
                    val e = assertFailsWith<JsonUIDocumentException>(name) { JsonUIComponentLibrary.parse(c["library"] ?: JsonValue.Null) }
                    assertEquals(libraryError, e.message, name)
                    continue
                }
                val library = c["library"]?.let { JsonUIComponentLibrary.parse(it) } ?: JsonUIComponentLibrary.EMPTY
                val error = c["error"]?.stringValue
                if (error != null) {
                    val e = assertFailsWith<JsonUIDocumentException>(name) { JsonUIDocument.parse(input, library) }
                    assertEquals(error, e.message, name)
                    continue
                }
                val document = JsonUIDocument.parse(input, library)
                val expect = c["expect"] ?: fail(name)
                c["library"]?.let { source ->
                    // 束のある行は、束の報告も必ず書く（書き忘れで比べずに通らないように）。
                    val libraryIssues = expect["libraryIssues"]?.arrayValue ?: fail("$name: no libraryIssues")
                    assertEquals(libraryIssues.mapNotNull { it.stringValue }.sorted(), library.issues.map { it.key }.sorted(), name)
                    // 同じ JSON から読んだ束は等しい。
                    assertEquals(JsonUIComponentLibrary.parse(source), library, name)
                }
                (c["readsNow"] as? JsonValue.Bool)?.let { assertEquals(it.value, document.readsNow, name) }
                val lines = expect["outlineLines"]?.numberValue
                if (lines != null) {
                    // 行の多い表（展開の回数の上限など）は、行の数だけを比べる。
                    assertEquals(lines, document.outline().size.toDouble(), name)
                } else {
                    val outline = expect["outline"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }
                    assertEquals(outline, document.outline(), name)
                }
                val issues = expect["issues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }.sorted()
                assertEquals(issues, document.issues.map { it.key }.sorted(), name)
                // 部品の中の一時スコープ（仕様 1.6 節）: at のノードの componentArgs を scope で評価した args。
                for (entry in c["locals"]?.arrayValue.orEmpty()) {
                    val at = entry["at"]?.stringValue ?: "?"
                    val node = nodeAt(at, document.body, "body") ?: fail("$name: no node at $at")
                    val scope = JsonUIScope(entry["scope"]?.objectValue ?: emptyMap())
                    val args = node.componentArgs?.locals(scope, null)?.get("args") ?: JsonValue.Null
                    assertEquals(entry["expect"] ?: JsonValue.Null, args, "$name @$at")
                }
            }
        }
    }

    /** `schema/samples/documents` の見本は、どれも問題なく読める。 */
    @Test
    fun documentSamplesParseCleanly() {
        val files = Samples.files("documents")
        assertTrue(files.isNotEmpty())
        for (file in files) {
            val document = JsonUIDocument.parse(file.readText())
            assertEquals(emptyList(), document.issues, file.name)
        }
    }

    /**
     * `schema/samples/documents` の見本は、初めの `state` で描いても報告が出ない（`visible`・`props` の評価と、
     * コンポーネント・スタイル・文字の見た目の読み方。`list` のテンプレートは項目が要るので見ない）。
     */
    @Test
    fun documentSamplesResolveCleanly() {
        for (file in Samples.files("documents")) {
            val document = JsonUIDocument.parse(file.readText())
            val scope = JsonUIScope(mapOf("state" to document.state))
            val issues = mutableListOf<JsonUIIssue>()
            val report: JsonUIIssueReporter = { issues += it }
            fun walk(node: JsonUINode, location: String) {
                node.visible?.evaluate(scope, report)
                val props = node.propsBinding.evaluate(scope, report).objectValue.orEmpty()
                val at = "$location.props"
                JsonUIComponent.resolve(node.type, props, at, report = report)
                JsonUIStyle.resolve(props, at, report = report)
                JsonUITextStyle.resolve(props, at, report = report)
                node.children.forEachIndexed { i, child -> walk(child, "$location.children.$i") }
                for ((name, slot) in node.slots) walk(slot, "$location.$name")
            }
            walk(document.body, "body")
            assertEquals(emptyList(), issues, file.name)
        }
    }

    /** 凍結した配信済みの JSON（`compat/<版>`。仕様 17 節）は、どれも問題なく読め、`outline()` が凍結したときと同じ。 */
    @Test
    fun frozenDocumentsStillParseTheSame() {
        val versions = File(Samples.root, "compat").listFiles { f -> f.isDirectory }.orEmpty().sortedBy { it.name }
        assertTrue(versions.isNotEmpty(), "no frozen versions")
        for (version in versions) {
            val dir = "compat/${version.name}"
            val outlines = assertNotNull(Samples.load(File(version, "outlines.expect")).objectValue, "$dir/outlines.expect")
            val files = Samples.files(dir)
            assertTrue(files.isNotEmpty(), dir)
            assertEquals(files.map { it.name }.toSet(), outlines.keys, dir)
            for (file in files) {
                val name = "$dir/${file.name}"
                val document = JsonUIDocument.parse(file.readText())
                assertEquals(emptyList(), document.issues, name)
                val expected = outlines[file.name]?.arrayValue.orEmpty().mapNotNull { it.stringValue }
                assertEquals(expected, document.outline(), name)
            }
        }
    }

    @Test
    fun jsonTable() {
        val table = Samples.load(File(Samples.root, "json/cases.json"))
        val ok = table["ok"]?.arrayValue.orEmpty()
        val bad = table["error"]?.arrayValue.orEmpty()
        assertTrue(ok.isNotEmpty() && bad.isNotEmpty(), "json table is empty")
        for (c in ok) {
            val name = c["name"]?.stringValue
            val input = c["input"]?.stringValue ?: fail("$name: input")
            val actual = JsonValue.parse(input)
            val expected = c["expect"] ?: JsonValue.Null
            assertTrue(actual.strictlyEquals(expected), "$name: $actual, expected $expected")
        }
        for (c in bad) {
            val name = c["name"]?.stringValue
            val input = c["input"]?.stringValue ?: fail("$name: input")
            assertFailsWith<JsonValueParseException>(name) { JsonValue.parse(input) }
        }
        // 正規等価なキーの扱い。期待値の JSON そのものもこのパーサで読むので、[キー, 値] の並びで書いてある。
        val keys = table["keys"]?.arrayValue ?: fail("keys are missing")
        assertTrue(keys.isNotEmpty())
        for (c in keys) {
            val name = c["name"]?.stringValue
            val input = c["input"]?.stringValue ?: fail("$name: input")
            val fields = (JsonValue.parse(input) as? JsonValue.Object)?.fields ?: fail("$name: not an object")
            val expected = c["expect"]?.arrayValue ?: fail("$name: expect")
            assertEquals(expected.size, fields.size, "$name: $fields")
            for (pair in expected) {
                val key = pair.arrayValue?.getOrNull(0)?.stringValue ?: fail("$name: key")
                val value = pair.arrayValue?.getOrNull(1) ?: fail("$name: value")
                assertTrue(fields[key]?.strictlyEquals(value) == true, "$name: $key in $fields")
            }
        }
    }
}
