package io.github.flockstead.jsonui.testcli

import io.github.flockstead.jsonui.core.JsonValue
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.PrintStream
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * `jsonui-test.jar explore`（[ExploreCommand]、#1085 の段 4）。ライブラリ自身の見本 `tools/editor/samples` を全部たどり、
 * 見つけたものが 0 のままかを確かめる（見本に行き止まり・読み違いを入れたら、ここが赤くなる）。
 */
class ExploreCommandTest {
    private val editorSamples = File(System.getProperty("jsonui.editorSamplesDir"))
    private val contract = File(System.getProperty("jsonui.dataContract"))

    private class Run(val code: Int, val out: String, val err: String)

    private fun run(vararg args: String): Run {
        val out = ByteArrayOutputStream()
        val err = ByteArrayOutputStream()
        val code = JsonUITestCli.run(listOf("explore") + args, PrintStream(out, true, "UTF-8"), PrintStream(err, true, "UTF-8"))
        return Run(code, out.toString("UTF-8"), err.toString("UTF-8"))
    }

    @Test
    fun librarySamplesHaveNoFindings() {
        val folders = editorSamples.listFiles().orEmpty().filter { it.isDirectory }.sortedBy { it.name }
        assertTrue(folders.any { it.name == "catalog" }, "見本のフォルダが見つからない: $editorSamples")
        for (folder in folders) {
            val library = File(editorSamples, "${folder.name}.components.json")
            val args = listOf(folder.path, "--data", contract.path) + (if (library.isFile) listOf("--component-library", library.path) else emptyList())
            val result = run(*args.toTypedArray())
            assertEquals(JsonUITestCli.PASSED, result.code, "${folder.name}:\n${result.out}${result.err}")
        }
    }

    private fun write(dir: File, name: String, json: String): File = File(dir, name).apply {
        parentFile.mkdirs()
        writeText(json)
    }

    @Test
    fun findingsExitWithOneAndAreListedAsJson() {
        val root = Files.createTempDirectory("jsonui-explore").toFile()
        val screens = File(root, "screens")
        // 押すと無いキーを読む画面と、何も見つからない画面。アプリの文書（body も type も無い）は読み飛ばす。
        write(screens, "a.json", """{"state":{"user":null},"body":{"type":"column","children":[{"type":"button","id":"go","props":{"title":"go"},"onTap":{"type":"setState","path":"user","value":{}}},{"type":"text","props":{"text":"${'$'}{state.user.name}"}}]}}""")
        write(screens, "nested/b.json", """{"body":{"type":"text","props":{"text":"ok"}}}""")
        write(screens, "app.json", """{"tabs":[]}""")
        val text = run(screens.path)
        assertEquals(JsonUITestCli.FAILED, text.code, text.err)
        assertTrue(text.out.contains("NG  a.json"), text.out)
        assertTrue(text.out.contains("undefinedRead state.user.name"), text.out)
        assertTrue(text.out.contains("OK  nested/b.json"), text.out)
        assertTrue(text.out.contains("2 画面中 1 画面"), text.out)

        val json = run(screens.path, "--json")
        val list = JsonValue.parse(json.out)["screens"]?.arrayValue.orEmpty()
        assertEquals(listOf("a.json", "nested/b.json"), list.map { it["file"]?.stringValue })
        val finding = list[0]["findings"]?.arrayValue?.single()
        assertEquals("undefinedRead", finding?.get("kind")?.stringValue)
        assertEquals("go", finding?.get("steps")?.arrayValue?.single()?.get("node")?.stringValue)
        assertEquals("go", finding?.get("test")?.get("steps")?.arrayValue?.firstOrNull()?.get("tap")?.stringValue)

        // 上限を 0 手にすると、押す前の状態だけを見る（打ち切ったと、当たった上限の名前つきで出る。#1406）。
        val shallow = run(screens.path, "--max-depth", "0")
        assertEquals(JsonUITestCli.PASSED, shallow.code, shallow.out)
        assertTrue(shallow.out.contains("上限（maxDepth）で打ち切り"), shallow.out)
        val shallowJson = run(screens.path, "--max-depth", "0", "--json")
        assertTrue(shallowJson.out.contains(""""truncatedBy":["maxDepth"]"""), shallowJson.out)
    }

