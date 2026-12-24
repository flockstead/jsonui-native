package io.github.flockstead.sdui.compose.navigation

import androidx.compose.foundation.layout.Box
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import io.github.flockstead.sdui.compose.SduiNavigationBarState
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** `navigation.titleDisplay: large`（仕様 1.4 節）。縮む・中身が動くことを、ホストの中で確かめる。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class SduiLargeTitleTest {
    @get:Rule
    val rule = createComposeRule()

    private val source: String by lazy {
        val rows = (0 until 80).joinToString(",") { """{"type": "text", "props": {"text": "行 $it"}}""" }
        """
            {"navigation": {"title": "大きなタイトル", "titleDisplay": "large"},
             "body": {"type": "scroll", "props": {"width": "fill", "height": "fill"}, "children": [
               {"type": "column", "props": {"width": "fill"}, "children": [$rows]}
             ]}}
        """
    }

    private val document: SduiDocument by lazy { SduiDocument.parse(source) }

    @Test
    fun theStandardBarCollapsesAndTheContentStillScrolls() {
        rule.setContent {
            SduiNavigationHost(root = "home") { _, _ -> SduiView(remember { document }) }
        }
        rule.onAllNodesWithText("大きなタイトル").onFirst().assertIsDisplayed()
        rule.onNodeWithText("行 0").assertIsDisplayed()
        repeat(3) { rule.onRoot().performTouchInput { swipeUp() } }
        rule.onNodeWithText("行 0").assertIsNotDisplayed()
    }

    /**
     * 縮みきったら、バーに小さいタイトルが出る（最初に開いたときも）。縮める上限が 0 のまま描き始めると、小さいタイトルの濃さと
     * 読み上げが縮み方の状態を読まずに止まり、文字の無い箱だけが残っていた。
     */
    @Test
    fun theSmallTitleShowsAfterCollapsingTheFirstTime() {
        rule.setContent {
            SduiNavigationHost(root = "home") { _, _ -> SduiView(remember { document }) }
        }
        repeat(3) { rule.onRoot().performTouchInput { swipeUp() } }
        rule.onNodeWithText("行 0").assertIsNotDisplayed()
        // 縮むと大きなタイトルの行は読み上げから外れ、小さいタイトルだけが残る。
        rule.onAllNodesWithText("大きなタイトル").assertCountEquals(1)
        rule.onNodeWithText("大きなタイトル").assertIsDisplayed()
    }

    /** 自前のバー（大きなタイトルを描かない）でも、縮み方が上へのスクロールを全部受けて中身が止まることはない。 */
    @Test
    fun theContentScrollsUnderACustomBar() {
        rule.setContent {
            SduiNavigationHost(root = "home", topBar = { _, _, _, _ -> Text("自前のバー") }) { _, _ ->
                SduiView(remember { document })
            }
        }
        rule.onNodeWithText("自前のバー").assertIsDisplayed()
        rule.onNodeWithText("行 0").assertIsDisplayed()
        rule.onRoot().performTouchInput { swipeUp() }
        rule.onNodeWithText("行 0").assertIsNotDisplayed()
    }

    /**
     * [navigation] の長い画面を送り、別の画面を開いて戻る。バーに渡った状態の、離れる前と戻った後の `isScrolled` を返す。
     * [replaced] なら、離れている間に画面の中身が別のものに替わる（中身は先頭から始まる）。
     */
    private fun scrolledAfterReturning(navigation: String, replaced: Boolean = false, check: (Int) -> Unit = {}): Pair<Boolean, Boolean> {
        val rows = (0 until 80).joinToString(",") { """{"type": "text", "props": {"text": "行 $it"}}""" }
        fun home(version: Int) = SduiDocument.parse(
            """
            {"state": {"version": $version}, "navigation": $navigation,
             "body": {"type": "scroll", "props": {"width": "fill", "height": "fill"}, "children": [
               {"type": "column", "props": {"width": "fill"}, "children": [$rows]}
             ]}}
            """,
        )
        val first = home(1)
        val second = home(2)
        var current by mutableStateOf(first)
        val detail = SduiDocument.parse("""{"body": {"type": "text", "props": {"text": "くわしく"}}}""")
        var navigator: SduiNavigator? = null
        var state: SduiNavigationBarState? = null
        var barHeight = 0
        rule.setContent {
            SduiNavigationHost(
                root = "home",
                topBar = { entry, bar, icon, onIcon ->
                    if (entry.route == "home") state = bar
                    Box(Modifier.onSizeChanged { if (entry.route == "home") barHeight = it.height }) {
                        SduiTopAppBar(bar, navigationIcon = icon, onNavigationIcon = onIcon)
                    }
                },
            ) { entry, screens ->
                navigator = screens
                SduiView(if (entry.route == "home") current else detail)
            }
        }
        repeat(3) { rule.onRoot().performTouchInput { swipeUp() } }
        rule.waitForIdle()
        val before = state?.isScrolled == true
        check(barHeight)
        rule.runOnIdle { navigator?.navigate("detail") }
        rule.waitForIdle()
        rule.onNodeWithText("くわしく").assertIsDisplayed()
        if (replaced) current = second
        rule.runOnIdle { navigator?.back() }
        rule.waitForIdle()
        if (replaced) rule.onNodeWithText("行 0").assertIsDisplayed() else rule.onNodeWithText("行 0").assertIsNotDisplayed()
        check(barHeight)
        return before to (state?.isScrolled == true)
    }

    /** 別の画面から戻ったら、縮んだタイトルは縮んだまま（中身のスクロール位置と同じ）。 */
    @Test
    fun theTitleStaysCollapsedAfterReturning() {
        val heights = mutableListOf<Int>()
        scrolledAfterReturning("""{"title": "大きなタイトル", "titleDisplay": "large"}""") { heights += it }
        assertEquals("離れる前 ${heights.first()} px", heights.first(), heights.last())
    }

    /** `scrollEdge` のバーは、中身が下に潜ったまま戻ったら背景を付けたまま。 */
    @Test
    fun theBarKeepsItsBackgroundAfterReturning() {
        assertEquals(true to true, scrolledAfterReturning("""{"title": "店", "barStyle": "scrollEdge"}"""))
    }

    /** 離れている間に中身が替わったら、先頭から始まる中身に合わせて、タイトルは広げ、バーは透かす。 */
    @Test
    fun theTitleExpandsWhenTheContentWasReplaced() {
        val heights = mutableListOf<Int>()
        scrolledAfterReturning("""{"title": "大きなタイトル", "titleDisplay": "large"}""", replaced = true) { heights += it }
        assertTrue("離れる前 ${heights.first()} px、戻った後 ${heights.last()} px", heights.last() > heights.first())
    }

    @Test
    fun theBarClearsWhenTheContentWasReplaced() {
        assertEquals(true to false, scrolledAfterReturning("""{"title": "店", "barStyle": "scrollEdge"}""", replaced = true))
    }

    /** 画面を離れずに読み込み中を挟んで、別の大きなタイトルの中身に替わったときも、広げた形から始める。 */
    @Test
    fun theTitleExpandsAfterLoadingAnotherContent() {
        var loading by mutableStateOf(false)
        var height = 0
        rule.setContent {
            SduiNavigationHost(
                root = "home",
                topBar = { _, bar, _, _ -> Box(Modifier.onSizeChanged { height = it.height }) { SduiTopAppBar(bar) } },
            ) { _, _ -> if (loading) Text("読み込み中") else SduiView(remember { SduiDocument.parse(source) }) }
        }
        rule.waitForIdle()
        val expanded = height
        repeat(3) { rule.onRoot().performTouchInput { swipeUp() } }
        rule.waitForIdle()
        assertTrue(height < expanded)
        loading = true
        rule.waitForIdle()
        loading = false
        rule.waitForIdle()
        rule.onNodeWithText("行 0").assertIsDisplayed()
        assertEquals(expanded, height)
    }
}
