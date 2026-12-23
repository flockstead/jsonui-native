package io.github.flockstead.sdui.testcli

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.JsonValueParseException
import io.github.flockstead.sdui.core.document.SduiComponentLibrary
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiDocumentException
import io.github.flockstead.sdui.core.testing.SduiScreenExploreFinding
import io.github.flockstead.sdui.core.testing.SduiScreenExploreLimits
import io.github.flockstead.sdui.core.testing.SduiScreenExploreResult
import io.github.flockstead.sdui.core.testing.SduiScreenExploreSkippedInput
import io.github.flockstead.sdui.core.testing.SduiScreenExplorer
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.io.IOException
import java.io.PrintStream

/**
 * 画面のフォルダの画面を 1 つずつ、状態をたどって確かめる（`sdui-test.jar explore`。仕様 `docs/spec/screen-explore.md`、#1085）。
 *
 * ```
 * java -jar sdui-test.jar explore <画面のフォルダ> [--data <データの契約>] [--component-library <部品の束>] [--given <初めの様子>]
 *     [--json] [--max-depth <数>] [--max-states <数>] [--max-runs <数>]
 * ```
 *
 * フォルダの下の `*.json`（入れ子のフォルダも）のうち、ルートが `body` か `type` を持つオブジェクトを画面として読む（アプリの文書・
 * テーマ・部品の束は読み飛ばす）。見つけたものが無ければ 0、あれば 1、引数・ファイルの誤りは 2 で終わる。
 * `--data` の見本の応答は、当たるデータソースと `request` アクションに届きうる値としてたどる。`--given` は初めの様子（`{state?, data?, env?}`。画面の
 * ユニットテストの `given` と同じ重ね方）で、どの画面もそこから始める（`env.now`・`env.route` で出し分ける画面を、その値でたどる）。
 * `navigate` の `onResult` は、同じフォルダの行き先の画面（ファイル名から `.json` を除いた名前）をたどって `back` が返した値で走らせる
 * （全部の画面を 1 回たどった後、`onResult` を持つ画面だけたどり直す）。
 */
internal object ExploreCommand {
    private const val USAGE_TEXT =
        "使い方: java -jar sdui-test.jar explore <画面のフォルダ> [--data <データの契約>] [--component-library <部品の束>] [--given <初めの様子>] [--json] " +
            "[--max-depth <数>] [--max-states <数>] [--max-runs <数>]"

    /** 1 つの画面の時間切れ（ミリ秒）。上限の中でたどるので、届くのは探索器の不具合のときだけ。 */
    private const val TIMEOUT_MS = 60_000L

    private val VALUE_OPTIONS = setOf("--data", "--component-library", "--given", "--max-depth", "--max-states", "--max-runs")

