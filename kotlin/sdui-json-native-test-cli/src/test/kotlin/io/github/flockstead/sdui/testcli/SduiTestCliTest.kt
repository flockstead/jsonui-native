package io.github.flockstead.sdui.testcli

import io.github.flockstead.sdui.core.JsonValue
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.PrintStream
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * コマンド（`SduiTestCli`、#1067）を、共有の表 `schema/samples/screen-tests/` をファイルに書き出して回す。
 * 表の期待どおりに落ちる件・通る件の数と、終わりの番号を確かめる。
 */
class SduiTestCliTest {
    private val samples = File(System.getProperty("sdui.samplesDir"), "screen-tests")

    private class Run(val code: Int, val out: String, val err: String)

    private fun run(vararg args: String): Run {
        val out = ByteArrayOutputStream()
        val err = ByteArrayOutputStream()
        val code = SduiTestCli.run(args.toList(), PrintStream(out, true, "UTF-8"), PrintStream(err, true, "UTF-8"))
        return Run(code, out.toString("UTF-8"), err.toString("UTF-8"))
    }

    /** 表の件を、画面 1 つ・テスト 1 つずつのファイルに書き出す。返すのは（画面、テスト、表で通るはずの件の数、全件の数）。 */
    private fun writeTables(): Triple<File, File, Pair<Int, Int>> {
        val root = Files.createTempDirectory("sdui-json-native-test-cli").toFile()
        val screens = File(root, "screens").apply { mkdirs() }
        val tests = File(root, "tests/nested").apply { mkdirs() }
        var passing = 0
        var total = 0
        for (file in samples.listFiles().orEmpty().filter { it.extension == "json" }.sortedBy { it.name }) {
            for (c in JsonValue.parse(file.readBytes())["cases"]?.arrayValue.orEmpty()) {
                val name = "s$total"
                File(screens, "$name.json").writeText(c["screen"]!!.canonicalJson)
                val test = JsonValue.Object(mapOf("screen" to JsonValue.Str(name), "tests" to JsonValue.Array(listOf(c["test"]!!))))
                File(tests, "$name.json").writeText(test.canonicalJson)
                if (c["expect"]?.get("failures")?.arrayValue.isNullOrEmpty()) passing++
                total++
            }
        }
        return Triple(screens, File(root, "tests"), passing to total)
    }

    @Test
    fun runsTheSharedTableFromFiles() {
        val (screens, tests, counts) = writeTables()
        val (passing, total) = counts
        assertTrue(total >= 10)
        val text = run(screens.path, tests.path)
        assertEquals(SduiTestCli.FAILED, text.code, text.err)
        assertEquals(passing, Regex("(?m)^OK  ").findAll(text.out).count(), text.out)
        assertEquals(total - passing, Regex("(?m)^NG  ").findAll(text.out).count(), text.out)

        val json = run(screens.path, tests.path, "--json")
        val results = JsonValue.parse(json.out)["results"]?.arrayValue.orEmpty()
        assertEquals(total, results.size)
        assertEquals(passing, results.count { it["passed"] == JsonValue.Bool(true) })
    }

    @Test
    fun passingTestsExitWithZero() {
        val root = Files.createTempDirectory("sdui-json-native-test-cli").toFile()
        File(root, "screens").mkdirs()
        File(root, "tests").mkdirs()
        File(root, "screens/hello.json").writeText("""{"state":{"n":0},"body":{"type":"button","id":"b","props":{"title":"${'$'}{state.n} 回"},"onTap":[{"type":"setState","path":"n","value":"${'$'}{state.n + 1}"}]}}""")
        File(root, "tests/hello.json").writeText("""{"screen":"hello","tests":[{"name":"押すと増える","steps":[{"tap":"b"},{"expect":{"state":{"n":1},"text":{"b":"1 回"}}}]}]}""")
        val result = run(File(root, "screens").path, File(root, "tests").path)
        assertEquals(SduiTestCli.PASSED, result.code, result.out + result.err)
        assertTrue("OK  hello.json 押すと増える" in result.out, result.out)
    }

    @Test
    fun badArgumentsAndFilesExitWithTwo() {
        val root = Files.createTempDirectory("sdui-json-native-test-cli").toFile()
        val screens = File(root, "screens").apply { mkdirs() }
        val tests = File(root, "tests").apply { mkdirs() }
        assertEquals(SduiTestCli.USAGE, run(screens.path).code)
        assertEquals(SduiTestCli.USAGE, run(screens.path, tests.path, "--nope").code)
        assertEquals(SduiTestCli.USAGE, run(screens.path, File(root, "missing").path).code)
        // テストのファイルが無い。
        assertEquals(SduiTestCli.USAGE, run(screens.path, tests.path).code)
        // 無い画面・フォルダの外を指す名前・読めない JSON。
        for (body in listOf("""{"screen":"none","tests":[]}""", """{"screen":"../x","tests":[]}""", "{")) {
            File(tests, "t.json").writeText(body)
            assertEquals(SduiTestCli.USAGE, run(screens.path, tests.path).code, body)
        }
    }

