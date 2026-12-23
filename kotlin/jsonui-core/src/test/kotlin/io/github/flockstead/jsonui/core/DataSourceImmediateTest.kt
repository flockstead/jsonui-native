package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.action.JsonUIError
import io.github.flockstead.jsonui.core.data.JsonUIDataSources
import io.github.flockstead.jsonui.core.document.JsonUIDataSource
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.Test
import kotlin.test.assertEquals

class DataSourceImmediateTest {
    /**
     * 画面のスコープがその場で走るディスパッチャ（`lifecycleScope`・`viewModelScope` の `Dispatchers.Main.immediate` と同じ）でも、
     * 続きのページの取得がすぐに失敗したら（`params` の合わない `JsonUIAppRequests`・Fetcher が無いなど）、`loadMore` は失敗で返り、
     * 列を止める（仕様 11.2 節。Swift は待ちを登録してから取得を走らせるので失敗で返る）。
     */
    @Test
    fun loadMoreReturnsAPageFailureThatHappensAtOnce() = runBlocking {
        withTimeout(10_000) {
            val store = JsonUIStore()
            val table = JsonUIDataSource.parseTable(
                JsonValue.parse(
                    """{"s": {"request": {"after": "${'$'}{page.cursor}"}, "paging": {"items": "items", "cursor": "next", "hasMore": "more"}}}""",
                ),
                "data",
                mutableListOf(),
            )
            val fetcher = JsonUIDataFetcher { request ->
                if (request["after"] == JsonValue.Null) {
                    JsonValue.parse("""{"items": ["りんご🍎"], "next": "c2", "more": true}""")
                } else {
                    throw JsonUIError("圏外です📡")
                }
            }
            val screen = CoroutineScope(coroutineContext + Job() + Dispatchers.Unconfined)
            val data = JsonUIDataSources(store, table, fetcher, screen)
            data.start()
            assertEquals(JsonValue.Str("success"), store.value(JsonPath.of("data", "s", "status")))
            val result = withTimeout(5_000) { data.loadMore("s") }
            assertEquals(JsonValue.parse("""{"message": "圏外です📡", "data": null}"""), store.value(JsonPath.of("data", "s", "moreError")))
            assertEquals(JsonUIActionResult.Failed(JsonUIError("圏外です📡")), result)
            data.stop()
            screen.cancel()
        }
    }
}