    @Test
    fun inputsWithoutCandidatesAreListedButNotFailures() {
        val root = Files.createTempDirectory("jsonui-explore-skipped").toFile()
        val screens = File(root, "screens")
        // 範囲の slider は値を入れない。見つけたものには数えない（終わりは 0）が、入れなかった入力として書く（#1480）。
        write(screens, "s.json", """{"state":{"price":[0,10]},"body":{"type":"slider","id":"price","props":{"bind":"price","min":0,"max":10,"range":true}}}""")
        val text = run(screens.path)
        assertEquals(JsonUITestCli.PASSED, text.code, text.out)
        assertTrue(text.out.contains("値を入れていない入力 price @ body（range）"), text.out)
        val json = run(screens.path, "--json")
        assertTrue(json.out.contains(""""notExplored":[{"location":"body","node":"price","reason":"range"}]"""), json.out)
    }

    @Test
    fun everyMatchingContractSampleIsExplored() {
        val root = Files.createTempDirectory("jsonui-explore-samples").toFile()
        val screens = File(root, "screens")
        // 注文の状態で出し分けるボタン。契約の同じ match に状態の違う見本を 2 つ並べれば、どちらのボタンも押せる（neverOperable にならない）。
        write(
            screens,
            "order.json",
            """{"state":{"n":0},"data":{"order":{"request":{"endpoint":"order"}}},"body":{"type":"column","children":[""" +
                """{"type":"button","id":"cancel","visible":"${'$'}{data.order.value.status == 'preparing'}","props":{"title":"取り消す"},"onTap":{"type":"setState","path":"n","value":1}},""" +
                """{"type":"button","id":"again","visible":"${'$'}{data.order.value.status == 'delivered'}","props":{"title":"もう一度"},"onTap":{"type":"setState","path":"n","value":2}}]}}""",
        )
        val one = write(root, "one.json", """{"responses":[{"match":{"endpoint":"order"},"sample":{"status":"preparing"}}]}""")
        val two = write(
            root,
            "two.json",
            """{"responses":[{"match":{"endpoint":"order"},"sample":{"status":"preparing"}},{"match":{"endpoint":"order"},"sample":{"status":"delivered"}},""" +
                """{"match":{"endpoint":"order"},"sample":{"status":"preparing"}}]}""",
        )
        val first = run(screens.path, "--data", one.path)
        assertEquals(JsonUITestCli.FAILED, first.code, first.out)
        assertTrue(first.out.contains("neverOperable again"), first.out)
        val both = run(screens.path, "--data", two.path)
        assertEquals(JsonUITestCli.PASSED, both.code, both.out + both.err)
    }

    @Test
    fun contractSamplesAnswerRequestActions() {
        val root = Files.createTempDirectory("jsonui-explore-requests").toFile()
        val screens = File(root, "screens")
        // 送ると受付番号を state に書き、完了の表示（戻るボタン）に変わる。成功の値が null なら戻るボタンは出ない（neverOperable）。
        write(
            screens,
            "send.json",
            """{"state":{"receipt":null,"n":0},"body":{"type":"column","children":[""" +
                """{"type":"button","id":"send","visible":"${'$'}{state.receipt == null}","props":{"title":"送る"},""" +
                """"onTap":{"type":"request","request":{"endpoint":"x.create"},"onSuccess":{"type":"setState","path":"receipt","value":"${'$'}{result.receiptId}"}}},""" +
                """{"type":"button","id":"back","visible":"${'$'}{state.receipt != null}","props":{"title":"戻る"},"onTap":{"type":"setState","path":"receipt","value":null}}]}}""",
        )
        val none = write(root, "none.json", """{"responses":[{"match":{"endpoint":"other"},"sample":{"receiptId":"RT-1"}}]}""")
        val missing = run(screens.path, "--data", none.path)
        assertEquals(JsonUITestCli.FAILED, missing.code, missing.out)
        assertTrue(missing.out.contains("neverOperable back"), missing.out)
        val contract = write(root, "contract.json", """{"responses":[{"match":{"endpoint":"x.create"},"sample":{"receiptId":"RT-1"}}]}""")
        val found = run(screens.path, "--data", contract.path)
        assertEquals(JsonUITestCli.PASSED, found.code, found.out + found.err)
    }

