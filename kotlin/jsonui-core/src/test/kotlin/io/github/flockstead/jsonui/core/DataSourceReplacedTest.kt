package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.action.JsonUIError
import io.github.flockstead.jsonui.core.data.JsonUIDataSources
import io.github.flockstead.jsonui.core.data.JsonUIRefreshClock
import io.github.flockstead.jsonui.core.document.JsonUIDataSource
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.Test
import kotlin.test.assertEquals

/** 手で進める時計（`fire` するまで `sleep` が返らない）。 */
private class StepRefreshClock : JsonUIRefreshClock {
    var sleeps = 0
    private var pending: CompletableDeferred<Unit>? = null

    override fun now(): Double = 0.0

    override suspend fun sleep(seconds: Double) {
        sleeps += 1
        val wait = CompletableDeferred<Unit>()
        pending = wait
        wait.await()
    }

    fun fire() {
        pending?.complete(Unit)
        pending = null
    }
}

/**
 * 1 ページ目の値が別の `request` の結果に替わったとき（`onReplaced`。一覧を先頭に戻す合図。仕様 14.1 節。#768）。
 * Swift の `DataSourceReplacedTests` と同じことを確かめる。
 */
class DataSourceReplacedTest {
    private fun runTest(body: suspend CoroutineScope.() -> Unit) = runBlocking { withTimeout(10_000) { body() } }

    private suspend fun waitFor(store: JsonUIStore, expected: JsonValue) {
        withTimeout(5_000) { store.values(JsonPath.of("data", "s", "value")).first { it.strictlyEquals(expected) } }
    }

    private fun table(json: String): Map<String, JsonUIDataSource> {
        val issues = mutableListOf<JsonUIIssue>()
        val table = JsonUIDataSource.parseTable(JsonValue.parse(json), "data", issues)
        assertEquals(emptyList(), issues)
        return table
    }

    private fun echo(request: JsonValue) = JsonValue.Object(mapOf("echo" to request))

    /** 並べ替えを変えて取り直すと呼ぶ。最初の値・同じ `request` の取り直し（`reload`）では呼ばない。 */
    @Test
    fun aDifferentRequestReplacesTheList() = runTest {
        val store = JsonUIStore(state = JsonValue.parse("""{"sort": "新着"}"""))
        val sources = table("""{"s": {"request": {"sort": "${'$'}{state.sort}"}, "reloadOn": ["state.sort"]}}""")
        val data = JsonUIDataSources(store, sources, JsonUIDataFetcher { echo(it) }, this)
        val replaced = mutableListOf<String>()
        data.onReplaced = { replaced += it }
        data.start()
        waitFor(store, echo(JsonValue.parse("""{"sort": "新着"}""")))
        assertEquals(emptyList(), replaced, "the first value is not a replacement")

        data.reload("s")
        waitFor(store, echo(JsonValue.parse("""{"sort": "新着"}""")))
        assertEquals(emptyList(), replaced, "reloading the same request keeps the position")

        store.set(JsonValue.Str("安い順🍎"), JsonPath.of("state", "sort"))
        waitFor(store, echo(JsonValue.parse("""{"sort": "安い順🍎"}""")))
        assertEquals(listOf("s"), replaced)
        data.stop()
    }

    /** 値を Store に書いた後に呼ぶ（レンダラは新しい項目で先頭に戻す）。 */
    @Test
    fun calledAfterTheValueIsWritten() = runTest {
        val store = JsonUIStore(state = JsonValue.parse("""{"q": "a"}"""))
        val sources = table("""{"s": {"request": "${'$'}{state.q}", "reloadOn": ["state.q"]}}""")
        val data = JsonUIDataSources(store, sources, JsonUIDataFetcher { echo(it) }, this)
        var seen: JsonValue? = null
        data.onReplaced = { seen = store.value(JsonPath.of("data", "s", "value")) }
        data.start()
        waitFor(store, echo(JsonValue.Str("a")))
        store.set(JsonValue.Str("が"), JsonPath.of("state", "q"))
        waitFor(store, echo(JsonValue.Str("が")))
        assertEquals(echo(JsonValue.Str("が")), seen)
        data.stop()
    }

