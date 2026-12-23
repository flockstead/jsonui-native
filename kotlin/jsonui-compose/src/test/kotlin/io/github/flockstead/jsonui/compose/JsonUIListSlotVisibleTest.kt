package io.github.flockstead.jsonui.compose

import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * list の `header`・`footer` に付けた `visible` は、画面の `data` が届いた後の値で決まる（仕様 14.1 節）。
 * 前は並びの文脈の古い値（取得前の null）で評価し、data を読む条件の末尾が出ないままだった（SwiftUI は出る）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIListSlotVisibleTest {
    @get:Rule
    val rule = createComposeRule()

    private fun document(wrapInAsync: Boolean): JsonUIDocument {
        val list = """
            {"type":"list","props":{"items":"${'$'}{data.cart.value.lines}","key":"id","height":"fill"},
             "header":{"type":"text","visible":"${'$'}{data.cart.value.count > 0}","props":{"text":"頭🎁"}},
             "template":{"type":"text","props":{"text":"${'$'}{item.t}"}},
             "footer":{"type":"text","visible":"${'$'}{data.cart.value.count > 0}","props":{"text":"末尾🎁"}}}
        """.trimIndent()
        val body = if (wrapInAsync) """{"type":"async","source":"cart","content":$list}""" else list
        return JsonUIDocument.parse(
            """{"data":{"cart":{"request":{"endpoint":"cart"}}},
               "body":{"type":"column","props":{"height":"fill"},"children":[$body]}}""",
        )
    }

    private val fetcher = JsonUIDataFetcher {
        JsonValue.parse("""{"count":2,"lines":[{"id":"1","t":"項目か\u3099"},{"id":"2","t":"項目❤️"}]}""")
    }

    private fun showsSlotsAfterLoad(wrapInAsync: Boolean) {
        val issues = mutableListOf<JsonUIIssue>()
        rule.setContent {
            JsonUIConfiguration(dataFetcher = fetcher, issueReporter = { issues += it }) { JsonUIView(document(wrapInAsync)) }
        }
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("項目❤️")).fetchSemanticsNodes().isNotEmpty() }
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("末尾🎁")).fetchSemanticsNodes().isNotEmpty() }
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("頭🎁")).fetchSemanticsNodes().isNotEmpty() }
    }

    /** data を読む条件の頭・末尾は、取得が済んだら出る。 */
    @Test
    fun slotsReadingDataAppearAfterLoad() = showsSlotsAfterLoad(wrapInAsync = false)

    /** async の中の list でも同じ（見本の店のカートの形）。 */
    @Test
    fun slotsReadingDataAppearAfterLoadInsideAsync() = showsSlotsAfterLoad(wrapInAsync = true)
}
