package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.document.JsonUIAction
import io.github.flockstead.jsonui.core.expression.JsonUIArrayFunctions
import io.github.flockstead.jsonui.core.expression.JsonUIBinding
import io.github.flockstead.jsonui.core.expression.JsonUIBuiltinFunctions
import io.github.flockstead.jsonui.core.expression.JsonUIDateFunctions
import io.github.flockstead.jsonui.core.expression.JsonUINumberFormat
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import io.github.flockstead.jsonui.core.expression.JsonUIStrings
import io.github.flockstead.jsonui.core.expression.JsonUITimeFunctions
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * 能力表 `schema/capabilities.json`（#1065）と、コアの組み込み関数の表が一致することを確かめる。公開前の検査は能力表で
 * 「知らない関数」「引数の数の違い」を知らせるので、表と実装がずれると検査が嘘をつく。Swift 側（`CapabilitiesTests`）と同じ判定。
 */
class CapabilitiesTest {
    private fun functions(): List<JsonValue> =
        Samples.load(File(Samples.root.parentFile, "capabilities.json"))["functions"]?.arrayValue ?: fail("capabilities.json: functions")

    @Test
    fun builtinFunctionNamesMatchTheTable() {
        val implemented = JsonUIBuiltinFunctions.TABLE.keys + JsonUINumberFormat.TABLE.keys + JsonUIDateFunctions.TABLE.keys +
            JsonUITimeFunctions.TABLE.keys + JsonUIArrayFunctions.TABLE.keys +
            setOf(JsonUIBuiltinFunctions.MATCHES, JsonUIBuiltinFunctions.TRANSLATE, JsonUIBuiltinFunctions.REPLACE)
        val table = functions().map { it["name"]?.stringValue ?: fail("name: $it") }
        assertEquals(table.size, table.toSet().size, "capabilities.json に同じ名前が 2 回ある")
        assertEquals(implemented.sorted(), table.sorted())
    }

    /**
     * 能力表の見本（example）で、範囲の中（minArgs〜maxArgs 個。上限なしは見本の数まで）は報告なしに null でない値、
     * 範囲の外（minArgs−1 個・maxArgs+1 個）は報告なしの null になる。表の引数の数が実装とずれたら落ちる。
     */
    @Test
    fun argumentCountsMatchTheTable() {
        val table = Samples.load(File(Samples.root.parentFile, "capabilities.json"))
        val example = table["exampleScope"]?.objectValue ?: fail("exampleScope")
        val strings = example["strings"]?.objectValue.orEmpty().mapValues { it.value.stringValue ?: fail("strings.${it.key}") }
        val scope = JsonUIScope(mapOf("state" to (example["state"] ?: JsonValue.Null)), strings = JsonUIStrings(strings))
        val failures = mutableListOf<String>()
        for (f in functions()) {
            val name = f["name"]?.stringValue ?: fail("name: $f")
            val min = f["minArgs"]?.numberValue?.toInt() ?: fail("minArgs: $f")
            val max = f["maxArgs"]?.numberValue?.toInt()
            val args = f["example"]?.arrayValue?.map { it.stringValue ?: fail("example: $f") } ?: fail("example: $f")
            if (args.isEmpty() || args.size < min) {
                failures += "$name: example が空か minArgs より少ない"
                continue
            }
            val outside = listOfNotNull(min - 1, max?.plus(1)).filter { it >= 0 }
            for (n in min..args.size) {
                val (value, issues) = call(name, args.take(n), scope)
                if (value == JsonValue.Null || issues.isNotEmpty()) failures += "$name/$n → $value $issues（範囲の中なら null でない）"
            }
            for (n in outside) {
                val (value, issues) = call(name, List(n) { args.getOrElse(it) { args.last() } }, scope)
                if (value != JsonValue.Null || issues.isNotEmpty()) failures += "$name/$n → $value $issues（範囲の外なら報告なしの null）"
            }
        }
        assertEquals(emptyList(), failures)
    }

    /** 能力表の部品の type は、どれも組み込みとして読める（カスタムコンポーネント扱いの Unknown にならない。#1068）。 */
    @Test
    fun builtinComponentsMatchTheTable() {
        val table = Samples.load(File(Samples.root.parentFile, "capabilities.json"))["components"]?.arrayValue ?: fail("components")
        val failures = table.mapNotNull { c ->
            val type = c["type"]?.stringValue ?: fail("type: $c")
            val resolved = JsonUIComponent.resolve(type, emptyMap(), "props", null, null)
            "$type → $resolved".takeIf { resolved is JsonUIComponent.Unknown }
        }
        assertEquals(emptyList(), failures)
        // 実装の部品を足したら、スキーマと表も直す（件数で見張る。Swift は集合で比べる）。
        assertEquals(33, table.size)
        // 表に無い type はカスタムコンポーネント（壊した実装の見張り）。
        assertTrue(JsonUIComponent.resolve("textx", emptyMap(), "props", null, null) is JsonUIComponent.Unknown)
    }

