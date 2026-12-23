package io.github.flockstead.jsonui.compose.navigation

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.jsonui.compose.JsonUIView
import io.github.flockstead.jsonui.core.document.JsonUIAppDocument
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * シートの中の画面に敷く地（#847）。中の画面がまだ何も描いていない間（画面の JSON の取得中）も、シートの面・バーと同じ
 * 骨格の `navigationBar.background` の色で塗り、取っ手・バーとの間に継ぎ目を出さない。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class JsonUISheetGroundTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private val app = JsonUIAppDocument.parse(
        """
        {"version": 1, "navigationBar": {"background": "#336699"}, "tabs": [
          {"id": "a", "label": "TabA", "icon": "house", "route": "a"}
        ]}
        """.trimIndent(),
    )

    private val home = JsonUIDocument.parse(
        """
        {"body": {"type": "button", "props": {"title": "open"},
          "onTap": {"type": "navigate", "route": "読み込み中", "presentation": "sheet", "detents": ["large"]}}}
        """.trimIndent(),
    )

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun aSheetScreenThatDrawsNothingShowsTheSheetColor() {
        rule.setContent {
            JsonUITabHost(app) { entry, _ ->
                if (entry.route == "a") {
                    JsonUIView(remember { home })
                } else {
                    // 取得中の画面の代わり（何も塗らない）。
                    Box(Modifier.fillMaxSize().testTag("loading"))
                }
            }
        }
        rule.onNodeWithText("open").performClick()
        rule.waitForIdle()
        val image = rule.onNodeWithTag("loading").captureToImage().asAndroidBitmap()
        val center = image.getPixel(image.width / 2, image.height / 2)
        assertEquals("シートの中の地の色 ${Integer.toHexString(center)}", 0xFF336699.toInt(), center)
    }
}
