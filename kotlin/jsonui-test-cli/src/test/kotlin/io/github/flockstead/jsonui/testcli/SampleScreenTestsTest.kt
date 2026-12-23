package io.github.flockstead.jsonui.testcli

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.PrintStream
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * ライブラリ自身の見本の画面（`tools/editor/samples`）の画面のユニットテスト（`tools/editor/screen-tests`、#1125）を、
 * 利用者と同じくコマンド（`jsonui-test.jar <画面> <テスト> --data <契約> --component-library <束>`）で回す。
 * Swift は同じファイルをコアの実行器で回す（`SampleScreenTestTests`）。
 */
class SampleScreenTestsTest {
    private val editorSamples = File(property("jsonui.editorSamplesDir"))
    private val screenTests = File(property("jsonui.editorScreenTestsDir"))
    private val contract = File(property("jsonui.dataContract"))

    private fun property(name: String): String = checkNotNull(System.getProperty(name)) { "$name が無い（Gradle の :jsonui-test-cli:test から回す）" }

    private class Run(val code: Int, val out: String, val err: String)

    private fun run(vararg args: String): Run {
        val out = ByteArrayOutputStream()
        val err = ByteArrayOutputStream()
        val code = JsonUITestCli.run(args.toList(), PrintStream(out, true, "UTF-8"), PrintStream(err, true, "UTF-8"))
        return Run(code, out.toString("UTF-8"), err.toString("UTF-8"))
    }

    @Test
    fun librarySampleScreensPassTheirTests() {
        val apps = screenTests.listFiles().orEmpty().filter { it.isDirectory }.sortedBy { it.name }
        assertTrue(apps.any { it.name == "catalog" }, "見本のテストのフォルダが見つからない: $screenTests")
        var total = 0
        for (app in apps) {
            val library = File(editorSamples, "${app.name}.components.json")
            val args = listOf(File(editorSamples, app.name).path, app.path, "--data", contract.path) +
                (if (library.isFile) listOf("--component-library", library.path) else emptyList())
            val result = run(*args.toTypedArray())
            assertEquals(JsonUITestCli.PASSED, result.code, "${app.name}:\n${result.out}${result.err}")
            // 画面の読み込みの報告（知らない部品など）が出たら、テストが見ている画面が描くものと違う。
            assertTrue((result.out + result.err).lines().none { it.startsWith("注意 ") }, "${app.name}:\n${result.out}${result.err}")
            total += result.out.lines().count { it.startsWith("OK  ") }
        }
        assertTrue(total >= 14, "見本のテストが少ない: $total")
    }

    @Test
    fun componentLibraryExpandsScreenComponents() {
        val root = Files.createTempDirectory("jsonui-test-cli-library").toFile()
        val screens = File(root, "screens").apply { mkdirs() }
        val tests = File(root, "tests").apply { mkdirs() }
        File(screens, "s.json").writeText(
            """{"version":1,"body":{"type":"column","children":[{"type":"@component/badge","id":"b","args":{"label":"新着"}}]}}""",
        )
        File(tests, "s.json").writeText(
            """{"screen":"s","tests":[{"name":"束の部品を args で描く","steps":[{"expect":{"visible":["inner"],"text":{"inner":"新着"}}}]}]}""",
        )
        val library = File(root, "library.json").apply {
            writeText("""{"version":1,"components":{"badge":{"args":{"label":""},"body":{"type":"row","children":[{"type":"text","id":"inner","props":{"text":"${'$'}{args.label}"}}]}}}}""")
        }
        // 束なしでは知らない部品（読み込みの注意）で、中のノードが無い。
        val without = run(screens.path, tests.path)
        assertEquals(JsonUITestCli.FAILED, without.code, without.out + without.err)
        assertTrue("注意 s" in without.out, without.out)
        val with = run(screens.path, tests.path, "--component-library", library.path)
        assertEquals(JsonUITestCli.PASSED, with.code, with.out + with.err)
        // 束の中身の誤りは注意として出す（落ちにはしない）。
        val odd = File(root, "odd.json").apply {
            writeText("""{"version":1,"extra":1,"components":{"badge":{"args":{"label":""},"body":{"type":"row","children":[{"type":"text","id":"inner","props":{"text":"${'$'}{args.label}"}}]}}}}""")
        }
        val warned = run(screens.path, tests.path, "--component-library", odd.path)
        assertEquals(JsonUITestCli.PASSED, warned.code, warned.out + warned.err)
        assertTrue(warned.err.lines().any { it.startsWith("注意 部品の束") }, warned.err)
        // 束が無い・読めない・ルートが違う・2 回書いた・値が無い。
        val notJson = File(root, "x.json").apply { writeText("{") }
        val notObject = File(root, "y.json").apply { writeText("[]") }
        for (path in listOf(File(root, "none.json").path, notJson.path, notObject.path)) {
            assertEquals(JsonUITestCli.USAGE, run(screens.path, tests.path, "--component-library", path).code, path)
        }
        assertEquals(JsonUITestCli.USAGE, run(screens.path, tests.path, "--component-library", library.path, "--component-library", library.path).code)
        assertEquals(JsonUITestCli.USAGE, run(screens.path, tests.path, "--component-library").code)
    }
}
