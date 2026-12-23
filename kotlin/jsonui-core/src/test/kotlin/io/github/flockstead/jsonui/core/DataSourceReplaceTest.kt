package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.action.JsonUIError
import io.github.flockstead.jsonui.core.data.JsonUIDataScope
import io.github.flockstead.jsonui.core.data.JsonUIDataSources
import io.github.flockstead.jsonui.core.document.JsonUIDataSource
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import kotlin.coroutines.Continuation
import kotlin.coroutines.resume
import kotlin.coroutines.suspendCoroutine
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class DataSourceReplaceTest {
    /**
     * 項目が替わってノードの `data` を作り直したとき（11.1 節。`key` の無い `list` の先頭に項目を足したなど）、止めた前の
     * データソースの取得が取り消しを見ずに値を返しても（コールバックの API を `suspendCoroutine` で包んだ Fetcher など）、
     * 同じ置き場所（`nodeData.<owner>.<名前>`）にある新しいデータソースの結果を上書きしない（Swift は取得の後に取り消しを見て捨てる）。
     */
    @Test
    fun aStoppedNodeSourceDoesNotOverwriteItsReplacement() = runBlocking {
        withTimeout(10_000) {
            val store = JsonUIStore()
            val owner = JsonUIDataScope.owner("body.template", listOf("i:0"))
            val table = JsonUIDataSource.parseTable(
                JsonValue.parse("""{"detail": {"request": {"id": "${'$'}{item.id}"}}}"""),
                "body.template.data",
                mutableListOf(),
            )
            var calls = 0
            var parked: Continuation<JsonValue>? = null
            // 2 回目の取得（前の項目の読み直し）だけ、取り消しを見ずに待つ。
            val fetcher = JsonUIDataFetcher { request ->
                calls += 1
                if (calls == 2) suspendCoroutine { parked = it } else JsonValue.Object(mapOf("echo" to request))
            }

            fun node(id: String) = JsonUIDataSources(
                store,
                table,
                fetcher,
                this,
                owner = owner,
                locals = mapOf("item" to JsonValue.Object(mapOf("id" to JsonValue.Str(id)))),
                location = "body.template.data",
            )
            val path = JsonPath.of(JsonUIStore.NODE_DATA_SCOPE, owner, "detail")
            val old = node("りんご🍎")
            old.start()
            withTimeout(5_000) { store.values(path.appending("status")).first { it.strictlyEquals(JsonValue.Str("success")) } }
            val pending = async { old.reload("detail") }
            withTimeout(5_000) { while (calls < 2) delay(1) }
            // 同じ owner の項目が替わった: 前のデータソースを止めて作り直し、すぐ読む（JsonUIScreenModel.prepareNodeData と同じ）。
            old.stop()
            assertEquals(JsonUIActionResult.Failed(JsonUIError("stopped")), withTimeout(5_000) { pending.await() })
            val replaced = node("みかん🍊")
            replaced.start()
            val expected = JsonValue.parse("""{"status": "success", "value": {"echo": {"id": "みかん🍊"}}, "error": null}""")
            withTimeout(5_000) { store.values(path).first { it.strictlyEquals(expected) } }
            // 前の項目の取得が、取り消しを見ずに返る。
            assertNotNull(parked).resume(JsonValue.parse("""{"name": "古い🍎"}"""))
            repeat(20) { yield() }
            assertTrue(store.value(path).strictlyEquals(expected), "nodeData was overwritten: ${store.value(path)}")
            replaced.stop()
        }
    }
}
