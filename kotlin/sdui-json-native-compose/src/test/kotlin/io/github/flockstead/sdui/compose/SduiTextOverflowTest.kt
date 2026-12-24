package io.github.flockstead.sdui.compose

import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** `textOverflow: "clip"`（仕様 12 節）：入りきらない文字を `…` なしで、行の単位で切る。 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w200dp-h300dp-mdpi")
class SduiTextOverflowTest {
    @get:Rule
    val rule = createComposeRule()

    /** 黒い文字を白い地に描いた、行ごと（y）の黒い画素の数。 */
    private fun ink(type: String, text: String, props: String): List<Int> {
        val key = if (type == "button") "title" else "text"
        val document = SduiDocument.parse(
            """{"body":{"type":"column","props":{"width":"fill","height":"fill","background":"#FFFFFF"},"children":[
                {"type":"$type","props":{"$key":"$text","fontSize":16,"padding":0,"color":"#000000","background":"#FFFFFF"$props}}]}}""",
        )
        assertEquals(emptyList<Any>(), document.issues)
        shown.value = document
        rule.waitForIdle()
        val bitmap = rule.onRoot().captureToImage().asAndroidBitmap()
        return (0 until bitmap.height).map { y -> (0 until bitmap.width).count { x -> Color(bitmap.getPixel(x, y)).run { red + green + blue } < 1.5f } }
    }

    private val shown = mutableStateOf<SduiDocument?>(null)

    @Test
    fun clipDrawsOnlyTheWholeLinesWithoutAnEllipsis() {
        rule.setContent { shown.value?.let { SduiView(it) } }
        val long = "あいうえお かきくけこ さしすせそ たちつてと なにぬねの はひふへほ"
        for (type in listOf("text", "button")) {
            val clip = ""","textOverflow":"clip""""
            val whole = ink(type, long, "")
            val one = ink(type, long, ""","maxLines":1$clip""")
            val height = one.indexOfLast { it > 0 } + 1
            // 1 行目は、行を制限しないときの 1 行目と同じ（最後の語を削って … を足さない）。
            // 詰めた枠の位置の端数で縁の濃さが少し変わるので、1 行に 2 画素まで許す。
            for (y in 0 until height) assertEquals("$type の $y", whole[y].toDouble(), one[y].toDouble(), 2.0)
            assertTrue(type, one.drop(height).all { it == 0 })
            assertNotEquals(type, one, ink(type, long, ""","maxLines":1"""))
            // 高さ 33（1 行は 16 の文字で 19〜24）なら、半分の行は描かない。
            assertEquals(type, one, ink(type, long, ""","height":33$clip"""))
            // 縮める指定が効いていれば使わない。
            assertEquals(type, ink(type, long, ""","maxLines":1,"minimumScaleFactor":0.9"""), ink(type, long, ""","maxLines":1,"minimumScaleFactor":0.9$clip"""))
        }
        // 読み上げには、描いていない所も残る。
        rule.onNodeWithText(long).assertExists()
    }

    @Test
    fun spansClipAndTheirHiddenLinksCannotBeTapped() {
        val taps = mutableListOf<String>()
        val document = SduiDocument.parse(
            """{"body":{"type":"column","props":{"width":"fill","height":"fill","background":"#FFFFFF"},"children":[
                {"type":"text","id":"t","props":{"fontSize":16,"color":"#000000","height":33,"textOverflow":"clip",
                 "spans":[{"text":"あいうえお かきくけこ さしす"},{"text":"りんくりんくりんくりんくりんくりんくりんくりんくりんく","link":"x"}]},
                 "onLink":[{"type":"custom","name":"link"}]}]}}""",
        )
        assertEquals(emptyList<Any>(), document.issues)
        rule.setContent {
            SduiConfiguration(
                actionHandler = SduiActionHandler { action ->
                    taps += action.toString()
                    SduiActionResult.Handled()
                },
            ) { SduiView(document) }
        }
        rule.waitForIdle()
        val bitmap = rule.onRoot().captureToImage().asAndroidBitmap()
        val inkRows = (0 until bitmap.height).filter { y -> (0 until bitmap.width).any { x -> Color(bitmap.getPixel(x, y)).run { red + green + blue } < 1.5f } }
        assertTrue("描いた行 $inkRows", inkRows.last() < 24)
        // 1 行目の下の、描いていない 2 行目の帯と、枠の下を押しても、リンクは走らない。
        for (y in listOf(30f, 45f, 60f)) rule.onRoot().performTouchInput { click(Offset(60f, y)) }
        rule.waitForIdle()
        assertEquals(emptyList<String>(), taps)
    }
}
