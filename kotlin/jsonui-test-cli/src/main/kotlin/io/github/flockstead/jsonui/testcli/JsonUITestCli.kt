package io.github.flockstead.jsonui.testcli

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.JsonValueParseException
import io.github.flockstead.jsonui.core.document.JsonUIComponentLibrary
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUIDocumentException
import io.github.flockstead.jsonui.core.testing.JsonUIScreenTest
import io.github.flockstead.jsonui.core.testing.JsonUIScreenTestResult
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.io.FileDescriptor
import java.io.FileOutputStream
import java.io.IOException
import java.io.PrintStream
import kotlin.system.exitProcess

/**
 * 画面 JSON のユニットテスト（仕様 `docs/spec/screen-tests.md`）を、画面のフォルダとテストのフォルダから回すコマンド（#1067）。
 *
 * ```
 * java -jar jsonui-test.jar <画面のフォルダ> <テストのフォルダ> [--json] [--data <データの契約>] [--component-library <部品の束>]
 * ```
 *
 * テストのフォルダの下の `*.json`（入れ子のフォルダも）を 1 つずつ読む。ファイルは `{"screen": "<画面の名前>", "tests": [テスト…]}` で、
 * 画面は `<画面のフォルダ>/<画面の名前>.json`。全部通れば 0、落ちたテストがあれば 1、引数・ファイルの誤りは 2 で終わる。
 * `--data` はデータの契約（`schema/data-contract.schema.json`）。当たるデータソースは、テストに書かなければ見本の応答で始める。
 * `--component-library` は部品の束（仕様 1.6 節。配信の `/v1/components/<アプリ>`）。画面が使う `@component/…` をここから展開する。
 *
 * 1 つ目の引数が `explore` なら、画面の状態をたどる検査（[ExploreCommand]、`docs/spec/screen-explore.md`）を回す。
 * `contract` なら、本番の API の応答がデータの契約の見本と同じ形かを比べる（[ContractCommand]）。
 */
public object JsonUITestCli {
    /** 終わりの番号: 全部通った。 */
    public const val PASSED: Int = 0

    /** 終わりの番号: 落ちたテストがある。 */
    public const val FAILED: Int = 1

    /** 終わりの番号: 引数・ファイルが読めない。 */
    public const val USAGE: Int = 2

    /** 1 つのテストの時間切れ（ミリ秒）。偽の取得・ハンドラは待たないので、届くのは実行器の不具合のときだけ。 */
    private const val TIMEOUT_MS = 10_000L

    /** [args] で回し、終わりの番号を返す（[exitProcess] は呼ばない）。 */
    public fun run(args: List<String>, out: PrintStream, err: PrintStream): Int {
        if (args.firstOrNull() == "explore") return ExploreCommand.run(args.drop(1), out, err)
        if (args.firstOrNull() == "contract") return ContractCommand.run(args.drop(1), out, err)
        val options = HashMap<String, String>()
        val paths = mutableListOf<String>()
        var json = false
        var i = 0
        while (i < args.size) {
            val arg = args[i]
            when {
                arg == "--json" -> json = true
                arg in VALUE_OPTIONS -> {
                    val value = args.getOrNull(i + 1)
                    if (value == null || value.startsWith("--") || arg in options) return usage(err, null)
                    options[arg] = value
                    i++
                }
                arg.startsWith("--") -> return usage(err, "知らないオプション: $arg")
                else -> paths += arg
            }
            i++
        }
        if (paths.size != 2) return usage(err, null)
        val screens = File(paths[0])
        val tests = File(paths[1])
        for (dir in listOf(screens, tests)) {
            if (!dir.isDirectory) {
                err.println("フォルダが無い: $dir")
                return USAGE
            }
        }
        val contract = options["--data"]?.let { path ->
            readJson(path, "データの契約", err)?.let { DataContract.parse(it) }?.getOrElse {
                err.println("データの契約が読めない（$path）: ${it.message}")
                return USAGE
            } ?: return USAGE
        }
        val library = options["--component-library"]?.let { path ->
            val value = readJson(path, "部品の束", err) ?: return USAGE
            try {
                JsonUIComponentLibrary.parse(value)
            } catch (e: JsonUIDocumentException) {
                err.println("部品の束のルートが読めない（$path）: ${e.message}")
                return USAGE
            }
        } ?: JsonUIComponentLibrary.EMPTY
        // 束の中身の誤りは画面のパースでは報告されない（束を読んだ側が出す）。落ちにはせず、注意として出す。
        if (library.issues.isNotEmpty()) {
            err.println("注意 部品の束: ${library.issues.size} 件の報告（${library.issues.take(3).joinToString { "${it.code.rawValue} ${it.location}" }}）")
        }
        val files = tests.walkTopDown().filter { it.isFile && it.extension == "json" }.sortedBy { it.relativeTo(tests).invariantSeparatorsPath }.toList()
        if (files.isEmpty()) {
            err.println("テストのファイル（*.json）が無い: $tests")
            return USAGE
        }
        val outcomes = mutableListOf<Outcome>()
        for (file in files) {
            val relative = file.relativeTo(tests).invariantSeparatorsPath
            val loaded = load(file, screens, library)
            if (loaded is Loaded.Error) {
                err.println("$relative: ${loaded.message}")
                return USAGE
            }
            loaded as Loaded.Ok
            for ((index, written) in loaded.tests.withIndex()) {
                val test = contract?.withDefaults(loaded.document, written) ?: written
                val result = runBlocking { withTimeoutOrNull(TIMEOUT_MS) { JsonUIScreenTest.run(loaded.document, test) } }
                outcomes += Outcome(relative, loaded.screen, index, result, loaded.document.issues)
            }
        }
        if (json) printJson(outcomes, out) else printText(outcomes, out)
        return if (outcomes.all { it.result?.passed == true }) PASSED else FAILED
    }

