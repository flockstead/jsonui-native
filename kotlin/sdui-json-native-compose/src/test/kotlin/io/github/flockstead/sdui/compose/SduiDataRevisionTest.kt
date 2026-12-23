package io.github.flockstead.sdui.compose

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiStateReads
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 画面の `data` が変わったときの、モデルの合図の進み方（仕様 2.2 節。SwiftUI の `SduiDataRedrawTests` の
 * `testDataMovesOnlyTheReadersTicker` と同じ項目）。描画で確かめるものは [SduiDataRedrawTest]。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiDataRevisionTest {
    private fun reads(json: String): SduiStateReads = SduiDocument.parse("""{"body":$json}""").body.dataReads

    /** データソースが変わると、その名前を読む範囲の合図だけが進み、[SduiScreenModel.revision] は進まない（SwiftUI と同じ）。 */
    @Test
    fun dataMovesOnlyTheReadersRevision() = runBlocking {
        val job = Job()
        val scope = CoroutineScope(coroutineContext + job)
        val document = SduiDocument.parse(
            """{"data":{"feed":{"request":{"path":"feed"}},"other":{"request":{"path":"other"}}},"body":{"type":"text"}}""",
        )
        var n = 0
        val fetcher = SduiDataFetcher { request ->
            val path = request["path"]?.stringValue ?: "?"
            if (path == "feed") n += 1
            JsonValue.Str(if (path == "feed") "か\u3099❤️ $n" else "other")
        }
        val model = SduiScreenModel(document, JsonValue.Object(emptyMap()), scope, services = SduiDataServices(dataFetcher = fetcher))
        scope.launch { model.observe() }
        yield()
        try {
            val feedValue = JsonPath.of("data", "feed", "value")
            val otherValue = JsonPath.of("data", "other", "value")
            waitUntil { model.store.value(feedValue) is JsonValue.Str && model.store.value(otherValue) is JsonValue.Str }
            delay(50)
            val revision = model.revision
            val readsFeed = reads("""{"type":"text","props":{"text":"${'$'}{data.feed.value}"}}""")
            val readsOther = reads("""{"type":"text","props":{"text":"${'$'}{data['other']}"}}""")
            val feed = model.dataRevisions.read(readsFeed)
            val other = model.dataRevisions.read(readsOther)
            val all = model.dataRevisions.read(SduiStateReads.EVERYTHING)
            model.reload("feed")
            waitUntil { model.store.value(feedValue).stringValue == "か\u3099❤️ 2" }
            delay(50)
            assertTrue(model.dataRevisions.read(readsFeed) > feed)
            assertEquals(other, model.dataRevisions.read(readsOther))
            assertTrue(model.dataRevisions.read(SduiStateReads.EVERYTHING) > all)
            assertEquals(revision, model.revision)
        } finally {
            job.cancel()
        }
    }

    /**
     * ノードの `data`（nodeData）が変わると、その名前を読む範囲の合図だけが進み、[SduiScreenModel.revision] は進まない（SwiftUI と同じ）。
     * 購読の後に初めて出たノードの取得前の値・取得した値・読み直しのどれも同じ。
     */
    @Test
    fun nodeDataMovesOnlyTheReadersRevision() = runBlocking {
        val job = Job()
        val scope = CoroutineScope(coroutineContext + job)
        var n = 0
        val fetcher = SduiDataFetcher { _ ->
            n += 1
            JsonValue.Str("詳細\u3099🌟 $n")
        }
        val model = SduiScreenModel(
            SduiDocument.parse("""{"body":{"type":"text"}}"""),
            JsonValue.Object(emptyMap()),
            scope,
            services = SduiDataServices(dataFetcher = fetcher),
        )
        val node = SduiDocument.parse("""{"body":{"type":"column","data":{"detail":{"request":{"path":"detail"}}}}}""")
        scope.launch { model.observe() }
        yield()
        try {
            delay(50)
            val revision = model.revision
            val readsDetail = reads("""{"type":"text","props":{"text":"${'$'}{data.detail.value}"}}""")
            val readsFeed = reads("""{"type":"text","props":{"text":"${'$'}{data.feed}"}}""")
            val detail = model.dataRevisions.read(readsDetail)
            val feed = model.dataRevisions.read(readsFeed)
            model.prepareNodeData("o", node.body.data, SduiDataScope(), emptyMap(), "body.data")
            model.startNodeData("o")
            val value = JsonPath.of("nodeData", "o", "detail", "value")
            waitUntil { model.store.value(value).stringValue == "詳細\u3099🌟 1" && model.dataRevisions.read(readsDetail) > detail }
            val loaded = model.dataRevisions.read(readsDetail)
            model.reload("detail", SduiDataScope().entering("o", listOf("detail")))
            waitUntil { model.store.value(value).stringValue == "詳細\u3099🌟 2" && model.dataRevisions.read(readsDetail) > loaded }
            delay(50)
            assertEquals(feed, model.dataRevisions.read(readsFeed))
            assertEquals(revision, model.revision)
        } finally {
            job.cancel()
        }
    }

    /** 条件が満たされるまで待つ。2 秒で時間切れにする（待ち続けるテストは壊れた実装で止まるだけになる）。 */
    private suspend fun waitUntil(condition: () -> Boolean) {
        withTimeout(2_000) {
            while (!condition()) delay(10)
        }
    }
}
