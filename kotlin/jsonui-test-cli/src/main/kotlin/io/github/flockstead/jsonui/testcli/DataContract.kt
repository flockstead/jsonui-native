package io.github.flockstead.jsonui.testcli

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import java.text.Normalizer

/**
 * データの契約（`schema/data-contract.schema.json`。#1070）の見本の応答を、テストの `given.data` の既定にする。
 *
 * 画面の `data` のデータソースのうち、`request` が契約の `match` に当たり、テストの `given.data` に書いていないものを
 * `{"status": "success", "value": <見本>}` で始める（読み込みが済んだ画面から確かめる）。`given.data` に書いたものはそのまま。
 * 当てる契約の無いデータソースは、今までどおり読み込む前（`status: idle`）から始まる。
 */
internal class DataContract private constructor(
    private val responses: List<Pair<Map<String, JsonValue>, JsonValue>>,
    /** 行ごとの失敗の見本（`errors`。書いていない行は `null`）。[responses] と同じ順。 */
    private val errors: List<JsonValue?>,
) {
    /**
     * [screen]（読んだ画面。ノード単体の画面ではノードの data は対象外なので空）の [test] に、見本の応答の既定を足したもの。
     * 足すものが無ければ [test] のまま。
     */
    fun withDefaults(screen: JsonUIDocument, test: JsonValue): JsonValue {
        val sources = screen.data
        if (sources.isEmpty()) return test
        val fields = test.objectValue ?: return test
        val given = fields["given"]
        if (given != null && given.objectValue == null) return test
        val written = given?.get("data")
        if (written != null && written.objectValue == null) return test
        val data = LinkedHashMap(written?.objectValue.orEmpty())
        // 画面とテストは別のファイルなので、正規等価な名前（NFC と NFD）は同じ名前とみなす（同じオブジェクトに 2 つ入れない）。
        val names = data.keys.mapTo(HashSet()) { Normalizer.normalize(it, Normalizer.Form.NFC) }
        for ((name, source) in sources) {
            if (Normalizer.normalize(name, Normalizer.Form.NFC) in names) continue
            val sample = sampleFor(source.request) ?: continue
            data[name] = JsonValue.Object(mapOf("status" to JsonValue.Str("success"), "value" to sample))
        }
        if (data.size == (written?.objectValue?.size ?: 0)) return test
        val newGiven = LinkedHashMap(given?.objectValue.orEmpty())
        newGiven["data"] = JsonValue.Object(data)
        return JsonValue.Object(LinkedHashMap(fields).apply { put("given", JsonValue.Object(newGiven)) })
    }

    /**
     * [screen] のデータソースの名前 → 当たる見本の応答の全部（契約に書いた順。同じ値は 1 つ）。状態の網羅検査で、届きうる値として
     * たどる（同じ `match` に状態の違う見本を並べれば、どれもたどる）。当たらない名前は入れない。
     */
    fun responsesFor(screen: JsonUIDocument): Map<String, List<JsonValue>> =
        screen.data.mapNotNull { (name, source) -> samplesFor(source.request).takeIf { it.isNotEmpty() }?.let { name to it } }.toMap()

    /**
     * 見本の全部を `{"match": {…}, "sample": 値, "errors"?: […]}` の列で（状態の網羅検査で、`request` アクションの成功の値と、
     * `request` アクション・データソースの失敗の候補にする）。
     */
    fun requestSamples(): List<JsonValue> =
        responses.mapIndexed { i, (match, sample) ->
            val row = linkedMapOf("match" to JsonValue.Object(match), "sample" to sample)
            errors[i]?.let { row["errors"] = it }
            JsonValue.Object(row)
        }

    /** [request] に当たる見本の応答の全部（書いた順。同じ値は 1 つ）。 */
    private fun samplesFor(request: JsonValue?): List<JsonValue> {
        val fields = request?.objectValue ?: return emptyList()
        return responses.filter { (match, _) -> matches(match, fields) }.map { it.second }.distinctBy { it.canonicalJson }
    }

    private fun matches(match: Map<String, JsonValue>, fields: Map<String, JsonValue>): Boolean =
        match.all { (key, value) -> fields[key]?.strictlyEquals(value) == true }

    /** [request]（データソースの `request`）に当たる見本の応答。当たる見本が無ければ null（先に書いたものが勝つ）。 */
    fun sampleFor(request: JsonValue?): JsonValue? {
        val fields = request?.objectValue ?: return null
        return responses.firstOrNull { (match, _) -> matches(match, fields) }?.second
    }

    companion object {
        /** 契約の JSON を読む。形が違えば、その場所を書いた文言（[Result.failure] の message）。 */
        fun parse(value: JsonValue): Result<DataContract> {
            val raw = value["responses"]?.arrayValue ?: return Result.failure(IllegalArgumentException("responses（配列）が無い"))
            val errors = mutableListOf<JsonValue?>()
            val responses = raw.mapIndexed { i, item ->
                val match = item["match"]?.objectValue
                val sample = item.objectValue?.get("sample")
                if (match.isNullOrEmpty() || sample == null) {
                    return Result.failure(IllegalArgumentException("responses/$i: match（1 つ以上のキー）と sample が要る"))
                }
                val written = item.objectValue?.get("errors")
                if (written != null) {
                    val list = written.arrayValue
                    val bad = list?.indexOfFirst { it["message"] !is JsonValue.Str }
                    if (list == null || (bad != null && bad >= 0)) {
                        val at = if (list == null) "errors" else "errors/$bad"
                        return Result.failure(IllegalArgumentException("responses/$i/$at: errors は {message（文字）, data?} の配列"))
                    }
                }
                errors += written
                match to sample
            }
            return Result.success(DataContract(responses, errors))
        }
    }
}