    /** 能力表のアクションの見本は、報告なしに組み込みのアクションとして読める（アプリに渡す Unknown にならない。#1068）。 */
    @Test
    fun builtinActionsMatchTheTable() {
        val table = Samples.load(File(Samples.root.parentFile, "capabilities.json"))["actions"]?.arrayValue ?: fail("actions")
        val failures = table.mapNotNull { a ->
            val type = a["type"]?.stringValue ?: fail("type: $a")
            val issues = mutableListOf<JsonUIIssue>()
            val action = JsonUIAction.parse(a["example"] ?: fail("example: $a"), "a", issues)
            "$type → $action ${issues.map { it.code }}".takeIf { action == null || action is JsonUIAction.Unknown || action.typeName != type || issues.isNotEmpty() }
        }
        assertEquals(emptyList(), failures)
        // 実装のアクションを足したら、スキーマと表も直す（件数で見張る）。
        assertEquals(21, table.size)
    }

    /**
     * 能力表の列挙（enums）の値は、どれも報告なしに読める（#1068）。アクションはパラメータに値を入れた見本、部品は props に値だけを
     * 入れて、その props の場所に報告が出ないことを見る。表に無い値では報告が出ることも見る。共通の見た目（component "*"）は
     * スタイルの表（style.json）が見る。追加（additions）の部品の見本（offset・角ごとの cornerRadius・toggle の variant）は
     * スタイル・部品の表が見るので、ここでは読まない。
     */
    @Test
    fun enumValuesAreReadWithoutReports() {
        val table = Samples.load(File(Samples.root.parentFile, "capabilities.json"))
        val examples = table["actions"]?.arrayValue.orEmpty().associate { (it["type"]?.stringValue ?: fail("type: $it")) to (it["example"]?.objectValue ?: fail("example: $it")) }
        val failures = mutableListOf<String>()
        for (e in table["enums"]?.arrayValue ?: fail("enums")) {
            val values = e["values"]?.arrayValue?.map { it.stringValue ?: fail("values: $e") } ?: fail("values: $e")
            val action = e["action"]?.stringValue
            val component = e["component"]?.stringValue
            // 表の値は報告なし。表に無い値（BOGUS）は報告あり（実装がそのキーを読まずに黙って飛ばしていないことの見張り）。
            for (value in values + BOGUS) {
                val expectReport = value == BOGUS
                val issues = mutableListOf<JsonUIIssue>()
                if (action != null) {
                    val param = e["param"]?.stringValue ?: fail("param: $e")
                    val example = examples[action] ?: fail("actions に $action が無い")
                    val parsed = JsonUIAction.parse(JsonValue.Object(example + (param to JsonValue.Str(value))), "a", issues)
                    val clean = parsed != null && parsed !is JsonUIAction.Unknown && issues.isEmpty()
                    if (clean == expectReport) failures += "$action.$param=$value → ${issues.map { it.key }}"
                } else if (component != null && component != "*") {
                    val prop = e["prop"]?.stringValue ?: fail("prop: $e")
                    JsonUIComponent.resolve(component, mapOf(prop to JsonValue.Str(value)), "props", null) { issues += it }
                    val mine = issues.filter { it.location == "props.$prop" || it.location.startsWith("props.$prop.") }
                    if (mine.isNotEmpty() != expectReport) failures += "$component.$prop=$value → ${mine.map { it.key }}"
                }
            }
        }
        assertEquals(emptyList(), failures)
    }

    /** 能力表の追加（additions）のアクションの見本は、報告なしに読める（since の版のライブラリが読めるという約束。#1068）。 */
    @Test
    fun actionAdditionsAreReadWithoutReports() {
        val table = Samples.load(File(Samples.root.parentFile, "capabilities.json"))
        val failures = (table["additions"]?.arrayValue ?: fail("additions")).filter { it["action"] != null }.mapNotNull { a ->
            val issues = mutableListOf<JsonUIIssue>()
            val parsed = JsonUIAction.parse(a["example"] ?: fail("example: $a"), "a", issues)
            "$a → $parsed ${issues.map { it.key }}".takeIf { parsed == null || parsed is JsonUIAction.Unknown || issues.isNotEmpty() }
        }
        assertEquals(emptyList(), failures)
    }

    private companion object {
        /** どの列挙にも無い値。 */
        const val BOGUS = "bogus-value"
    }

    private fun call(name: String, args: List<String>, scope: JsonUIScope): Pair<JsonValue, List<JsonUIIssue.Code>> {
        val issues = mutableListOf<JsonUIIssue>()
        val value = JsonUIBinding.compile(JsonValue.Str("\${$name(${args.joinToString(", ")})}"), "") { issues += it }.evaluate(scope) { issues += it }
        return value to issues.map { it.code }
    }
}
