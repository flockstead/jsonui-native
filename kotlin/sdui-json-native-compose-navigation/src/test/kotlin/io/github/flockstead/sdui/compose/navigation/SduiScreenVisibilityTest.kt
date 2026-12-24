package io.github.flockstead.sdui.compose.navigation

import androidx.activity.ComponentActivity
import androidx.compose.runtime.remember
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isFocused
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import io.github.flockstead.sdui.compose.LocalSduiScreenVisibility
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiScreenVisibility
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiAppDocument
import io.github.flockstead.sdui.core.document.SduiDocument
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.util.concurrent.TimeUnit

/** コンポジションに残した画面の扱い：選んでいないタブは消えたことにし、シートの下は動かし続ける（仕様 1.1・11 節。iOS と同じ）。動画が従うことは sdui-json-native-compose の `SduiVideoViewTest`。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiScreenVisibilityTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private val events = mutableListOf<String>()
    private val visibility = mutableMapOf<String, SduiScreenVisibility>()

    /** `slow` の応答（完了するまで返さない）。 */
    private var slow: CompletableDeferred<JsonValue>? = null
    private val issues = mutableListOf<String>()
    private val fetches = mutableMapOf<String, Int>()

    private val app = SduiAppDocument.parse(
        """
        {"version": 1, "tabTransition": "none", "tabs": [
          {"id": "a", "label": "TabA", "icon": "house", "route": "a"},
          {"id": "b", "label": "TabB", "icon": "magnifyingglass", "route": "b"}
        ]}
        """.trimIndent(),
    )

    private fun document(route: String): SduiDocument = SduiDocument.parse(
        """
        {"state": {"n": 0, "open": false},
         "data": {"d": {"request": {"path": "$route"}, "refreshInterval": 60}},
         "body": {"type": "column", "children": [
           {"type": "text", "props": {"text": "$route n=${'$'}{state.n}"},
            "data": {"n": {"request": {"path": "node $route"}, "refreshInterval": 60}},
            "onAppear": {"type": "track", "name": "in $route"}, "onDisappear": {"type": "track", "name": "out $route"}},
           {"type": "button", "props": {"title": "+1 $route"}, "onTap": {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}},
           {"type": "button", "props": {"title": "sheet $route"}, "onTap": {"type": "navigate", "route": "s", "presentation": "sheet"}},
           {"type": "button", "props": {"title": "modal $route"}, "onTap": {"type": "navigate", "route": "m", "presentation": "modal"}},
           {"type": "button", "props": {"title": "back $route"}, "onTap": {"type": "back"}},
           {"type": "textField", "id": "field $route", "props": {"bind": "q", "placeholder": "入力 $route"}},
           {"type": "button", "props": {"title": "slow focus $route"}, "onTap": [
             {"type": "request", "request": {"path": "slow"}}, {"type": "focus", "id": "field $route"}]},
           {"type": "button", "props": {"title": "slow swipe $route"}, "onTap": [
             {"type": "request", "request": {"path": "slow"}}, {"type": "swipeCard", "target": "deck $route", "direction": "left"}]},
           {"type": "swipeCards", "id": "deck $route", "props": {"items": ["1", "2"], "bind": "card", "height": 40},
            "onSwipeLeft": {"type": "track", "name": "swiped $route"},
            "template": {"type": "text", "props": {"text": "card"}}},
           {"type": "button", "props": {"title": "go b"}, "onTap": {"type": "navigate", "route": "b", "presentation": "root"}},
           {"type": "button", "props": {"title": "open $route"}, "onTap": {"type": "setState", "path": "open", "value": true}},
           {"type": "panel", "props": {"bind": "open"}, "children": [
             {"type": "text", "props": {"text": "menu $route"}},
             {"type": "button", "props": {"title": "close, b"}, "onTap": [
               {"type": "setState", "path": "open", "value": false}, {"type": "navigate", "route": "b", "presentation": "root"}]},
             {"type": "button", "props": {"title": "b, close"}, "onTap": [
               {"type": "navigate", "route": "b", "presentation": "root"}, {"type": "setState", "path": "open", "value": false}]},
             {"type": "button", "props": {"title": "only b"}, "onTap": {"type": "navigate", "route": "b", "presentation": "root"}}
           ]}
         ]}}
        """.trimIndent(),
    )

    /** 高さ 60 の行を 10 個、高さ 120 の scroll に並べた画面。[onAppear] は画面が出るたびに実行する。 */
    private fun rows(route: String, onAppear: String): SduiDocument = SduiDocument.parse(
        """
        {"body": {"type": "column", "onAppear": $onAppear, "children": [
          {"type": "button", "props": {"title": "slow bottom $route"}, "onTap": [
            {"type": "request", "request": {"path": "slow"}}, {"type": "scrollTo", "target": "s", "to": "bottom", "animated": false}]},
          {"type": "button", "props": {"title": "top $route"}, "onTap": {"type": "scrollTo", "target": "s", "to": "top", "animated": false}},
          {"type": "scroll", "id": "s", "props": {"height": 120}, "children": [
            ${(0 until 10).joinToString(",") { """{"type": "text", "props": {"text": "$route $it", "height": 60}}""" }}]}
        ]}}
        """.trimIndent(),
    )

    /** [route] の scroll が先頭・末尾のどちらを見せているか（見えない行は読み上げの木に無い）。 */
    private fun place(route: String): String = listOf("0" to "top", "9" to "bottom")
        .filter { (row, _) -> rule.onAllNodes(hasText("$route $row")).fetchSemanticsNodes().isNotEmpty() }
        .joinToString { it.second }

    private fun show(document: (String) -> SduiDocument = ::document) {
        val handler = SduiActionHandler { action ->
            events += (action as SduiAction.Track).name.stringValue.orEmpty()
            SduiActionResult.Handled()
        }
        val fetcher = SduiDataFetcher { request ->
            val path = request["path"]?.stringValue.orEmpty()
            fetches.merge(path, 1, Int::plus)
            if (path == "slow") slow?.await()
            JsonValue.Str("ok")
        }
        rule.setContent {
            SduiConfiguration(actionHandler = handler, dataFetcher = fetcher, issueReporter = { issues += it.key }) {
                SduiTabHost(app) { entry, _ ->
                    visibility[entry.route] = LocalSduiScreenVisibility.current
                    SduiView(remember(entry.id) { document(entry.route) })
                }
            }
        }
        rule.waitForIdle()
    }

    private fun tap(title: String) {
        rule.onNodeWithText(title).performClick()
        settle()
    }

    private fun settle() {
        rule.waitForIdle()
        ShadowLooper.idleMainLooper()
        rule.waitForIdle()
    }

    private fun taken(): List<String> = rule.runOnIdle { events.toList().also { events.clear() } }

    /** 1 分ごとの読み直しが、進めた間に走ったか。 */
    private fun refreshed(path: String): Boolean {
        val before = fetches[path]
        rule.mainClock.advanceTimeBy(61_000)
        ShadowLooper.idleMainLooper(61, TimeUnit.SECONDS)
        rule.waitForIdle()
        return fetches[path] != before
    }

    @Test
    fun unselectedTabStops() {
        show()
        settle()
        assertEquals(listOf("in a"), taken())
        assertTrue(refreshed("a"))
        assertTrue(refreshed("node a"))

        tap("TabB")
        assertEquals(listOf("in b", "out a"), taken().sorted())
        assertEquals(mapOf("a" to SduiScreenVisibility.HIDDEN, "b" to SduiScreenVisibility.SHOWN), visibility)
        assertFalse(refreshed("a"))
        assertFalse(refreshed("node a"))

        // 戻ったら続きから（出たことになり、読み直しが再び動く）。state は残る。
        tap("TabA")
        assertEquals(listOf("in a", "out b"), taken().sorted())
        assertEquals(mapOf("a" to SduiScreenVisibility.SHOWN, "b" to SduiScreenVisibility.HIDDEN), visibility)
        assertTrue(refreshed("a"))
        tap("+1 a")
        rule.onNodeWithText("a n=1").assertExists()
    }

    /** モーダルに覆われてコンポジションに無い画面も、タブを替えたら消えたことにする。 */
    @Test
    fun coveredScreenStopsOnAnUnselectedTab() {
        show()
        settle()
        tap("modal a")
        assertEquals(listOf("in a", "in m"), taken())
        assertTrue(refreshed("a"))
        tap("TabB")
        assertEquals(listOf("in b", "out a", "out m"), taken().sorted())
        assertFalse(refreshed("a"))
        assertFalse(refreshed("node a"))
        tap("TabA")
        assertEquals(listOf("in m", "out b"), taken().sorted())
        tap("back m")
        assertEquals(listOf("in a", "out m"), taken().sorted())
        assertTrue(refreshed("a"))
    }

    /** モーダルが開く動きの途中（下の画面がまだ残っている間）にタブを替えても、消えたことにする。 */
    @Test
    fun changingTabsWhileAModalOpensStopsTheScreen() {
        show()
        settle()
        taken()
        rule.mainClock.autoAdvance = false
        rule.onNodeWithText("modal a").performClick()
        repeat(3) {
            rule.waitForIdle()
            rule.mainClock.advanceTimeByFrame()
        }
        rule.onNodeWithText("TabB").performClick()
        rule.mainClock.autoAdvance = true
        settle()
        assertTrue("out a" in taken())
        assertFalse(refreshed("a"))
        assertFalse(refreshed("node a"))
    }

    /** 入力中に JSON から別のタブへ移ったら、入力を終える（キーボードを新しいタブに残さない）。戻っても入力中にはしない。 */
    @Test
    fun changingTabsEndsTheInput() {
        show()
        settle()
        rule.onNode(field("a")).performClick()
        settle()
        rule.onNode(field("a")).assertIsFocused()
        // タブのバーはキーボードを出すと隠れるので、画面の中から移る。
        rule.onNodeWithText("go b").performSemanticsAction(SemanticsActions.OnClick)
        settle()
        rule.onNodeWithText("b n=0").assertExists()
        assertFalse(editing())
        rule.onNode(field("b")).performClick()
        settle()
        assertTrue(editing())
        tap("TabA")
        assertFalse(editing())
    }

    /** 応答を待つ間に別のタブへ移ったら、後から届いた列の focus で、見えない欄に入力を始めない。 */
    @Test
    fun aLateFocusDoesNotStartInputOnAnUnselectedTab() {
        val reply = CompletableDeferred<JsonValue>()
        slow = reply
        show()
        settle()
        rule.onNodeWithText("slow focus a").performSemanticsAction(SemanticsActions.OnClick)
        settle()
        tap("TabB")
        reply.complete(JsonValue.Str("ok"))
        settle()
        assertFalse(editing())
        // 見えている画面では、同じ列でフォーカスが移る。
        rule.onNodeWithText("slow focus b").performSemanticsAction(SemanticsActions.OnClick)
        settle()
        assertTrue(editing())
    }

    /** 応答を待つ間に別のタブへ移ったら、後から届いた列の swipeCard で、見えないカードを払わない（iOS は消えたときに表から外れる）。 */
    @Test
    fun aLateSwipeDoesNotMoveCardsOnAnUnselectedTab() {
        val reply = CompletableDeferred<JsonValue>()
        slow = reply
        show()
        settle()
        rule.onNodeWithText("slow swipe a").performSemanticsAction(SemanticsActions.OnClick)
        settle()
        tap("TabB")
        taken()
        reply.complete(JsonValue.Str("ok"))
        settle()
        tap("TabA")
        assertEquals(listOf("in a", "out b"), taken().sorted())
        // 見えている画面では、同じ列で払える。
        rule.onNodeWithText("slow swipe a").performSemanticsAction(SemanticsActions.OnClick)
        settle()
        assertEquals(listOf("swiped a"), taken())
    }

    /** 応答を待つ間に別のタブへ移ったら、後から届いた列の scrollTo で、見えない並びを動かさない。 */
    @Test
    fun aLateScrollDoesNotMoveAnUnselectedTab() {
        val reply = CompletableDeferred<JsonValue>()
        slow = reply
        show { rows(it, onAppear = "[]") }
        settle()
        assertEquals("top", place("a"))
        rule.onNodeWithText("slow bottom a").performSemanticsAction(SemanticsActions.OnClick)
        settle()
        tap("TabB")
        reply.complete(JsonValue.Str("ok"))
        settle()
        tap("TabA")
        assertEquals("top", place("a"))
        rule.onNodeWithText("slow bottom a").performSemanticsAction(SemanticsActions.OnClick)
        settle()
        assertEquals("bottom", place("a"))
    }

    /** 戻ってきたタブの onAppear の scrollTo は動く（見えた直後でも、描画の時計が先に入っている）。 */
    @Test
    fun scrollToOnAppearMovesWhenTheTabComesBack() {
        show { rows(it, onAppear = """{"type": "scrollTo", "target": "s", "to": "bottom", "animated": false}""") }
        settle()
        assertEquals("bottom", place("a"))
        rule.onNodeWithText("top a").performSemanticsAction(SemanticsActions.OnClick)
        settle()
        assertEquals("top", place("a"))
        tap("TabB")
        tap("TabA")
        assertEquals("bottom", place("a"))
        assertEquals(emptyList<String>(), issues)
    }

    /** パネル（メニュー）から別のタブへ移ったら、パネルを新しいタブの上に残さない。閉じずに移ったなら、戻ると開いている。 */
    @Test
    fun panelDoesNotStayOverAnotherTab() {
        show()
        settle()
        for (title in listOf("close, b", "b, close", "only b")) {
            rule.onNodeWithText("open a").performSemanticsAction(SemanticsActions.OnClick)
            settle()
            rule.onNodeWithText("menu a").assertExists()
            rule.onNodeWithText(title).performSemanticsAction(SemanticsActions.OnClick)
            settle()
            assertEquals(title, 0, rule.onAllNodes(hasText("menu a")).fetchSemanticsNodes().size)
            rule.onNodeWithText("b n=0").assertExists()
            tap("TabA")
            assertEquals(title, if (title == "only b") 1 else 0, rule.onAllNodes(hasText("menu a")).fetchSemanticsNodes().size)
        }
    }

    private fun field(route: String) = hasSetTextAction() and hasText("入力 $route")

    /** 文字を打てる欄がフォーカスを持っているか（残したタブの見えない欄も数える）。 */
    private fun editing(): Boolean =
        rule.onAllNodes(hasSetTextAction() and isFocused(), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    @Test
    fun screenGoesOnUnderASheet() {
        show()
        settle()
        taken()
        tap("sheet a")
        assertEquals(listOf("in s"), taken())
        assertEquals(mapOf("a" to SduiScreenVisibility.OVERLAID, "s" to SduiScreenVisibility.SHOWN), visibility)
        assertTrue(refreshed("a"))
        rule.onNodeWithText("back s").performSemanticsAction(SemanticsActions.OnClick)
        settle()
        assertEquals(listOf("out s"), taken())
        assertEquals(SduiScreenVisibility.SHOWN, visibility["a"])
    }
}
