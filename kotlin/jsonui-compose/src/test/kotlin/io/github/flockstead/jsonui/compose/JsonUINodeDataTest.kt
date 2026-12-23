package io.github.flockstead.jsonui.compose

import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import kotlinx.coroutines.awaitCancellation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * ノードに書いた `data`（仕様 11.1 節）をレンダラがつなぐこと（#85）。見える範囲の決まりはコアの表
 * （`schema/samples/datascope/`）で確かめるので、ここではノードごとのデータソース・`reload`・`async` のつなぎ方を見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUINodeDataTest {
    @get:Rule
    val rule = createComposeRule()

    /** 項目ごとに data を読み、子孫から見える。`reload` はその項目のデータソースだけを読み直す。 */
    @Test
    fun eachTemplateItemHasItsOwnData() {
        val issues = mutableListOf<JsonUIIssue>()
        val calls = mutableMapOf<String, Int>()
        val fetcher = JsonUIDataFetcher { request ->
            val key = request.stringValue.orEmpty()
            val n = (calls[key] ?: 0) + 1
            calls[key] = n
            JsonValue.Str("$key#$n")
        }
        val document = JsonUIDocument.parse(
            """{"state": {"items": ["りんご", "がき🍑"]}, "body": {"type": "list", "props": {"items": "${'$'}{state.items}"},
              "template": {"type": "column", "data": {"detail": {"request": "${'$'}{item}"}}, "children": [
                {"type": "text", "props": {"text": "${'$'}{item}: ${'$'}{data.detail.value}"}},
                {"type": "button", "props": {"title": "読み直す ${'$'}{item}"}, "onTap": {"type": "reload", "source": "detail"}}
              ]}}}""",
        )
        rule.setContent { JsonUIConfiguration(dataFetcher = fetcher, issueReporter = { issues += it }) { JsonUIView(document) } }
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("がき🍑: がき🍑#1")).fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithText("りんご: りんご#1").assertExists()

        rule.onNodeWithText("読み直す りんご").performClick()
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("りんご: りんご#2")).fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithText("がき🍑: がき🍑#1").assertExists()
        rule.waitForIdle()
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    /** `async` の `source` は外側のノードの data を引ける。自分の data は子孫だけに見えるので、自分の `source` には使えない。 */
    @Test
    fun asyncSeesTheOuterNodeData() {
        var ownCalls = 0
        val fetcher = JsonUIDataFetcher { request ->
            if (request.stringValue == "自分") ownCalls += 1
            request
        }
        val document = JsonUIDocument.parse(
            """{"body": {"type": "column", "data": {"greeting": {"request": "こんにちは"}}, "children": [
                {"type": "async", "source": "greeting", "content": {"type": "text", "props": {"text": "中: ${'$'}{data.greeting.value}"}}},
                {"type": "async", "source": "own", "data": {"own": {"request": "自分"}},
                 "content": {"type": "text", "props": {"text": "自分: ${'$'}{data.own.value}"}},
                 "loading": {"type": "text", "props": {"text": "見えない"}}}
              ]}}""",
        )
        rule.setContent { JsonUIConfiguration(dataFetcher = fetcher) { JsonUIView(document) } }
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("中: こんにちは")).fetchSemanticsNodes().isNotEmpty() }
        // 自分の data の取得が終わって描き直された後も、自分の source からは見えない。
        rule.waitUntil(2_000) { ownCalls > 0 }
        rule.waitForIdle()
        rule.onNodeWithText("自分: 自分").assertDoesNotExist()
        rule.onNodeWithText("見えない").assertExists()
    }

    /** ノードが消えたら（visible が偽になった）、そのノードの取得を取り消す。 */
    @Test
    fun hidingTheNodeCancelsItsFetch() {
        var started = false
        var cancelled = false
        val fetcher = JsonUIDataFetcher {
            started = true
            try {
                awaitCancellation()
            } finally {
                cancelled = true
            }
        }
        val document = JsonUIDocument.parse(
            """{"state": {"shown": true}, "body": {"type": "column", "children": [
                {"type": "column", "visible": "${'$'}{state.shown}", "data": {"slow": {"request": "x"}}, "children": [{"type": "text", "props": {"text": "中"}}]},
                {"type": "button", "props": {"title": "隠す"}, "onTap": {"type": "setState", "path": "shown", "value": false}}
              ]}}""",
        )
        rule.setContent { JsonUIConfiguration(dataFetcher = fetcher) { JsonUIView(document) } }
        rule.waitUntil(2_000) { started }
        rule.onNodeWithText("隠す").performClick()
        rule.waitForIdle()
        rule.runOnIdle { assertTrue("the node's fetch was not cancelled", cancelled) }
        rule.onNodeWithText("中").assertDoesNotExist()
    }

    /** `key` の無い list の先頭に項目を足すと、同じ場所の項目が替わる。データソースを作り直し、今の項目で読む。 */
    @Test
    fun replacingTheItemRereadsItsData() {
        val fetcher = JsonUIDataFetcher { request -> request }
        val document = JsonUIDocument.parse(
            """{"state": {"items": ["か\u3099"]}, "body": {"type": "column", "children": [
                {"type": "list", "props": {"items": "${'$'}{state.items}"},
                 "template": {"type": "column", "data": {"detail": {"request": "${'$'}{item}"}}, "children": [
                   {"type": "text", "props": {"text": "${'$'}{item} → ${'$'}{data.detail.value}"}}]}},
                {"type": "button", "props": {"title": "足す"}, "onTap": {"type": "setState", "path": "items", "value": ["❤️", "か\u3099"]}}
              ]}}""",
        )
        rule.setContent { JsonUIConfiguration(dataFetcher = fetcher) { JsonUIView(document) } }
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("か\u3099 → か\u3099")).fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithText("足す").performClick()
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("❤️ → ❤️")).fetchSemanticsNodes().isNotEmpty() }
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("か\u3099 → か\u3099")).fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithText("❤️ → か\u3099").assertDoesNotExist()
    }
}