    /** 契約の行の `errors`（失敗の見本）を、当たる `request` アクションの失敗の候補にする（#1430）。形の違う `errors` は使い方の誤り。 */
    @Test
    fun contractErrorsAnswerRequestFailures() {
        val root = Files.createTempDirectory("jsonui-explore-errors").toFile()
        val screens = File(root, "screens")
        // 失敗の data の欄ごとの誤りを state に写し、そのまま数と足す（typeMismatch）。data が null の決まった失敗では写さない。
        write(
            screens,
            "save.json",
            """{"state":{"n":0},"body":{"type":"button","id":"save","props":{"title":"保存"},""" +
                """"onTap":{"type":"request","request":{"endpoint":"addr.save"},"onFailure":{"type":"if","condition":"${'$'}{result.error.data != null}",""" +
                """"then":{"type":"setState","path":"n","value":"${'$'}{state.n + result.error.data.fields.zip}"}}}}}""",
        )
        val plain = write(root, "plain.json", """{"responses":[{"match":{"endpoint":"addr.save"},"sample":{}}]}""")
        assertEquals(JsonUITestCli.PASSED, run(screens.path, "--data", plain.path).code)
        val withErrors = write(
            root,
            "errors.json",
            """{"responses":[{"match":{"endpoint":"addr.save"},"sample":{},"errors":[{"message":"入力に誤り","data":{"fields":{"zip":"形が違います"}}}]}]}""",
        )
        val found = run(screens.path, "--data", withErrors.path, "--json")
        assertEquals(JsonUITestCli.FAILED, found.code, found.out + found.err)
        assertTrue(found.out.contains("typeMismatch"), found.out)
        assertTrue(found.out.contains(""""fail":"入力に誤り""""), found.out)
        val bad = write(root, "bad.json", """{"responses":[{"match":{"endpoint":"addr.save"},"sample":{},"errors":[{"data":1}]}]}""")
        val wrong = run(screens.path, "--data", bad.path)
        assertEquals(JsonUITestCli.USAGE, wrong.code, wrong.out + wrong.err)
    }

    @Test
    fun givenSetsTheStartForEveryScreen() {
        val root = Files.createTempDirectory("jsonui-explore-given").toFile()
        val screens = File(root, "screens")
        // env.now で出す期限内のボタン。押すと数と文字を足す（typeMismatch）。given の env が無ければボタンは出ず、何も見つからない。
        write(
            screens,
            "late.json",
            """{"state":{"n":0},"body":{"type":"button","id":"send","visible":"${'$'}{env.now < 100}","props":{"title":"送る"},""" +
                """"onTap":{"type":"setState","path":"n","value":"${'$'}{state.n + 'a'}"}}}""",
        )
        assertEquals(JsonUITestCli.PASSED, run(screens.path).code)
        val given = write(root, "given.json", """{"env":{"now":50}}""")
        val found = run(screens.path, "--given", given.path, "--json")
        assertEquals(JsonUITestCli.FAILED, found.code, found.out + found.err)
        assertTrue(found.out.contains("typeMismatch"), found.out)
        // 手順のテストの given にも env が入る。
        assertTrue(found.out.contains(""""env":{"now":50}"""), found.out)
        val late = write(root, "late-given.json", """{"env":{"now":500}}""")
        assertEquals(JsonUITestCli.PASSED, run(screens.path, "--given", late.path).code)
        // given は state・data・env だけを持つオブジェクト。
        assertEquals(JsonUITestCli.USAGE, run(screens.path, "--given", write(root, "g1.json", "[]").path).code)
        val wrongKey = run(screens.path, "--given", write(root, "g2.json", """{"envs":{}}""").path)
        assertEquals(JsonUITestCli.USAGE, wrongKey.code)
        assertTrue(wrongKey.err.contains("envs"), wrongKey.err)
    }

    @Test
    fun onResultRunsWithWhatTheOpenedScreenReturns() {
        val root = Files.createTempDirectory("jsonui-explore-result").toFile()
        val screens = File(root, "screens")
        // 開いた画面 pick は back で {label} を返す。開く側の onResult は綴り違いの result.lable を読む（#1483）。
        write(
            screens,
            "pick.json",
            """{"body":{"type":"button","id":"done","props":{"title":"決める"},"onTap":{"type":"back","result":{"label":"午前"}}}}""",
        )
        write(
            screens,
            "home.json",
            """{"state":{"picked":null},"body":{"type":"button","id":"open","props":{"title":"選ぶ"},""" +
                """"onTap":{"type":"navigate","route":"pick","onResult":{"type":"setState","path":"picked","value":"${'$'}{result.lable}"}}}}""",
        )
        // 別のフォルダの同じ名前の画面は行き先にしない。
        write(screens, "other/home.json", File(screens, "home.json").readText())
        val found = run(screens.path, "--json")
        assertEquals(JsonUITestCli.FAILED, found.code, found.out + found.err)
        val list = JsonValue.parse(found.out)["screens"]?.arrayValue.orEmpty().associateBy { it["file"]?.stringValue }
        val finding = list["home.json"]?.get("findings")?.arrayValue?.single()
        assertEquals("result.lable", finding?.get("code")?.stringValue, found.out)
        assertEquals(listOf("result"), finding?.get("steps")?.arrayValue?.single()?.get("outcomes")?.arrayValue?.map { it.stringValue })
        assertEquals("""[{"label":"午前"}]""", list["pick.json"]?.get("returns")?.canonicalJson)
        assertEquals(0, list["other/home.json"]?.get("findings")?.arrayValue?.size, found.out)
    }

    @Test
    fun badArgumentsExitWithTwo() {
        val root = Files.createTempDirectory("jsonui-explore-args").toFile()
        val screens = File(root, "screens").apply { mkdirs() }
        assertEquals(JsonUITestCli.USAGE, run().code)
        // 画面が 1 つも無い。
        assertEquals(JsonUITestCli.USAGE, run(screens.path).code)
        write(screens, "a.json", """{"body":{"type":"text"}}""")
        assertEquals(JsonUITestCli.PASSED, run(screens.path).code)
        assertEquals(JsonUITestCli.USAGE, run(screens.path, screens.path).code)
        assertEquals(JsonUITestCli.USAGE, run(screens.path, "--nope").code)
        assertEquals(JsonUITestCli.USAGE, run(File(root, "missing").path).code)
        assertEquals(JsonUITestCli.USAGE, run(screens.path, "--max-depth").code)
        assertEquals(JsonUITestCli.USAGE, run(screens.path, "--max-depth", "-1").code)
        assertEquals(JsonUITestCli.USAGE, run(screens.path, "--max-states", "x").code)
        assertEquals(JsonUITestCli.USAGE, run(screens.path, "--max-runs", "1", "--max-runs", "2").code)
        assertEquals(JsonUITestCli.USAGE, run(screens.path, "--data", File(root, "none.json").path).code)
        val notJson = write(root, "bad.json", "{")
        assertEquals(JsonUITestCli.USAGE, run(screens.path, "--data", notJson.path).code)
        assertEquals(JsonUITestCli.USAGE, run(screens.path, "--component-library", write(root, "lib.json", "[]").path).code)
        // 読めない画面の JSON は誤り。
        write(screens, "broken.json", "{")
        assertEquals(JsonUITestCli.USAGE, run(screens.path).code)
    }
}
