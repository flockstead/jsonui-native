package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.data.SduiDataSources
import io.github.flockstead.sdui.core.document.SduiDataSource
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import java.util.Collections
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** 続きのページの応答を決める Fetcher。受け取ったリクエストを順に覚える。 */
private class PagingFetcher(private val respond: suspend (JsonValue) -> JsonValue) : SduiDataFetcher {
    val requests: MutableList<JsonValue> = Collections.synchronizedList(mutableListOf())

    override suspend fun fetch(request: JsonValue): JsonValue {
        requests += request
        return respond(request)
    }
}

/**
 * [SduiDataSources] のページ送り（仕様 11.2 節）の配管。状態の移り変わりそのものは `schema/samples/data/paging.json`。
 * Swift 側（`DataSourcePagingTests`）と同じ流れを確かめる。
 */
class DataSourcePagingTest {
    private val source =
        """{"s": {"request": {"after": "${'$'}{page.cursor}", "index": "${'$'}{page.index}"},
           "paging": {"items": "items", "cursor": "next", "hasMore": "more"}}}"""
    private val first = JsonValue.parse("""{"items": ["りんご🍎"], "next": "c2", "more": true}""")

    private fun CoroutineScope.sources(fetcher: SduiDataFetcher, store: SduiStore, report: SduiIssueReporter? = null): SduiDataSources {
        val issues = mutableListOf<SduiIssue>()
        val table = SduiDataSource.parseTable(JsonValue.parse(source), "data", issues)
        assertEquals(emptyList(), issues)
        return SduiDataSources(store, table, fetcher, this, report = report)
    }

    /** 時間切れ付きで回す。 */
    private fun runTest(body: suspend CoroutineScope.() -> Unit) = runBlocking { withTimeout(10_000) { body() } }

    private suspend fun waitUntil(condition: () -> Boolean) {
        withTimeout(5_000) { while (!condition()) delay(1) }
    }

    private fun status(store: SduiStore) = store.value(JsonPath.of("data", "s", "status"))

    private suspend fun firstPage(store: SduiStore) = waitUntil { status(store) == JsonValue.Str("success") }

    /** `request` の中の `page` は、1 ページ目で `{0, null}`、続きで `{読んだページの数, カーソル}`。続きを待ってから値が足される。 */
    @Test
    fun loadMorePassesThePageAndWaitsForTheResult() = runTest {
        val store = SduiStore()
        val fetcher = PagingFetcher { request ->
            if (request["after"] == JsonValue.Null) first else JsonValue.parse("""{"items": ["が"], "next": null, "more": false}""")
        }
        val data = sources(fetcher, store)
        data.start()
        firstPage(store)
        val merged = JsonValue.parse("""{"items": ["りんご🍎", "が"], "next": null, "more": false}""")
        assertEquals(SduiActionResult.Handled(merged), withTimeout(5_000) { data.loadMore("s") })
        assertEquals(merged, store.value(JsonPath.of("data", "s", "value")))
        assertEquals(
            listOf(JsonValue.parse("""{"after": null, "index": 0}"""), JsonValue.parse("""{"after": "c2", "index": 1}""")),
            fetcher.requests.toList(),
        )
        // 続きが無いので読まずに続ける。知らない名前は NotHandled。
        assertEquals(SduiActionResult.Handled(merged), withTimeout(5_000) { data.loadMore("s") })
        assertEquals(2, fetcher.requests.size)
        assertEquals(SduiActionResult.NotHandled, withTimeout(5_000) { data.loadMore("missing") })
        assertEquals(0, data.waitingCount)
        data.stop()
    }

    /** 続きの取得中にもう一度来たら、新しく読まずに同じ結果を待つ。 */
    @Test
    fun loadMoreWhileLoadingMoreWaitsForTheSameFetch() = runTest {
        val store = SduiStore()
        val fetcher = PagingFetcher { request ->
            if (request["after"] == JsonValue.Null) {
                first
            } else {
                delay(50)
                JsonValue.parse("""{"items": ["❤️"], "next": null, "more": false}""")
            }
        }
        val data = sources(fetcher, store)
        data.start()
        firstPage(store)
        val a = async { data.loadMore("s") }
        waitUntil { data.waitingCount == 1 }
        val b = async { data.loadMore("s") }
        waitUntil { data.waitingCount == 2 }
        val merged = JsonValue.parse("""{"items": ["りんご🍎", "❤️"], "next": null, "more": false}""")
        assertEquals(SduiActionResult.Handled(merged), withTimeout(5_000) { a.await() })
        assertEquals(SduiActionResult.Handled(merged), withTimeout(5_000) { b.await() })
        assertEquals(2, fetcher.requests.size)
        data.stop()
    }

    /** 項目が配列でないページは `paging.items` に報告して失敗で返す。アプリが同じ文言の失敗を投げても報告しない。 */
    @Test
    fun invalidPageIsReportedButAnAppErrorWithTheSameMessageIsNot() = runTest {
        for ((pageIsInvalid, expected) in listOf(true to listOf("dataSourceFailed@data.s.paging.items"), false to emptyList())) {
            val store = SduiStore()
            val issues = mutableListOf<SduiIssue>()
            val fetcher = PagingFetcher { request ->
                when {
                    request["after"] == JsonValue.Null -> first
                    pageIsInvalid -> JsonValue.parse("""{"items": "oops"}""")
                    else -> throw SduiError("invalid page")
                }
            }
            val data = sources(fetcher, store) { issues += it }
            data.start()
            firstPage(store)
            assertEquals(SduiActionResult.Failed(SduiError("invalid page")), withTimeout(5_000) { data.loadMore("s") })
            assertEquals(expected, issues.map { "${it.code.rawValue}@${it.location}" }, "page is invalid: $pageIsInvalid")
            assertEquals(first, store.value(JsonPath.of("data", "s", "value")))
            data.stop()
        }
    }

    /** 続きを待っている間に読み直す・画面が消えると、待ちは失敗で返り、待ちは残らない。 */
    @Test
    fun reloadAndStopReleaseAWaitingLoadMore() = runTest {
        for (stops in listOf(false, true)) {
            val store = SduiStore()
            val fetcher = PagingFetcher { request -> if (request["after"] == JsonValue.Null) first else awaitCancellation() }
            val data = sources(fetcher, store)
            data.start()
            firstPage(store)
            val pending = async { data.loadMore("s") }
            waitUntil { data.waitingCount == 1 }
            if (stops) data.stop() else withTimeout(5_000) { data.reload("s") }
            val result = withTimeout(5_000) { pending.await() }
            assertTrue(result is SduiActionResult.Failed, "expected a failure, got $result (stops: $stops)")
            assertEquals(0, data.waitingCount)
            assertEquals(JsonValue.Bool(false), store.value(JsonPath.of("data", "s", "loadingMore")))
            data.stop()
        }
    }

    /** 待つ側を取り消すと、待ちだけを外し、続きの取得は続ける。 */
    @Test
    fun cancellingAWaitingLoadMoreKeepsTheFetch() = runTest {
        val store = SduiStore()
        val fetcher = PagingFetcher { request -> if (request["after"] == JsonValue.Null) first else awaitCancellation() }
        val data = sources(fetcher, store)
        data.start()
        firstPage(store)
        val pending = async { data.loadMore("s") }
        waitUntil { data.waitingCount == 1 }
        pending.cancel()
        withTimeout(5_000) { pending.join() }
        waitUntil { data.waitingCount == 0 }
        assertEquals(JsonValue.Bool(true), store.value(JsonPath.of("data", "s", "loadingMore")))
        data.stop()
    }
}
