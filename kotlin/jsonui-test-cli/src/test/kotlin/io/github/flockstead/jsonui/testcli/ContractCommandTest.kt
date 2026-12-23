package io.github.flockstead.jsonui.testcli

import io.github.flockstead.jsonui.core.JsonValue
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.PrintStream
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** `jsonui-test.jar contract`（[ContractCommand]・[ContractShape]、#1246）。 */
class ContractCommandTest {
    private val contract = File(System.getProperty("jsonui.dataContract"))

    private class Run(val code: Int, val out: String, val err: String)

    private fun run(vararg args: String): Run {
        val out = ByteArrayOutputStream()
        val err = ByteArrayOutputStream()
        val code = JsonUITestCli.run(listOf("contract") + args, PrintStream(out, true, "UTF-8"), PrintStream(err, true, "UTF-8"))
        return Run(code, out.toString("UTF-8"), err.toString("UTF-8"))
    }

    private fun json(text: String): JsonValue = JsonValue.parse(text.toByteArray())

    private fun differences(sample: String, actual: String): List<String> =
        ContractShape.differences(json(sample), json(actual)).map { "${it.path}: ${it.message}" }

    @Test
    fun sameShapePasses() {
        // 本番にだけあるキー・見本が null の所の値・見本が空の配列の項目は見ない。
        assertEquals(emptyList(), differences("""{"a": 1, "b": "x", "c": null, "d": []}""", """{"a": 2, "b": "y", "c": {"z": 1}, "d": [1, "s"], "extra": true}"""))
        assertEquals(emptyList(), differences("""{"c": null}""", """{}"""))
        assertEquals(emptyList(), differences("null", "[1]"))
    }

    @Test
    fun missingKeysWrongTypesAndNullsAreReported() {
        assertEquals(listOf("$.a: キーが無い（見本は数。返さないことがあるなら、見本のこの値を null にする）"), differences("""{"a": 1}""", """{}"""))
        assertEquals(listOf("$.price: 数のはずが文字（\"1,200\"）"), differences("""{"price": 1200}""", """{"price": "1,200"}"""))
        assertEquals(listOf("$.name: null（見本は文字。返さないことがあるなら、見本のこの値を null にする）"), differences("""{"name": "x"}""", """{"name": null}"""))
        assertEquals(listOf("$: 配列のはずがオブジェクト（{\"items\":[]}）"), differences("""[1]""", """{"items": []}"""))
        assertEquals(listOf("$.ok: 真偽のはずが数（1）"), differences("""{"ok": true}""", """{"ok": 1}"""))
    }

    @Test
    fun arrayItemsMayMatchAnySampleItem() {
        // salePrice は値下げした商品だけ（見本の項目の 2 つの形のどちらかを満たせばよい）。
        val sample = """{"items": [{"id": "a", "price": 1, "salePrice": 1}, {"id": "b", "price": 1}]}"""
        assertEquals(emptyList(), differences(sample, """{"items": [{"id": "x", "price": 3}, {"id": "y", "price": 3, "salePrice": 2}]}"""))
        // どちらも満たさなければ、違いのいちばん少ない形との違い。
        assertEquals(listOf("$.items[1].price: キーが無い（見本は数。返さないことがあるなら、見本のこの値を null にする）"), differences(sample, """{"items": [{"id": "x", "price": 3}, {"id": "y"}]}"""))
    }

    @Test
    fun canonicallyEquivalentKeysAreTheSameKey() {
        // NFD の「か + U+3099」と NFC の「が」は同じキー。
        assertEquals(emptyList(), differences("""{"が": 1}""", "{\"が\": 2}"))
    }

    @Test
    fun nestingIsComparedUpToTheCap() {
        // 根が 0 段目。上限（64）の段の値は比べない：63 段の入れ子の中の値は比べ、64・65 段は止める。
        fun nested(depth: Int, leaf: String) = "[".repeat(depth) + leaf + "]".repeat(depth)
        val cap = 64
        assertEquals(
            listOf("$" + "[0]".repeat(cap - 1) + ": 数のはずが文字（\"x\"）"),
            differences(nested(cap - 1, "1"), nested(cap - 1, "\"x\"")),
        )
        for (depth in listOf(cap, cap + 1)) {
            val found = differences(nested(depth, "1"), nested(depth, "\"x\""))
            assertEquals(1, found.size, "$depth: $found")
            assertTrue(found[0].startsWith("$" + "[0]".repeat(cap) + ": 入れ子が深すぎて"), "$depth: $found")
        }
    }