    fun run(args: List<String>, out: PrintStream, err: PrintStream): Int {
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
        if (paths.size != 1) return usage(err, null)
        val defaults = SduiScreenExploreLimits()
        val limits = SduiScreenExploreLimits(
            maxDepth = number(options["--max-depth"], defaults.maxDepth) ?: return usage(err, "--max-depth は 0 以上の整数"),
            maxStates = number(options["--max-states"], defaults.maxStates) ?: return usage(err, "--max-states は 0 以上の整数"),
            maxRuns = number(options["--max-runs"], defaults.maxRuns) ?: return usage(err, "--max-runs は 0 以上の整数"),
        )
        val screens = File(paths[0])
        if (!screens.isDirectory) {
            err.println("フォルダが無い: $screens")
            return SduiTestCli.USAGE
        }
        val contract = options["--data"]?.let { path ->
            readJson(path, "データの契約", err)?.let { DataContract.parse(it) }?.getOrElse {
                err.println("データの契約が読めない（$path）: ${it.message}")
                return SduiTestCli.USAGE
            } ?: return SduiTestCli.USAGE
        }
        // 部品の束の部品が onResult を持てば、どの画面もたどり直す（画面の JSON だけでは使うかが分からない）。
        var libraryHasOnResult = false
        val library = options["--component-library"]?.let { path ->
            val value = readJson(path, "部品の束", err) ?: return SduiTestCli.USAGE
            libraryHasOnResult = hasOnResult(value, 0)
            try {
                SduiComponentLibrary.parse(value)
            } catch (e: SduiDocumentException) {
                err.println("部品の束のルートが読めない（$path）: ${e.message}")
                return SduiTestCli.USAGE
            }
        } ?: SduiComponentLibrary.EMPTY
        val given = options["--given"]?.let { path ->
            val value = readJson(path, "初めの様子", err) ?: return SduiTestCli.USAGE
            val fields = value.objectValue
            val unknown = fields?.keys.orEmpty() - setOf("state", "data", "env")
            if (fields == null || unknown.isNotEmpty()) {
                err.println("初めの様子（$path）は state・data・env だけを持つオブジェクト${if (unknown.isEmpty()) "" else "（知らないキー: ${unknown.sorted().joinToString("・")}）"}")
                return SduiTestCli.USAGE
            }
            value
        }

        val files = screens.walkTopDown().filter { it.isFile && it.extension == "json" }.sortedBy { it.relativeTo(screens).invariantSeparatorsPath }.toList()
        val screensRead = mutableListOf<Triple<String, JsonValue, SduiDocument>>()
        for (file in files) {
            val relative = file.relativeTo(screens).invariantSeparatorsPath
            val value = readJson(file.path, relative, err) ?: return SduiTestCli.USAGE
            if (value["body"] == null && value["type"] == null) continue
            val document = try {
                SduiDocument.parse(value, library)
            } catch (e: SduiDocumentException) {
                err.println("$relative: 画面のルートが読めない: ${e.message}")
                return SduiTestCli.USAGE
            }
            screensRead += Triple(relative, value, document)
        }
        val explore = { document: SduiDocument, results: Map<String, List<JsonValue>> ->
            val responses = contract?.responsesFor(document).orEmpty()
            val requests = contract?.requestSamples().orEmpty()
            runBlocking {
                withTimeoutOrNull(TIMEOUT_MS) {
                    SduiScreenExplorer.explore(document, given = given, limits = limits, responses = responses, requests = requests, results = results)
                }
            }
        }
        val outcomes = screensRead.map { (relative, _, document) -> relative to explore(document, emptyMap()) }.toMutableList()
        // navigate の onResult を、同じフォルダの行き先の画面（名前 = ファイル名から .json を除いたもの）が back で返した値でたどり直す（#1483）。
        val returns = outcomes.associate { (relative, result) -> relative.removeSuffix(".json") to result?.returns.orEmpty() }
        for ((i, screen) in screensRead.withIndex()) {
            val (relative, value, document) = screen
            if (!libraryHasOnResult && !hasOnResult(value, 0)) continue
            val folder = relative.substringBeforeLast('/', "")
            val results = returns.filter { (name, values) -> values.isNotEmpty() && name.substringBeforeLast('/', "") == folder }
                .mapKeys { (name, _) -> name.substringAfterLast('/') }
            if (results.isNotEmpty()) outcomes[i] = relative to explore(document, results)
        }
        if (outcomes.isEmpty()) {
            err.println("画面（*.json）が無い: $screens")
            return SduiTestCli.USAGE
        }
        if (json) printJson(outcomes, out) else printText(outcomes, out)
        return if (outcomes.all { (_, r) -> r != null && r.findings.isEmpty() }) SduiTestCli.PASSED else SduiTestCli.FAILED
    }

    /** 画面の JSON のどこかに `onResult` があるか（深さ [MAX_DEPTH] まで）。 */
    private fun hasOnResult(value: JsonValue, depth: Int): Boolean = when {
        depth > MAX_DEPTH -> false
        value is JsonValue.Object -> "onResult" in value.fields || value.fields.values.any { hasOnResult(it, depth + 1) }
        value is JsonValue.Array -> value.items.any { hasOnResult(it, depth + 1) }
        else -> false
    }

    private const val MAX_DEPTH = 256

    private fun usage(err: PrintStream, detail: String?): Int {
        err.println(USAGE_TEXT)
        if (detail != null) err.println(detail)
        return SduiTestCli.USAGE
    }

    private fun number(text: String?, default: Int): Int? = if (text == null) default else text.toIntOrNull()?.takeIf { it >= 0 }

    private fun readJson(path: String, label: String, err: PrintStream): JsonValue? = try {
        JsonValue.parse(File(path).readBytes())
    } catch (e: IOException) {
        err.println("${label}が読めない（$path）: ${e.message}")
        null
    } catch (e: JsonValueParseException) {
        err.println("${label}が JSON として読めない（$path）: ${e.message}")
        null
    }

