package io.github.flockstead.sdui.compose.navigation

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.compose.LocalSduiScreenCover
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiScreenCover
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiDocument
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

/** モーダルを上に開いても、下の画面は消えたことにならない（仕様 1.1 節。iOS と同じ）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiScreenCoverTest {
    @get:Rule
    val rule = createComposeRule()

    private val events = mutableListOf<String>()
    private val fetches = mutableMapOf<String, Int>()
    private var shown by mutableStateOf(true)
    private lateinit var navigator: SduiNavigator

    private fun document(route: String): SduiDocument = SduiDocument.parse(
        """
        {"data": {"d": {"request": {"path": "$route"}, "refreshInterval": 60}}, "state": {"hidden": false},
         "body": {"type": "column",
           "onAppear": {"type": "track", "name": "in $route"}, "onDisappear": {"type": "track", "name": "out $route"},
           "children": [
             {"type": "text", "props": {"text": "$route ${'$'}{data.d.value}"}},
             {"type": "button", "props": {"title": "push from $route"}, "onTap": {"type": "navigate", "route": "p"}},
             {"type": "button", "props": {"title": "modal from $route"}, "onTap": {"type": "navigate", "route": "m", "presentation": "modal"}},
             {"type": "button", "props": {"title": "root from $route"}, "onTap": {"type": "navigate", "route": "r", "presentation": "root"}},
             {"type": "button", "props": {"title": "back from $route"}, "onTap": {"type": "back"}},
             {"type": "text", "props": {"text": "node $route"}, "visible": "${'$'}{!state.hidden}",
              "data": {"n": {"request": {"path": "node $route"}, "refreshInterval": 60}},
              "onAppear": {"type": "track", "name": "node in $route"}, "onDisappear": {"type": "track", "name": "node out $route"}},
             {"type": "button", "props": {"title": "hide after sheet"}, "onTap": [
               {"type": "navigate", "route": "s", "presentation": "sheet"}, {"type": "setState", "path": "hidden", "value": true}]},
             {"type": "button", "props": {"title": "hide after modal"}, "onTap": [
               {"type": "navigate", "route": "m", "presentation": "modal"}, {"type": "setState", "path": "hidden", "value": true}]}
           ]}}
        """.trimIndent(),
    )

    private fun start() {
        val handler = SduiActionHandler { action ->
            events += (action as SduiAction.Track).name.stringValue.orEmpty()
            SduiActionResult.Handled()
        }
        val fetcher = SduiDataFetcher { request ->
            fetches.merge(request["path"]?.stringValue.orEmpty(), 1, Int::plus)
            JsonValue.Str("ok")
        }
        rule.setContent {
            SduiConfiguration(actionHandler = handler, dataFetcher = fetcher) {
                if (shown) {
                    SduiNavigationHost(root = "a") { entry, nav ->
                        navigator = nav
                        SduiView(remember(entry.id) { document(entry.route) })
                    }
                }
            }
        }
        rule.waitForIdle()
    }

    private fun tap(title: String) {
        rule.onNodeWithText(title).performClick()
        rule.waitForIdle()
    }

    /** 溜まったイベント（画面の出入りだけ。[nodes] ならノードの出入りだけ）。 */
    private fun taken(nodes: Boolean = false): List<String> =
        rule.runOnIdle { events.toList().also { events.clear() }.filter { it.startsWith("node ") == nodes } }

    /** 1 分ごとの読み直しが、進めた間に走ったか。 */
    private fun refreshed(path: String): Boolean {
        val before = fetches[path]
        rule.mainClock.advanceTimeBy(61_000)
        ShadowLooper.idleMainLooper(61, TimeUnit.SECONDS)
        rule.waitForIdle()
        return fetches[path] != before
    }

    @Test
    fun modalDoesNotHideTheScreenBelow() {
        start()
        assertEquals(listOf("in a"), taken())
        tap("modal from a")
        assertEquals(listOf("in m"), taken())
        // モーダルの中で積んでも、いちばん下の画面は覆われたまま。モーダルの最初の画面は消える。
        tap("push from m")
        assertEquals(setOf("out m", "in p"), taken().toSet())
        tap("back from p")
        assertEquals(setOf("out p", "in m"), taken().toSet())
        tap("back from m")
        assertEquals(listOf("out m"), taken())
        // 戻った画面のデータソースは読み直さない（iOS は下の画面のまま）。
        assertEquals(1, fetches["a"])
        rule.onNodeWithText("a ok").assertExists()
        // 戻ったあとは、いつもどおり。
        tap("push from a")
        assertEquals(setOf("out a", "in p"), taken().toSet())
        tap("back from p")
        assertEquals(setOf("out p", "in a"), taken().toSet())
    }

    @Test
    fun coveredScreenDisappearsWhenItLeavesTheStack() {
        start()
        tap("modal from a")
        taken()
        tap("root from m")
        assertEquals(listOf("in r", "out a", "out m"), taken().sorted())
    }

    @Test
    fun dataKeepsRefreshingWhileCovered() {
        start()
        tap("modal from a")
        assertTrue(refreshed("a"))
        assertTrue(refreshed("node a"))
        tap("root from m")
        assertFalse(refreshed("a"))
        assertFalse(refreshed("node a"))
    }

    @Test
    fun nodeThatDisappearsUnderASheetIsGone() {
        start()
        taken()
        tap("hide after sheet")
        assertEquals(listOf("node in s", "node out a"), taken(nodes = true).sorted())
        assertFalse(refreshed("node a"))
    }

    @Test
    fun nodeThatDisappearsWhileTheModalOpensIsGone() {
        start()
        taken()
        rule.mainClock.autoAdvance = false
        rule.onNodeWithText("hide after modal").performClick()
        rule.waitForIdle()
        repeat(4) {
            rule.mainClock.advanceTimeByFrame()
            rule.waitForIdle()
        }
        // 開く動きの途中（下の画面はまだ描いている）で閉じる。
        rule.runOnUiThread {
            assertEquals(2, navigator.stack.entries.size)
            navigator.back()
        }
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
        val seen = rule.runOnIdle { events.toList() }
        assertEquals(1, seen.count { it == "node out a" })
        assertEquals(0, seen.count { it == "out a" })
        assertFalse(refreshed("node a"))
    }

    @Test
    fun coveredScreenDisappearsWithItsHost() {
        start()
        tap("modal from a")
        taken()
        shown = false
        rule.waitForIdle()
        assertEquals(listOf("out a", "out m"), taken().sorted())
        assertFalse(refreshed("a"))
    }

    /** [SduiScreenCover] を描くたびに作っても（`remember` を忘れても）、描いている画面のモデルは捨てない。 */
    @Test
    fun replacingTheCoverKeepsTheScreenAlive() {
        var turn by mutableIntStateOf(0)
        val document = SduiDocument.parse(
            """{"state": {"n": 0}, "body": {"type": "button", "props": {"title": "n=${'$'}{state.n}"},
                "onTap": {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}}}""",
        )
        rule.setContent {
            val now = turn
            CompositionLocalProvider(LocalSduiScreenCover provides SduiScreenCover { now < 0 }) { SduiView(document) }
        }
        tap("n=0")
        turn = 1
        tap("n=1")
        rule.onNodeWithText("n=2").assertExists()
    }
}
