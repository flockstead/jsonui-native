package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 読むデータソースの 1 ページ目が別の `request` の結果に替わったら、`list`・`grid` を先頭に戻す（仕様 14.1 節。#768）。
 * 同じ `request` の取り直しでは位置を変えない。iOS は見本アプリの `ReplacedListTests` が同じ JSON で見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class JsonUIReplacedListTest {
    @get:Rule
    val rule = createComposeRule()

    private var fetches = 0

    /** `sort` の値を頭に付けた 40 件（`新着 0`・`新着 1`…）。 */
    private val fetcher = JsonUIDataFetcher { request ->
        fetches += 1
        val sort = request["sort"]?.stringValue ?: "?"
        // キーに sort を含め、並べ替えたら別の項目にする（Lazy の並びが先頭に見えていた項目のキーを追わない形で確かめる）。
        val items = (0 until 40).map { JsonValue.Object(mapOf("id" to JsonValue.Str("$sort-$it"), "name" to JsonValue.Str("$sort $it"))) }
        JsonValue.Object(mapOf("items" to JsonValue.Array(items)))
    }

    private fun shown(text: String): Boolean = rule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    /** 待つ間も Looper を回す（`waitUntil` は意味の木を読まないと回さない。.claude/rules/ui-tests.md）。 */
    private fun waitFor(message: String, condition: () -> Boolean) {
        repeat(200) {
            rule.waitForIdle()
            if (condition()) return
            Thread.sleep(10)
        }
        throw AssertionError(message)
    }

    private fun render(type: String, extra: String) {
        val document = JsonUIDocument.parse(
            """{"state":{"sort":"新着"},
              "data":{"p":{"request":{"sort":"${'$'}{state.sort}"},"reloadOn":["state.sort"],"initial":{"items":[]}}},
              "body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
                {"type":"button","props":{"title":"安い順"},"onTap":{"type":"setState","path":"sort","value":"安い順"}},
                {"type":"button","props":{"title":"読み直す"},"onTap":{"type":"reload","source":"p"}},
                {"type":"button","props":{"title":"下へ"},"onTap":{"type":"scrollTo","target":"items","to":"bottom","animated":false}},
                {"id":"items","type":"$type","props":{$extra"items":"${'$'}{data.p.value.items}","key":"id","width":"fill","height":"fill"},
                 "template":{"type":"text","props":{"text":"${'$'}{item.name}","height":60}}}
              ]}}""",
        )
        rule.setContent {
            JsonUIConfiguration(dataFetcher = fetcher) {
                Box(Modifier.size(320.dp, 400.dp)) { JsonUIView(document, Modifier.fillMaxSize()) }
            }
        }
        waitFor("最初の取得") { shown("新着 0") }
        rule.onNodeWithText("下へ").performClick()
        waitFor("下へ動かない") { shown("新着 39") && !shown("新着 0") }
    }

    private fun check(type: String, extra: String = "") {
        render(type, extra)
        rule.onNodeWithText("読み直す").performClick()
        waitFor("読み直しが走らない") { fetches == 2 }
        assertFalse("同じ request の読み直しで先頭に戻った", shown("新着 0"))
        assertTrue(shown("新着 39"))

        rule.onNodeWithText("安い順").performClick()
        waitFor("並べ替えた後に先頭が見えない") { shown("安い順 0") }
        assertFalse(shown("安い順 39"))
    }

    @Test
    fun listReturnsToTheTopWhenTheRequestChanges() = check("list")

    @Test
    fun gridReturnsToTheTopWhenTheRequestChanges() = check("grid", """"columns":2,""")
}