    private fun printText(outcomes: List<Pair<String, SduiScreenExploreResult?>>, out: PrintStream) {
        for ((file, result) in outcomes) {
            when {
                result == null -> out.println("NG  $file: 時間切れ")
                result.findings.isEmpty() -> out.println("OK  $file（${result.states} 状態${truncation(result)}）")
                else -> {
                    out.println("NG  $file（${result.states} 状態${truncation(result)}）")
                    for (f in result.findings) {
                        val steps = if (f.steps.isEmpty()) "" else "（手順: ${f.steps.joinToString(" → ") { s -> "${s.node ?: s.location} ${s.event}" }}）"
                        out.println("    ${f.kind.rawValue}${if (f.code.isEmpty()) "" else " ${f.code}"} @ ${f.location}: ${f.message}$steps")
                    }
                }
            }
            // 値を入れなかった入力は見つけたものに数えない（終わりの番号は変えない）が、その先はたどっていないので書く。
            for (s in result?.notExplored.orEmpty()) out.println("    値を入れていない入力 ${s.node ?: "-"} @ ${s.location}（${s.reason.rawValue}）")
        }
        val failed = outcomes.count { (_, r) -> r == null || r.findings.isNotEmpty() }
        out.println("${outcomes.size} 画面中 ${outcomes.size - failed} 画面で見つけたものが無く、$failed 画面で見つけた")
    }

    /** 打ち切ったら、当たった上限の名前を添えて書く（どれを上げればよいか）。 */
    private fun truncation(result: SduiScreenExploreResult): String = when {
        !result.truncated -> ""
        result.truncatedBy.isEmpty() -> "、上限で打ち切り"
        else -> "、上限（${result.truncatedBy.joinToString("・") { it.rawValue }}）で打ち切り"
    }

    private fun printJson(outcomes: List<Pair<String, SduiScreenExploreResult?>>, out: PrintStream) {
        val list = outcomes.map { (file, result) ->
            JsonValue.Object(
                linkedMapOf(
                    "file" to JsonValue.Str(file),
                    "timedOut" to JsonValue.Bool(result == null),
                    "states" to JsonValue.Number((result?.states ?: 0).toDouble()),
                    "truncated" to JsonValue.Bool(result?.truncated == true),
                    "truncatedBy" to JsonValue.Array(result?.truncatedBy.orEmpty().map { JsonValue.Str(it.rawValue) }),
                    "notExplored" to JsonValue.Array(result?.notExplored.orEmpty().map(::skippedJson)),
                    "returns" to JsonValue.Array(result?.returns.orEmpty()),
                    "findings" to JsonValue.Array(result?.findings.orEmpty().map(::findingJson)),
                ),
            )
        }
        out.println(JsonValue.Object(mapOf("screens" to JsonValue.Array(list))).canonicalJson)
    }

    private fun skippedJson(s: SduiScreenExploreSkippedInput): JsonValue = JsonValue.Object(
        linkedMapOf(
            "node" to (s.node?.let { JsonValue.Str(it) } ?: JsonValue.Null),
            "location" to JsonValue.Str(s.location),
            "reason" to JsonValue.Str(s.reason.rawValue),
        ),
    )

    private fun findingJson(f: SduiScreenExploreFinding): JsonValue = JsonValue.Object(
        linkedMapOf(
            "kind" to JsonValue.Str(f.kind.rawValue),
            "code" to JsonValue.Str(f.code),
            "location" to JsonValue.Str(f.location),
            "message" to JsonValue.Str(f.message),
            "steps" to JsonValue.Array(
                f.steps.map { s ->
                    JsonValue.Object(
                        linkedMapOf(
                            "node" to (s.node?.let { JsonValue.Str(it) } ?: JsonValue.Null),
                            "location" to JsonValue.Str(s.location),
                            "event" to JsonValue.Str(s.event),
                            "outcomes" to JsonValue.Array(s.outcomes.map { JsonValue.Str(it) }),
                            "value" to (s.value ?: JsonValue.Null),
                        ),
                    )
                },
            ),
            "test" to (f.test ?: JsonValue.Null),
        ),
    )
}
