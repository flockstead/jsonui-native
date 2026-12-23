package io.github.flockstead.jsonui.testcli

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.JsonValueParseException
import java.io.File
import java.io.IOException
import java.io.PrintStream
import java.text.Normalizer

/**
 * 本番（かステージング）の API の応答が、データの契約（`schema/data-contract.schema.json`）の見本の応答と同じ形かを比べる
 * （`jsonui-test.jar contract`。#1246）。
 *
 * ```
 * java -jar jsonui-test.jar contract <データの契約> <応答のファイルかフォルダ…> [--json]
 * ```
 *
 * 応答のファイルは `{"request": {…}, "response": <応答>}` か、その配列（フォルダなら下の `*.json` を全部）。`request` で契約の見本を
 * 引き（`match` が全部同じ値の最初のもの）、[ContractShape.differences] で比べる。全部合えば 0、違いか当たる見本の無い応答があれば 1、
 * 引数・ファイルの誤りは 2 で終わる。応答を取ってくるのはアプリ（ライブラリと同じく、この道具もネットワークを使わない）。
 */
internal object ContractCommand {
    private const val USAGE_TEXT = "使い方: java -jar jsonui-test.jar contract <データの契約> <応答のファイルかフォルダ…> [--json]"

    /** 1 つの応答を比べた結果。[differences] が null なら当たる見本が無い。 */
    private class Outcome(val file: String, val index: Int, val request: JsonValue, val differences: List<ContractShape.Difference>?)

    fun run(args: List<String>, out: PrintStream, err: PrintStream): Int {
        var json = false
        val paths = mutableListOf<String>()
        for (arg in args) {
            when {
                arg == "--json" -> json = true
                arg.startsWith("--") -> return usage(err, "知らないオプション: $arg")
                else -> paths += arg
            }
        }
        if (paths.size < 2) return usage(err, null)
        val contract = readJson(File(paths[0]), "データの契約", err)?.let { DataContract.parse(it) }?.getOrElse {
            err.println("データの契約が読めない（${paths[0]}）: ${it.message}")
            return JsonUITestCli.USAGE
        } ?: return JsonUITestCli.USAGE

        val outcomes = mutableListOf<Outcome>()
        for (path in paths.drop(1)) {
            val root = File(path)
            val files = when {
                root.isDirectory -> root.walkTopDown().filter { it.isFile && it.extension.equals("json", ignoreCase = true) }.sortedBy { it.relativeTo(root).invariantSeparatorsPath }.toList()
                root.isFile -> listOf(root)
                else -> {
                    err.println("ファイルもフォルダも無い: $root")
                    return JsonUITestCli.USAGE
                }
            }
            if (files.isEmpty()) {
                // 保存先を誤ったフォルダを、ほかの応答が通ったからと黙って緑にしない。
                err.println("応答（*.json）が無い: $root")
                return JsonUITestCli.USAGE
            }
            for (file in files) {
                val label = if (root.isDirectory) "${root.path}/${file.relativeTo(root).invariantSeparatorsPath}" else file.path
                val value = readJson(file, label, err) ?: return JsonUITestCli.USAGE
                val entries = value.arrayValue ?: listOf(value)
                for ((index, entry) in entries.withIndex()) {
                    val fields = entry.objectValue
                    val request = fields?.get("request")
                    val response = fields?.get("response")
                    if (request?.objectValue == null || response == null) {
                        err.println("$label#$index: {\"request\": {…}, \"response\": …} の形でない")
                        return JsonUITestCli.USAGE
                    }
                    val sample = contract.sampleFor(request)
                    outcomes += Outcome(label, index, request, sample?.let { ContractShape.differences(it, response) })
                }
            }
        }
        if (json) printJson(outcomes, out) else printText(outcomes, out)
        return if (outcomes.all { it.differences?.isEmpty() == true }) JsonUITestCli.PASSED else JsonUITestCli.FAILED
    }

    private fun usage(err: PrintStream, detail: String?): Int {
        err.println(USAGE_TEXT)
        if (detail != null) err.println(detail)
        return JsonUITestCli.USAGE
    }

    private fun readJson(file: File, label: String, err: PrintStream): JsonValue? = try {
        JsonValue.parse(file.readBytes())
    } catch (e: IOException) {
        err.println("${label}が読めない（${file.path}）: ${e.message}")
        null
    } catch (e: JsonValueParseException) {
        err.println("${label}が JSON として読めない（${file.path}）: ${e.message}")
        null
    }

    private fun printText(outcomes: List<Outcome>, out: PrintStream) {
        for (o in outcomes) {
            val name = "${o.file}#${o.index} ${o.request.canonicalJson}"
            val differences = o.differences
            when {
                differences == null -> out.println("NG  $name: 契約に当たる見本が無い（match を足すか、request を確かめる）")
                differences.isEmpty() -> out.println("OK  $name")
                else -> {
                    out.println("NG  $name")
                    for (d in differences) out.println("    ${d.path}: ${d.message}")
                }
            }
        }
        val failed = outcomes.count { it.differences?.isEmpty() != true }
        out.println("${outcomes.size} 件中 ${outcomes.size - failed} 件が見本と同じ形で、$failed 件が違った")
    }

