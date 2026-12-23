package io.github.flockstead.jsonui.example

import android.content.Context
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.action.JsonUIError
import kotlinx.coroutines.delay

/** サンプルの取得係。`demo-responses.json` の値を返す。 */
fun demoFetcher(context: Context): JsonUIDataFetcher =
    DemoTableFetcher(context)

/**
 * リクエストに `demo-responses.json` の値を返す（`endpoint` で引く。`params` は見ない）。
 * 本物のアプリでは、ここも自分の API クライアントを呼ぶ。読み込み中の表示が見えるよう、少し待ってから返す。
 */
class DemoTableFetcher(context: Context) : JsonUIDataFetcher {
    private val assets = context.applicationContext.assets

    /** 初めて取得するときに読む（読めなければ、その取得の失敗にする）。 */
    private val responses: Result<JsonValue> by lazy {
        runCatching { JsonValue.parse(assets.open(RESPONSES).use { it.readBytes() }) }
    }

    override suspend fun fetch(request: JsonValue): JsonValue {
        delay(600)
        val endpoint = request["endpoint"]?.stringValue ?: throw JsonUIError("request has no endpoint")
        val table = responses.getOrElse { throw JsonUIError("cannot read $RESPONSES: $it") }
        return table[endpoint] ?: throw JsonUIError("unknown endpoint: $endpoint", data = JsonValue.Str(endpoint))
    }

    companion object {
        const val RESPONSES: String = "demo-responses.json"
    }
}
