package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.data.JsonUIDataSources
import io.github.flockstead.jsonui.core.document.JsonUIDataSource
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.Test
import kotlin.test.assertEquals

class DataSourceSupersededTest {
    /**
     * 1 つの順番の中で `reloadOn` の 2 つのパスを書き換えると、先の取得し直しは走り出す前に取り消される。取り消した取得は、
     * アプリの `fetch` まで届けない（Swift と同じ契約。アプリが受ける要求の数が両 OS でそろう。仕様 11 節）。
     */
    @Test
    fun aFetchSupersededBeforeItStartsNeverReachesTheApp() = runBlocking {
        withTimeout(10_000) {
            val store = JsonUIStore(state = JsonValue.parse("""{"category": "all", "page": 0}"""))
            val issues = mutableListOf<JsonUIIssue>()
            val table = JsonUIDataSource.parseTable(
                JsonValue.parse(
                    """{"s": {"request": {"category": "${'$'}{state.category}", "page": "${'$'}{state.page}"}, "reloadOn": ["state.category", "state.page"]}}""",
                ),
                "data",
                issues,
            )
            assertEquals(emptyList(), issues)
            var count = 0
            val fetcher = JsonUIDataFetcher { request ->
                count += 1
                JsonValue.Object(mapOf("echo" to request))
            }
            val data = JsonUIDataSources(store, table, fetcher, this)
            data.start()
            val status = JsonPath.of("data", "s", "status")
            withTimeout(5_000) { store.values(status).first { it.strictlyEquals(JsonValue.Str("success")) } }
            assertEquals(1, count)
            // 同じ順番の中で 2 つ書き換える（setState を 2 つ並べた列と同じ）。
            store.set(JsonValue.Str("りんご🍎"), JsonPath.of("state", "category"))
            store.set(JsonValue.Number(1.0), JsonPath.of("state", "page"))
            val expected = JsonValue.parse("""{"echo": {"category": "りんご🍎", "page": 1}}""")
            withTimeout(5_000) { store.values(JsonPath.of("data", "s", "value")).first { it.strictlyEquals(expected) } }
            delay(50)
            assertEquals(2, count, "the fetch replaced before it started was still handed to the app")
            data.stop()
        }
    }
}
