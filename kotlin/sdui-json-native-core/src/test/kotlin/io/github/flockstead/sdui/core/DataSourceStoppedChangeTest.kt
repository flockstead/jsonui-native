package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.data.SduiDataSources
import io.github.flockstead.sdui.core.document.SduiDataSource
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.test.Test
import kotlin.test.assertEquals

/** 消えている間（`stop` から次の `start` まで）に `reloadOn` のパスが変わったときの扱い（仕様 11 節）。 */
class DataSourceStoppedChangeTest {
    /** 時間切れ付きで回す。取得・購読はこのブロックの中で動くので、時間切れで止まり、待ち続けずに赤くなる。 */
    private fun runTest(body: suspend CoroutineScope.() -> Unit) = runBlocking { withTimeout(10_000) { body() } }

    private suspend fun waitFor(store: SduiStore, path: JsonPath, expected: JsonValue) {
        withTimeout(5_000) { store.values(path).first { it.strictlyEquals(expected) } }
    }

    /**
     * 消えている間に `reloadOn` のパスが変わっていたら、出直したときに取得し直す
     * （`request` と食い違う前の値を、次の変化か `reload` まで出し続けない）。
     */
    @Test
    fun changeWhileStoppedIsFetchedOnTheNextStart() = runTest {
        val store = SduiStore(state = JsonValue.parse("""{"q": "りんご"}"""))
        val issues = mutableListOf<SduiIssue>()
        val table = SduiDataSource.parseTable(
            JsonValue.parse("""{"s": {"request": "${'$'}{state.q}", "reloadOn": ["state.q"]}}"""),
            "data",
            issues,
        )
        assertEquals(emptyList(), issues)
        var count = 0
        val fetcher = SduiDataFetcher { request ->
            count += 1
            JsonValue.Object(mapOf("echo" to request))
        }
        val data = SduiDataSources(store, table, fetcher, this)
        val value = JsonPath.of("data", "s", "value")
        data.start()
        waitFor(store, value, JsonValue.parse("""{"echo": "りんご"}"""))

        // 上に画面を積んだ・タブを替えた。隠れている間に、続いていたアクション列（navigate の onResult など）が書き換える。
        data.stop()
        store.set(JsonValue.Str("みかん🍊"), JsonPath.of("state", "q"))
        data.start()

        val expected = JsonValue.parse("""{"echo": "みかん🍊"}""")
        withTimeoutOrNull(2_000) { store.values(value).first { it.strictlyEquals(expected) } }
        assertEquals(expected, store.value(value), "request is now ${store.value(JsonPath.of("state", "q"))}")
        assertEquals(2, count)
        data.stop()
    }
}