    @Test
    fun dataContractSamplesAreTheDefaultForUnwrittenSources() {
        val root = Files.createTempDirectory("sdui-json-native-test-cli-data").toFile()
        val screens = File(root, "screens").apply { mkdirs() }
        val tests = File(root, "tests").apply { mkdirs() }
        File(screens, "cart.json").writeText(
            """
            {"version":1,"data":{"cart":{"request":{"endpoint":"cart"}},"other":{"request":{"endpoint":"none"}}},
             "body":{"type":"column","children":[
               {"type":"text","id":"count","props":{"text":"${'$'}{data.cart.value.count} 点"}},
               {"type":"text","id":"status","props":{"text":"${'$'}{data.other.status}"}}]}}
            """,
        )
        File(tests, "cart.json").writeText(
            """
            {"screen":"cart","tests":[
              {"name":"見本の応答から始める","steps":[{"expect":{"text":{"count":"2 点","status":"idle"}}}]},
              {"name":"書いた data が勝つ","given":{"data":{"cart":{"status":"success","value":{"count":5}}}},
               "steps":[{"expect":{"text":{"count":"5 点"}}}]}]}
            """,
        )
        val contract = File(root, "contract.json").apply {
            writeText("""{"responses":[{"match":{"endpoint":"cart"},"sample":{"count":2,"名前":"か\u3099ばん"}}]}""")
        }
        // 契約なしでは、データソースは読み込む前から始まる（1 つ目が落ちる）。
        assertEquals(SduiTestCli.FAILED, run(screens.path, tests.path).code)
        val with = run(screens.path, tests.path, "--data", contract.path)
        assertEquals(SduiTestCli.PASSED, with.code, with.out + with.err)
        val bad = File(root, "bad.json").apply { writeText("""{"responses":[{"match":{}}]}""") }
        val usage = run(screens.path, tests.path, "--data", bad.path)
        assertEquals(SduiTestCli.USAGE, usage.code)
        assertTrue(usage.err.contains("responses/0"), usage.err)
        assertEquals(SduiTestCli.USAGE, run(screens.path, tests.path, "--data").code)
    }

    @Test
    fun dataContractEdgeCases() {
        val root = Files.createTempDirectory("sdui-json-native-test-cli-data2").toFile()
        val screens = File(root, "screens").apply { mkdirs() }
        val tests = File(root, "tests").apply { mkdirs() }
        // 画面の data の名前は NFC の「が」、テストは NFD の「か + U+3099」で書く（同じ名前）。
        File(screens, "s.json").writeText(
            """
            {"version":1,"state":{"k":1},"data":{"が":{"request":{"endpoint":"a","page":0}}},
             "body":{"type":"text","id":"t","props":{"text":"n=${'$'}{data['が'].value.n}"}}}
            """,
        )
        // ノード単体の画面のノードの data は対象外（読み込む前から始まる）。
        File(screens, "node.json").writeText(
            """{"type":"text","id":"t","data":{"x":{"request":{"endpoint":"a","page":0}}},"props":{"text":"${'$'}{data.x.status ?? 'none'}"}}""",
        )
        File(tests, "s.json").writeText(
            """
            {"screen":"s","tests":[
              {"name":"given の他のキーは残る","given":{"state":{"k":2}},"steps":[{"expect":{"text":{"t":"n=1"},"state":{"k":2}}}]},
              {"name":"正規等価な名前で書いた data が勝つ","given":{"data":{"か\u3099":{"status":"success","value":{"n":9}}}},
               "steps":[{"expect":{"text":{"t":"n=9"}}}]},
              {"name":"形の違う given.data は実行器の失敗","given":{"data":[]},"steps":[]}]}
            """,
        )
        File(tests, "node.json").writeText("""{"screen":"node","tests":[{"name":"n","steps":[{"expect":{"text":{"t":"none"}}}]}]}""")
        val contract = File(root, "contract.json").apply {
            writeText("""{"responses":[{"match":{"endpoint":"a","page":-0},"sample":{"n":1}},{"match":{"endpoint":"a"},"sample":{"n":2}}]}""")
        }
        val result = run("--data", contract.path, "--json", screens.path, tests.path)
        assertEquals(SduiTestCli.FAILED, result.code, result.err)
        val passed = JsonValue.parse(result.out)["results"]?.arrayValue.orEmpty().map { it["passed"] == JsonValue.Bool(true) }
        // node・given の他のキー・正規等価な名前は通り、形の違う given.data だけ落ちる（先に書いた契約が勝ち、-0 と 0 は同じ）。
        assertEquals(listOf(true, true, true, false), passed, result.out)
        assertEquals(SduiTestCli.USAGE, run(screens.path, tests.path, "--data", contract.path, "--data", contract.path).code)
        assertEquals(SduiTestCli.USAGE, run(screens.path, tests.path, "--data", "--json").code)
        assertEquals(SduiTestCli.USAGE, run(screens.path, tests.path, "--data", File(root, "none.json").path).code)
        val notJson = File(root, "x.json").apply { writeText("{") }
        assertEquals(SduiTestCli.USAGE, run(screens.path, tests.path, "--data", notJson.path).code)
    }
}