    /** 1 つのテストの結果。[result] が `null` なら時間切れ。 */
    private class Outcome(val file: String, val screen: String, val index: Int, val result: JsonUIScreenTestResult?, val parseIssues: List<JsonUIIssue>) {
        val label: String get() = result?.name ?: "#$index"
    }

    private sealed interface Loaded {
        class Ok(val screen: String, val document: JsonUIDocument, val tests: List<JsonValue>) : Loaded

        class Error(val message: String) : Loaded
    }

    private fun load(file: File, screens: File, library: JsonUIComponentLibrary): Loaded {
        val value = try {
            JsonValue.parse(file.readBytes())
        } catch (e: IOException) {
            return Loaded.Error("読めない: ${e.message}")
        } catch (e: JsonValueParseException) {
            return Loaded.Error("JSON として読めない: ${e.message}")
        }
        val screen = value["screen"]?.stringValue ?: return Loaded.Error("screen（画面の名前）が無い")
        val tests = value["tests"]?.arrayValue ?: return Loaded.Error("tests（テストの配列）が無い")
        // 画面の名前でフォルダの外を指さない（`../` や絶対パスを断る）。
        val screenFile = File(screens, "$screen.json")
        val inside = screenFile.canonicalFile.toPath().startsWith(screens.canonicalFile.toPath())
        if (screen.isEmpty() || !inside) return Loaded.Error("画面の名前が不正: $screen")
        if (!screenFile.isFile) return Loaded.Error("画面が無い: $screenFile")
        val document = try {
            JsonUIDocument.parse(JsonValue.parse(screenFile.readBytes()), library)
        } catch (e: IOException) {
            return Loaded.Error("画面が読めない: ${e.message}")
        } catch (e: JsonValueParseException) {
            return Loaded.Error("画面が JSON として読めない: ${e.message}")
        } catch (e: JsonUIDocumentException) {
            return Loaded.Error("画面のルートが読めない: ${e.message}")
        }
        return Loaded.Ok(screen, document, tests)
    }

    private val VALUE_OPTIONS = setOf("--data", "--component-library")

    private fun usage(err: PrintStream, detail: String?): Int {
        err.println("使い方: java -jar jsonui-test.jar <画面のフォルダ> <テストのフォルダ> [--json] [--data <データの契約>] [--component-library <部品の束>]")
        if (detail != null) err.println(detail)
        return USAGE
    }

    private fun readJson(path: String, label: String, err: PrintStream): JsonValue? = try {
        JsonValue.parse(File(path).readBytes())
    } catch (e: IOException) {
        err.println("${label}が読めない（$path）: ${e.message}")
        null
    } catch (e: JsonValueParseException) {
        err.println("${label}が JSON として読めない（$path）: ${e.message}")
        null
    }

    private fun printText(outcomes: List<Outcome>, out: PrintStream) {
        val warned = mutableSetOf<String>()
        for (o in outcomes) {
            if (o.parseIssues.isNotEmpty() && warned.add(o.screen)) {
                out.println("注意 ${o.screen}: 画面の読み込みで ${o.parseIssues.size} 件の報告（${o.parseIssues.take(3).joinToString { "${it.code.rawValue} ${it.location}" }}）")
            }
            val result = o.result
            when {
                result == null -> out.println("NG  ${o.file} ${o.label}: 時間切れ")
                result.passed -> out.println("OK  ${o.file} ${o.label}")
                else -> {
                    out.println("NG  ${o.file} ${o.label}")
                    for (f in result.failures) {
                        val where = if (f.step < 0) "テスト" else "手順 ${f.step}"
                        out.println("    $where ${f.check.rawValue}${if (f.target.isEmpty()) "" else " ${f.target}"}: ${f.message}")
                    }
                }
            }
        }
        val failed = outcomes.count { it.result?.passed != true }
        out.println("${outcomes.size} 件中 ${outcomes.size - failed} 件が通り、$failed 件が落ちた")
    }

    private fun printJson(outcomes: List<Outcome>, out: PrintStream) {
        val list = outcomes.map { o ->
            val result = o.result
            val failures = result?.failures?.map { f ->
                JsonValue.Object(
                    linkedMapOf(
                        "step" to JsonValue.Number(f.step.toDouble()),
                        "check" to JsonValue.Str(f.check.rawValue),
                        "target" to JsonValue.Str(f.target),
                        "message" to JsonValue.Str(f.message),
                    ),
                )
            } ?: listOf(JsonValue.Object(mapOf("step" to JsonValue.Number(-1.0), "check" to JsonValue.Str("timeout"), "target" to JsonValue.Str(""), "message" to JsonValue.Str("時間切れ"))))
            JsonValue.Object(
                linkedMapOf(
                    "file" to JsonValue.Str(o.file),
                    "screen" to JsonValue.Str(o.screen),
                    "index" to JsonValue.Number(o.index.toDouble()),
                    "name" to (result?.name?.let { JsonValue.Str(it) } ?: JsonValue.Null),
                    "passed" to JsonValue.Bool(result?.passed == true),
                    "failures" to JsonValue.Array(failures),
                ),
            )
        }
        out.println(JsonValue.Object(mapOf("results" to JsonValue.Array(list))).canonicalJson)
    }
}

/** `java -jar jsonui-test.jar` の入り口。 */
public fun main(args: Array<String>) {
    // 端末のロケールによらず UTF-8 で書く（日本語の名前・文言が化けないように）。
    val out = PrintStream(FileOutputStream(FileDescriptor.out), true, "UTF-8")
    val err = PrintStream(FileOutputStream(FileDescriptor.err), true, "UTF-8")
    exitProcess(JsonUITestCli.run(args.toList(), out, err))
}
