package io.github.flockstead.sdui.compose

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.expression.SduiStrings
import kotlinx.coroutines.awaitCancellation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * レンダラが画面の `data`・`request`・`reload`・`t()` を、アプリの fetcher と文言の表につなぐこと（#85）。
 * データソースの状態の移り変わりはコアの表（`schema/samples/data/`）で確かめるので、ここではつなぎ方を見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiDataTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = SduiDocument.parse(
        """{"state": {"sent": null}, "data": {"greeting": {"request": {"label": "${'$'}{t('label')}"}}},
          "body": {"type": "column", "children": [
            {"type": "async", "source": "greeting",
             "content": {"type": "text", "props": {"text": "${'$'}{t('title', data.greeting.value)}"}},
             "error": {"type": "text", "props": {"text": "失敗: ${'$'}{data.greeting.error.message}"}}},
            {"type": "button", "props": {"title": "もう一度"}, "onTap": {"type": "reload", "source": "greeting"}},
            {"type": "button", "props": {"title": "送る"},
             "onTap": {"type": "request", "request": {"label": "${'$'}{t('label')}送信👋"},
                       "onSuccess": {"type": "setState", "path": "sent", "value": "${'$'}{result}"}}},
            {"type": "text", "props": {"text": "sent=${'$'}{state.sent}"}}
          ]}}""",
    )

    /** 画面が出たら読み、`request` の `t()` も描画の `t()` も文言の表で評価する。`reload`・`request` は同じ fetcher を呼ぶ。 */
    @Test
    fun dataRequestAndReloadGoThroughTheFetcher() {
        val issues = mutableListOf<SduiIssue>()
        val fetcher = CountingFetcher()
        val strings = SduiStrings(mapOf("label" to "がね", "title" to "{0}さん"))
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher, strings = strings, issueReporter = { issues += it }) {
                SduiView(document)
            }
        }
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("がね#1さん")).fetchSemanticsNodes().isNotEmpty() }

        rule.onNodeWithText("もう一度").performClick()
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("がね#2さん")).fetchSemanticsNodes().isNotEmpty() }

        rule.onNodeWithText("送る").performClick()
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("sent=か\u3099ね送信👋#3")).fetchSemanticsNodes().isNotEmpty() }
        rule.waitForIdle()
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    /** fetcher を渡していなければ、データソースは `no fetcher` の失敗、`request` は `actionNotHandled`（仕様 9・11 節）。 */
    @Test
    fun withoutAFetcherTheSourceFailsAndRequestIsNotHandled() {
        val issues = mutableListOf<SduiIssue>()
        rule.setContent {
            SduiConfiguration(strings = SduiStrings(mapOf("label" to "x", "title" to "{0}")), issueReporter = { issues += it }) {
                SduiView(document)
            }
        }
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("失敗: no fetcher")).fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithText("送る").performClick()
        rule.waitForIdle()
        rule.onNodeWithText("sent=").assertExists()
        val codes = issues.map { it.code }
        assertTrue(codes.toString(), SduiIssue.Code.DATA_SOURCE_FAILED in codes)
        assertTrue(codes.toString(), SduiIssue.Code.ACTION_NOT_HANDLED in codes)
    }

    /** fetcher・文言の表を差し替えると、データソースは次の取得から今のものを使う（回転の後も前の画面のものを握らない）。 */
    @Test
    fun dataSourcesUseTheCurrentFetcherAndStrings() {
        val first = CountingFetcher()
        val second = CountingFetcher()
        var fetcher by mutableStateOf<SduiDataFetcher>(first)
        var strings by mutableStateOf(SduiStrings(mapOf("label" to "前", "title" to "{0}")))
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher, strings = strings) { SduiView(document) }
        }
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("前#1")).fetchSemanticsNodes().isNotEmpty() }
        fetcher = second
        strings = SduiStrings(mapOf("label" to "後", "title" to "{0}!"))
        rule.waitForIdle()
        rule.onNodeWithText("もう一度").performClick()
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("後#1!")).fetchSemanticsNodes().isNotEmpty() }
        assertEquals(1, first.calls)
    }

    /** コンポジションから外れたら（保存されずに消えた）、取得中のデータソースを取り消す。 */
    @Test
    fun leavingTheCompositionCancelsTheFetch() {
        var shown by mutableStateOf(true)
        var started = false
        var cancelled = false
        val fetcher = SduiDataFetcher {
            started = true
            try {
                awaitCancellation()
            } finally {
                cancelled = true
            }
        }
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher, strings = SduiStrings(mapOf("label" to "x", "title" to "{0}"))) {
                if (shown) SduiView(document)
            }
        }
        rule.waitUntil(2_000) { started }
        // 外すのは描画のスレッドで（SduiScreenLifetimeTest と同じ）。取り消しは次の順番で走るので、待ってから見る。
        rule.runOnIdle { shown = false }
        rule.waitForIdle()
        rule.runOnIdle { assertTrue("the fetch was not cancelled", cancelled) }
    }

    /** 画面のデータソースは、同じ表示の `onAppear` の列より先に読み始める（`request` は onAppear で書く前の値を見る。仕様 11 節）。 */
    @Test
    fun dataSourcesStartBeforeOnAppear() {
        val seen = mutableListOf<JsonValue>()
        val fetcher = SduiDataFetcher { request -> seen += request; request }
        val ordered = SduiDocument.parse(
            """{"state": {"q": "前"}, "data": {"s": {"request": "${'$'}{state.q}"}},
              "body": {"type": "text", "props": {"text": "q=${'$'}{state.q} s=${'$'}{data.s.value}"},
                       "onAppear": {"type": "setState", "path": "q", "value": "後"}}}""",
        )
        rule.setContent { SduiConfiguration(dataFetcher = fetcher) { SduiView(ordered) } }
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("q=後 s=前")).fetchSemanticsNodes().isNotEmpty() }
        assertEquals(listOf<JsonValue>(JsonValue.Str("前")), seen)
    }

    /** リクエストの `label` に `#<呼ばれた回数>` を付けて返す。 */
    private class CountingFetcher : SduiDataFetcher {
        var calls = 0

        override suspend fun fetch(request: JsonValue): JsonValue {
            calls += 1
            return JsonValue.Str("${request.objectValue?.get("label")?.stringValue}#$calls")
        }
    }
}