    /** 購読型の取得は、別の `request` の最初の値で 1 回だけ呼ぶ（続けて流れる値では呼ばない）。 */
    @Test
    fun aStreamIsReplacedOnItsFirstValue() = runTest {
        val store = JsonUIStore(state = JsonValue.parse("""{"q": "a"}"""))
        val sources = table("""{"s": {"request": "${'$'}{state.q}", "reloadOn": ["state.q"]}}""")
        val fetcher = object : JsonUIDataFetcher {
            override suspend fun fetch(request: JsonValue): JsonValue = echo(request)

            override fun values(request: JsonValue) = flow {
                emit(echo(request))
                emit(echo(JsonValue.Array(listOf(request))))
            }
        }
        val data = JsonUIDataSources(store, sources, fetcher, this)
        val replaced = mutableListOf<String>()
        data.onReplaced = { replaced += it }
        data.start()
        waitFor(store, echo(JsonValue.Array(listOf(JsonValue.Str("a")))))
        store.set(JsonValue.Str("b"), JsonPath.of("state", "q"))
        waitFor(store, echo(JsonValue.Array(listOf(JsonValue.Str("b")))))
        assertEquals(listOf("s"), replaced)
        data.stop()
    }

    /** 別の `request` が失敗して、元の `request` に戻したら呼ばない（出ている値は元の `request` のまま）。 */
    @Test
    fun aFailedRequestDoesNotReplace() = runTest {
        val store = JsonUIStore(state = JsonValue.parse("""{"q": "a"}"""))
        val sources = table("""{"s": {"request": "${'$'}{state.q}", "reloadOn": ["state.q"]}}""")
        var failures = 0
        val fetcher = JsonUIDataFetcher { request ->
            if (request == JsonValue.Str("b")) {
                failures += 1
                throw JsonUIError("offline")
            }
            echo(request)
        }
        val data = JsonUIDataSources(store, sources, fetcher, this)
        val replaced = mutableListOf<String>()
        data.onReplaced = { replaced += it }
        data.start()
        waitFor(store, echo(JsonValue.Str("a")))
        store.set(JsonValue.Str("b"), JsonPath.of("state", "q"))
        withTimeout(5_000) { store.values(JsonPath.of("data", "s", "status")).first { it == JsonValue.Str("error") } }
        assertEquals(1, failures)
        store.set(JsonValue.Str("a"), JsonPath.of("state", "q"))
        withTimeout(5_000) { store.values(JsonPath.of("data", "s", "status")).first { it == JsonValue.Str("success") } }
        assertEquals(emptyList(), replaced)
        data.stop()
    }

    /** `refreshInterval` の取得し直しは、`request` が変わっていても呼ばない（`env.now` などを読む `request` が毎回先頭に戻らない）。 */
    @Test
    fun aRefreshDoesNotReplaceEvenIfTheRequestMoved() = runTest {
        val store = JsonUIStore(state = JsonValue.parse("""{"t": 1}"""))
        val sources = table("""{"s": {"request": "${'$'}{state.t}", "refreshInterval": 30}}""")
        val data = JsonUIDataSources(store, sources, JsonUIDataFetcher { echo(it) }, this)
        val clock = StepRefreshClock()
        data.refreshClock = clock
        val replaced = mutableListOf<String>()
        data.onReplaced = { replaced += it }
        data.start()
        waitFor(store, echo(JsonValue.Number(1.0)))
        withTimeout(5_000) { while (clock.sleeps < 1) delay(1) }
        store.set(JsonValue.Number(2.0), JsonPath.of("state", "t"))
        clock.fire()
        waitFor(store, echo(JsonValue.Number(2.0)))
        assertEquals(emptyList(), replaced)
        data.stop()
    }

    /** 消えている間に `reloadOn` が変わり、出直して別の `request` を読んだら呼ぶ。 */
    @Test
    fun aChangeWhileStoppedReplacesOnTheNextStart() = runTest {
        val store = JsonUIStore(state = JsonValue.parse("""{"q": "a"}"""))
        val sources = table("""{"s": {"request": "${'$'}{state.q}", "reloadOn": ["state.q"]}}""")
        val data = JsonUIDataSources(store, sources, JsonUIDataFetcher { echo(it) }, this)
        val replaced = mutableListOf<String>()
        data.onReplaced = { replaced += it }
        data.start()
        waitFor(store, echo(JsonValue.Str("a")))
        data.stop()
        store.set(JsonValue.Str("みかん🍊"), JsonPath.of("state", "q"))
        data.start()
        waitFor(store, echo(JsonValue.Str("みかん🍊")))
        assertEquals(listOf("s"), replaced)
        data.stop()
    }
}
