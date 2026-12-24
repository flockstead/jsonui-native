package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.Density
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 導入ガイドの書き方：端末の「文字の大きさ」の拡大を、`SduiView` を包む `LocalDensity` で止める。最小の幅は `stack` に重ねた空の `column` で決める。 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class SduiFontScaleTest {
    @get:Rule
    val rule = createComposeRule()

    private fun document(text: String) = SduiDocument.parse(
        """{"body":{"type":"column","children":[
            {"type":"text","props":{"text":"$text","fontSize":14}},
            {"type":"row","children":[
                {"type":"stack","children":[
                    {"type":"text","props":{"text":"短$text"}},{"type":"column","props":{"width":88,"height":1}}
                ]},
                {"type":"text","props":{"text":"隣$text"}}
            ]}
        ]}}""",
    )

    @Test
    fun localDensityStopsTheFontScale() {
        rule.setContent {
            val density = LocalDensity.current.density
            Column {
                SduiView(document("元"))
                CompositionLocalProvider(LocalDensity provides Density(density, fontScale = 2f)) {
                    SduiView(document("大"))
                    CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, fontScale = 1f)) {
                        SduiView(document("止"))
                    }
                }
            }
        }
        fun height(text: String) = rule.onNodeWithText(text).getUnclippedBoundsInRoot().let { (it.bottom - it.top).value }
        assertTrue(height("大") > height("元") * 1.5f)
        assertEquals(height("元"), height("止"), 0.5f)
        // 88 の空の column を重ねた stack の幅は、文字が短くても 88。
        assertEquals(88f, rule.onNodeWithText("隣元").getUnclippedBoundsInRoot().left.value, 0.5f)
    }
}