    @Test
    fun longValuesAreCutByCodePoints() {
        // 40 文字目が絵文字（サロゲートペア）にかかっても、片割れを出さない。
        val head = "あ".repeat(38)
        val found = differences("""{"a": 1}""", "{\"a\": \"" + head + "😀😀😀\"}")
        assertEquals(listOf("$.a: 数のはずが文字（\"" + head + "😀…）"), found)
    }

    @Test
    fun nullResponseIsComparedAsNull() {
        assertEquals(listOf("$: null（見本はオブジェクト。返さないことがあるなら、見本のこの値を null にする）"), differences("""{"a": 1}""", "null"))
    }

    private fun write(dir: File, name: String, text: String): File = File(dir, name).apply {
        parentFile.mkdirs()
        writeText(text)
    }

    @Test
    fun demoResponsesMatchTheExampleContract() {
        // 見本のアプリの架空の API の答え（examples/shared/demo-responses.json）を、本番の応答とみなして契約と比べる。
        val demo = json(File(contract.parentFile, "demo-responses.json").readText())
        val entries = demo.objectValue.orEmpty().map { (endpoint, response) ->
            JsonValue.Object(linkedMapOf("request" to JsonValue.Object(mapOf("endpoint" to JsonValue.Str(endpoint))), "response" to response))
        }
        assertTrue(entries.size >= 5, "$entries")
        val dir = Files.createTempDirectory("jsonui-contract").toFile()
        val file = write(dir, "demo.json", JsonValue.Array(entries).canonicalJson)
        val result = run(contract.path, file.path)
        assertEquals(JsonUITestCli.PASSED, result.code, result.out + result.err)
        assertTrue(result.out.contains("${entries.size} 件中 ${entries.size} 件が見本と同じ形"), result.out)
    }

    @Test
    fun differencesAndUnmatchedRequestsExitWithOne() {
        val dir = Files.createTempDirectory("jsonui-contract").toFile()
        write(dir, "responses/a.json", """{"request": {"endpoint": "product"}, "response": {"name": "x", "stock": "3"}}""")
        write(dir, "responses/b.json", """[{"request": {"endpoint": "nothing"}, "response": {}}, {"request": {"endpoint": "signup"}, "response": {}}]""")
        val result = run(contract.path, File(dir, "responses").path)
        assertEquals(JsonUITestCli.FAILED, result.code, result.out + result.err)
        assertTrue(result.out.contains("$.stock: 数のはずが文字（\"3\"）"), result.out)
        assertTrue(result.out.contains("契約に当たる見本が無い"), result.out)
        assertTrue(result.out.contains("3 件中 1 件が見本と同じ形で、2 件が違った"), result.out)

        val asJson = run(contract.path, File(dir, "responses").path, "--json")
        assertEquals(JsonUITestCli.FAILED, asJson.code)
        val results = json(asJson.out)["results"]?.arrayValue.orEmpty()
        assertEquals(listOf(true, false, true), results.map { it["matched"] == JsonValue.Bool(true) })
        assertEquals("$.stock", results[0]["differences"]?.arrayValue?.single()?.get("path")?.stringValue)
    }

    @Test
    fun badArgumentsAndFilesExitWithTwo() {
        val dir = Files.createTempDirectory("jsonui-contract").toFile()
        assertEquals(JsonUITestCli.USAGE, run(contract.path).code)
        assertEquals(JsonUITestCli.USAGE, run(contract.path, File(dir, "none.json").path).code)
        assertEquals(JsonUITestCli.USAGE, run(contract.path, write(dir, "bad.json", """{"response": 1}""").path).code)
        assertEquals(JsonUITestCli.USAGE, run(contract.path, write(dir, "bad-request.json", """{"request": "x", "response": 1}""").path).code)
        // 空のフォルダは、ほかに応答のあるフォルダと並べても 2（保存先の誤りを黙って緑にしない）。
        val empty = File(dir, "empty").apply { mkdirs() }
        val good = write(dir, "good/a.json", """{"request": {"endpoint": "signup"}, "response": {}}""").parentFile
        assertEquals(JsonUITestCli.PASSED, run(contract.path, good.path).code)
        assertEquals(JsonUITestCli.USAGE, run(contract.path, empty.path).code)
        assertEquals(JsonUITestCli.USAGE, run(contract.path, good.path, empty.path).code)
        assertEquals(JsonUITestCli.USAGE, run(contract.path, write(dir, "broken.json", "{").path).code)
        assertEquals(JsonUITestCli.USAGE, run(contract.path, dir.path, "--nope").code)
        assertEquals(JsonUITestCli.USAGE, run(write(dir, "contract/c.json", """{"responses": [{"match": {}, "sample": 1}]}""").path, dir.path).code)
    }
}