    private fun printJson(outcomes: List<Outcome>, out: PrintStream) {
        val list = outcomes.map { o ->
            JsonValue.Object(
                linkedMapOf(
                    "file" to JsonValue.Str(o.file),
                    "index" to JsonValue.Number(o.index.toDouble()),
                    "request" to o.request,
                    "matched" to JsonValue.Bool(o.differences != null),
                    "differences" to JsonValue.Array(
                        o.differences.orEmpty().map { d -> JsonValue.Object(linkedMapOf("path" to JsonValue.Str(d.path), "message" to JsonValue.Str(d.message))) },
                    ),
                ),
            )
        }
        out.println(JsonValue.Object(mapOf("results" to JsonValue.Array(list))).canonicalJson)
    }
}

/**
 * 見本の応答と本番の応答の形の比べ（[ContractCommand] の判定。データの契約の読み方は `check-screens --data` と同じ）。
 *
 * - 見本が `null` の所は「返さないことがある・形を決めない」なので、何でもよい。
 * - 見本のオブジェクトのキーは、本番にもあること（正規等価な名前は同じキー）。本番にだけあるキーはよい（画面は見本に無いパスを読めない）。
 * - 型（文字・数・真偽・オブジェクト・配列）が同じこと。本番が `null` なのは、見本が `null` の所だけよい。
 * - 配列は、本番の項目がどれも、見本の項目のどれか 1 つを満たすこと（見本の項目は「ありうる形」）。見本が空の配列なら項目は見ない。
 *   どれも満たさなければ、違いがいちばん少ない見本の項目との違いを出す。
 */
internal object ContractShape {
    /** 1 つの違い。[path] は `$` から始まる場所（`$.items[0].price`）。 */
    data class Difference(val path: String, val message: String)

    /** 入れ子の深さの上限（根が 0 段目。この段の値は比べない。深すぎる JSON で再帰が止まらないように）。 */
    private const val MAX_DEPTH = 64

    fun differences(sample: JsonValue, actual: JsonValue): List<Difference> = compare(sample, actual, "$", 0)

    private fun compare(sample: JsonValue, actual: JsonValue, path: String, depth: Int): List<Difference> {
        if (sample == JsonValue.Null) return emptyList()
        if (depth >= MAX_DEPTH) return listOf(Difference(path, "入れ子が深すぎて比べない（根から $MAX_DEPTH 段目より深い所は見ない）"))
        if (actual == JsonValue.Null) {
            return listOf(Difference(path, "null（見本は${kind(sample)}。返さないことがあるなら、見本のこの値を null にする）"))
        }
        if (kind(sample) != kind(actual)) return listOf(Difference(path, "${kind(sample)}のはずが${kind(actual)}（${preview(actual)}）"))
        val sampleFields = sample.objectValue
        if (sampleFields != null) {
            val actualFields = actual.objectValue.orEmpty().entries.associate { (key, value) -> nfc(key) to value }
            return sampleFields.flatMap { (key, value) ->
                val child = "$path.$key"
                val found = actualFields[nfc(key)]
                when {
                    value == JsonValue.Null -> emptyList()
                    found == null -> listOf(Difference(child, "キーが無い（見本は${kind(value)}。返さないことがあるなら、見本のこの値を null にする）"))
                    else -> compare(value, found, child, depth + 1)
                }
            }
        }
        val sampleItems = sample.arrayValue ?: return emptyList()
        if (sampleItems.isEmpty()) return emptyList()
        return actual.arrayValue.orEmpty().withIndex().flatMap { (i, item) ->
            val tries = sampleItems.map { compare(it, item, "$path[$i]", depth + 1) }
            if (tries.any { it.isEmpty() }) emptyList() else tries.minBy { it.size }
        }
    }

    private fun kind(value: JsonValue): String = when (value) {
        JsonValue.Null -> "null"
        is JsonValue.Bool -> "真偽"
        is JsonValue.Number -> "数"
        is JsonValue.Str -> "文字"
        is JsonValue.Array -> "配列"
        is JsonValue.Object -> "オブジェクト"
    }

    /** 値の頭の 40 文字（コードポイントで数える。絵文字の片割れを出さない）。 */
    private fun preview(value: JsonValue): String {
        val text = value.canonicalJson
        if (text.codePointCount(0, text.length) <= 40) return text
        return text.substring(0, text.offsetByCodePoints(0, 40)) + "…"
    }

    private fun nfc(text: String): String = Normalizer.normalize(text, Normalizer.Form.NFC)
}
