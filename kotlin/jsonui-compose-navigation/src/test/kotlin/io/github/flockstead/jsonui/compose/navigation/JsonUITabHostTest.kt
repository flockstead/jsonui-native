package io.github.flockstead.jsonui.compose.navigation

import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isSelected
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import io.github.flockstead.jsonui.compose.JsonUIConfiguration
import io.github.flockstead.jsonui.compose.JsonUIView
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.document.JsonUIAppDocument
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUIPresentation
import io.github.flockstead.jsonui.core.document.JsonUISheet
import io.github.flockstead.jsonui.core.document.JsonUITabNavigation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 下のタブ（仕様 18 節）を、押して確かめる（#237）。タブの選び方・履歴の規則はコアの表（`JsonUITabNavigation`）で確かめるので、
 * ここでは画面を残すか・戻る操作がどのタブに効くかという、描き方でしか分からないところを見る。
 * 2026-11-23 に実機で見つかった「タブを切り替えるたびに読み込み中が出る」（#233）を、エミュレータなしで捕まえる。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class JsonUITabHostTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private var app = appWith(transition = null)

    private fun appWith(transition: String?, tabBar: String = "null") = JsonUIAppDocument.parse(
        """
        {"version": 1, "tabTransition": ${transition?.let { "\"$it\"" } ?: "null"}, "tabBar": $tabBar, "tabs": [
          {"id": "a", "label": "TabA", "icon": "house", "route": "a"},
          {"id": "b", "label": "TabB", "icon": "magnifyingglass", "route": "b"}
        ]}
        """.trimIndent(),
    )

    /**
     * タブの最初の画面。開くとデータを 1 回取りに行き、`+1` で state を増やし、`push` で次の画面を積む。
     * 読み直すと state は 0 に戻り、取得の回数が増える。
     */
    private fun document(route: String): JsonUIDocument = JsonUIDocument.parse(
        """
        {"state": {"n": 0},
         "data": {"greeting": {"request": {"endpoint": "greeting", "params": {"route": "$route"}}}},
         "body": {"type": "column", "children": [
           {"type": "text", "props": {"text": "screen $route"}},
           {"type": "text", "props": {"text": "$route n=${'$'}{state.n}"}},
           {"type": "async", "source": "greeting",
            "content": {"type": "text", "props": {"text": "${'$'}{data.greeting.value}"}}},
           {"type": "button", "props": {"title": "+1 $route"}, "onTap": {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}},
           {"type": "button", "props": {"title": "push $route"}, "onTap": {"type": "navigate", "route": "$route-next"}}
         ]}}
        """.trimIndent(),
    )

    /** route ごとの、画面を作った回数（作り直すと増える。保存した状態から戻しても増える）。 */
    private val creations = mutableMapOf<String, Int>()

    /** route ごとの取得の回数。 */
    private val fetches = mutableMapOf<String, Int>()

    private val fetcher = JsonUIDataFetcher { request ->
        val route = request["params"]?.get("route")?.stringValue ?: "?"
        fetches[route] = (fetches[route] ?: 0) + 1
        JsonValue.Str("hello $route")
    }

    private fun show() {
        rule.setContent {
            JsonUIConfiguration(dataFetcher = fetcher) {
                JsonUITabHost(app) { entry, _ ->
                    val screen = remember(entry.id) {
                        creations[entry.route] = (creations[entry.route] ?: 0) + 1
                        document(entry.route)
                    }
                    JsonUIView(screen)
                }
            }
        }
        rule.waitForIdle()
    }

    /** ほかのタブへ行って戻っても、画面を作り直さない（state を残し、データを取り直さない）。 */
    @Test
    fun returningToATabKeepsItsScreen() {
        show()
        rule.onNodeWithText("hello a").assertExists()
        rule.onNodeWithText("+1 a").performClick()
        rule.onNodeWithText("a n=1").assertExists()

        rule.onNodeWithText("TabB").performClick()
        rule.onNodeWithText("hello b").assertIsDisplayed()
        // 選んでいないタブの画面は残すが、描かない。
        rule.onNodeWithText("screen a").assertIsNotDisplayed()

        rule.onNodeWithText("TabA").performClick()
        rule.onNodeWithText("a n=1").assertIsDisplayed()
        rule.onNodeWithText("hello a").assertIsDisplayed()
        rule.onNodeWithText("TabB").performClick()
        rule.onNodeWithText("TabA").performClick()
        rule.waitForIdle()
        assertEquals("取得の回数", mapOf("a" to 1, "b" to 1), fetches)
        assertEquals("画面を作った回数（作り直していない）", mapOf("a" to 1, "b" to 1), creations)
    }

    /** 選んでいるタブをもう一度押すと、そのタブの最初の画面に戻る。ほかのタブの履歴はそのまま。 */
    @Test
    fun reselectingATabReturnsToItsFirstScreen() {
        show()
        rule.onNodeWithText("push a").performClick()
        rule.onNodeWithText("screen a-next").assertIsDisplayed()

        rule.onNodeWithText("TabB").performClick()
        rule.onNodeWithText("push b").performClick()
        rule.onNodeWithText("screen b-next").assertIsDisplayed()

        rule.onNodeWithText("TabA").performClick()
        rule.onNodeWithText("screen a-next").assertIsDisplayed()
        rule.onNodeWithText("TabA").performClick()
        rule.onNodeWithText("screen a").assertIsDisplayed()
        rule.onNodeWithText("screen a-next").assertDoesNotExist()

        rule.onNodeWithText("TabB").performClick()
        rule.onNodeWithText("screen b-next").assertIsDisplayed()
    }

    /**
     * 端末の戻る操作は、選んでいるタブの履歴にだけ効く（残してある、選んでいないタブの画面は戻らない）。
     * 後から開いたタブ（B）の戻る操作の登録が後に来て勝つので、先に開いたタブ（A）を選んでいるときに押して、B が取らないことを見る。
     */
    @Test
    fun backOnlyAffectsTheSelectedTab() {
        show()
        rule.onNodeWithText("push a").performClick()
        rule.onNodeWithText("screen a-next").assertExists()
        rule.onNodeWithText("TabB").performClick()
        rule.onNodeWithText("push b").performClick()
        rule.onNodeWithText("screen b-next").assertExists()
        rule.onNodeWithText("TabA").performClick()
        rule.onNodeWithText("screen a-next").assertIsDisplayed()

        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.waitForIdle()
        rule.onNodeWithText("screen a").assertIsDisplayed()

        rule.onNodeWithText("TabB").performClick()
        rule.onNodeWithText("screen b-next").assertIsDisplayed()
    }

    /**
     * 最初に選ぶタブでないタブ（B）では、積んだ画面があれば戻る操作でそれを閉じ（B のまま）、最初の画面で戻ると最初に選ぶタブ（A）に
     * 移る（Material の決まり。#234）。A の積んだ画面と B の履歴はそのまま残る。
     */
    @Test
    fun backOnAnotherTabsFirstScreenSelectsTheStartTab() {
        show()
        rule.onNodeWithText("push a").performClick()
        rule.onNodeWithText("screen a-next").assertExists()
        rule.onNodeWithText("TabB").performClick()
        rule.onNodeWithText("push b").performClick()
        rule.onNodeWithText("screen b-next").assertIsDisplayed()

        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.waitForIdle()
        rule.onNodeWithText("screen b").assertIsDisplayed()
        rule.onAllNodes(hasText("TabB") and isSelected()).assertCountEquals(1)

        rule.onNodeWithText("+1 b").performClick()
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.waitForIdle()
        rule.onNodeWithText("screen a-next").assertIsDisplayed()
        rule.onAllNodes(hasText("TabA") and isSelected()).assertCountEquals(1)
        assertTrue("アクティビティを閉じていない", !rule.activity.isFinishing)

        rule.onNodeWithText("TabB").performClick()
        rule.onNodeWithText("b n=1").assertIsDisplayed()
    }

    /** 最初に選ぶタブの最初の画面では、戻る操作を握らずアプリ（Activity）に渡す（閉じられなくならない）。 */
    @Test
    fun backOnTheStartTabsFirstScreenLeavesItToTheApp() {
        show()
        rule.onNodeWithText("screen a").assertIsDisplayed()
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.waitForIdle()
        assertTrue("アクティビティを閉じる", rule.activity.isFinishing)
    }

    /**
     * 既定（`tabTransition` が `standard`）は、切り替えの途中で前のタブを少しの間残して薄れさせ、動き終えたら置かない
     * （仕様 18 節。Material のフェードスルー）。薄れていく前のタブは読み上げに出さない（意味の木から外す）ので、途中は
     * 「screen a」が見つからず、動き終えると、ほかの選んでいないタブと同じく置かずに残す。時計を止めて、途中と終わりを見る。
     * 見え方（不透明度・大きさ・割り込み）は `JsonUITabSwitchMotionTest` で確かめる。
     */
    @Test
    fun standardTransitionFadesThroughTheTabs() {
        show()
        rule.onNodeWithText("screen a").assertIsDisplayed()
        rule.mainClock.autoAdvance = false
        rule.onNodeWithText("TabB").performClick()
        val waited = advanceUntilTabBIsSelected()
        assertTrue("選ぶまでに $waited ms（前のタブが薄れ終える前に見る）", waited < FADE_OUT_MILLIS)
        rule.onAllNodesWithText("screen a").assertCountEquals(0)

        rule.mainClock.advanceTimeBy(FADE_THROUGH_MILLIS * 2L)
        rule.onNodeWithText("screen a").assertIsNotDisplayed()
        rule.onNodeWithText("screen b").assertIsDisplayed()
    }

    /** `tabTransition` が `none` なら、次のフレームで前のタブはもう置かない（薄れさせる途中が無い）。 */
    @Test
    fun noneTransitionSwitchesAtOnce() {
        app = appWith(transition = "none")
        show()
        rule.mainClock.autoAdvance = false
        rule.onNodeWithText("TabB").performClick()
        advanceUntilTabBIsSelected()
        rule.onNodeWithText("screen a").assertIsNotDisplayed()
        rule.onNodeWithText("screen b").assertIsDisplayed()
    }

    /**
     * フェードスルーの途中に透けて見える下地は、タブのバーの背景で塗る（#316。窓の既定の明るい色を見せない）。
     * 前のタブが薄れ終えた後、選んだタブはまだ小さいので、タブの所の左上の隅には下地だけが見える。
     */
    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun fadeThroughShowsTheTabBarBackgroundUnderneath() {
        app = appWith(transition = null, tabBar = """{"background": "#336699"}""")
        show()
        rule.mainClock.autoAdvance = false
        rule.onNodeWithText("TabB").performClick()
        advanceUntilTabBIsSelected()
        rule.mainClock.advanceTimeBy(FADE_OUT_MILLIS + 32L)
        val corner = rule.onRoot().captureToImage().asAndroidBitmap().getPixel(1, 1)
        assertEquals("左上の隅の色 ${Integer.toHexString(corner)}", 0xFF336699.toInt(), corner)
    }

    /**
     * 時計を止めたまま、押した TabB が選ばれるまで 1 フレームずつ進める（押した入力は、時計を進めるまで描き直しに届かない）。
     * 進めた時間（ms）を返す。10 フレームで選ばれなければ落とす。
     */
    private fun advanceUntilTabBIsSelected(): Long {
        val start = rule.mainClock.currentTime
        repeat(10) {
            if (rule.onAllNodes(hasText("TabB") and isSelected()).fetchSemanticsNodes().isNotEmpty()) {
                return rule.mainClock.currentTime - start
            }
            rule.mainClock.advanceTimeByFrame()
        }
        throw AssertionError("TabB was not selected")
    }

    /**
     * root でタブを移った同じアクション列の続きの navigate は、移った先（選んでいるタブ）に積む（18.1 節。#1238。完了のモーダルの
     * 「注文の履歴を見る」＝ root でマイページ → 注文の履歴）。送った画面のタブの navigator からでも同じ。Swift の
     * `JsonUITabHostTests.testNavigateAfterRootSwitchGoesToTheSelectedTab` と同じ。
     */
    @Test
    fun navigateAfterRootSwitchGoesToTheSelectedTab() {
        val state = mutableStateOf(JsonUITabNavigation.of(app))
        val fromA = tabNavigator(state, 0)
        assertTrue(fromA.navigate("done", presentation = JsonUIPresentation.Modal()))
        assertTrue(fromA.navigate("b", presentation = JsonUIPresentation.Root))
        assertEquals(1, state.value.selected)
        // 送ったのは元のタブ（a）の画面でも、選んでいるタブ（b）に積む。
        assertTrue(fromA.navigate("orders"))
        assertEquals(listOf("b", "orders"), state.value.stacks[1].entries.map { it.route })
        assertEquals(listOf("a"), state.value.stacks[0].entries.map { it.route })
        // 選んでいるタブの画面からの navigate は、今までどおりそのタブの履歴に当てる。
        assertTrue(tabNavigator(state, 1).navigate("more"))
        assertEquals(listOf("b", "orders", "more"), state.value.stacks[1].entries.map { it.route })
        // 選んでいないタブの画面から開いたシートも、書いた高さで開く。
        val large = JsonUISheet.of(listOf(JsonUISheet.Detent.LARGE))
        assertTrue(fromA.navigate("filter", presentation = JsonUIPresentation.Sheet(large)))
        assertEquals(large, state.value.stacks[1].entries.last().sheet)
    }
}
