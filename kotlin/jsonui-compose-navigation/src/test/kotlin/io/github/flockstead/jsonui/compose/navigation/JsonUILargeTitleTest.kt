package io.github.flockstead.jsonui.compose.navigation

import androidx.compose.material3.Text
import androidx.compose.runtime.remember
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
import io.github.flockstead.jsonui.compose.JsonUIView
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** `navigation.titleDisplay: large`（仕様 1.4 節）。縮む・中身が動くことを、ホストの中で確かめる。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class JsonUILargeTitleTest {
    @get:Rule
    val rule = createComposeRule()

    private val document: JsonUIDocument by lazy {
        val rows = (0 until 80).joinToString(",") { """{"type": "text", "props": {"text": "行 $it"}}""" }
        JsonUIDocument.parse(
            """
            {"navigation": {"title": "大きなタイトル", "titleDisplay": "large"},
             "body": {"type": "scroll", "props": {"width": "fill", "height": "fill"}, "children": [
               {"type": "column", "props": {"width": "fill"}, "children": [$rows]}
             ]}}
            """.trimIndent(),
        )
    }

    @Test
    fun theStandardBarCollapsesAndTheContentStillScrolls() {
        rule.setContent {
            JsonUINavigationHost(root = "home") { _, _ -> JsonUIView(remember { document }) }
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
            JsonUINavigationHost(root = "home") { _, _ -> JsonUIView(remember { document }) }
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
            JsonUINavigationHost(root = "home", topBar = { _, _, _, _ -> Text("自前のバー") }) { _, _ ->
                JsonUIView(remember { document })
            }
        }
        rule.onNodeWithText("自前のバー").assertIsDisplayed()
        rule.onNodeWithText("行 0").assertIsDisplayed()
        rule.onRoot().performTouchInput { swipeUp() }
        rule.onNodeWithText("行 0").assertIsNotDisplayed()
    }
}
