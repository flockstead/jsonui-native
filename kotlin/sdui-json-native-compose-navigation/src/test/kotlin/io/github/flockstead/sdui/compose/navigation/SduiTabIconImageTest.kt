package io.github.flockstead.sdui.compose.navigation

import androidx.activity.ComponentActivity
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Canvas
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiTabIconLoader
import io.github.flockstead.sdui.core.document.SduiAppDocument
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 下のタブのアイコンの画像（仕様 18 節の `iconImage`）。どの画像を選ぶかはコアで確かめ、ここでは取得と描き方を見る。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SduiTabIconImageTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private val app = SduiAppDocument.parse(
        """
        {"version": 1, "tabBar": {"tint": "#FF0000", "background": "#FFFFFF"}, "tabTransition": "none", "tabs": [
          {"id": "a", "label": "TabA", "icon": "house", "route": "a", "iconImage": {"url": "a", "selectedUrl": "a-on"}},
          {"id": "b", "label": "TabB", "route": "b", "iconImage": {"url": "b"}}
        ]}
        """.trimIndent(),
    )
    private val issues = mutableListOf<String>()
    private val requested = mutableListOf<String>()

    private fun show(loader: SduiTabIconLoader?) {
        rule.setContent {
            SduiConfiguration(tabIconLoader = loader, issueReporter = { issues += "${it.code.rawValue}@${it.location}" }) {
                SduiTabHost(app) { _, _ -> }
            }
        }
        rule.waitForIdle()
    }

    /** 全部塗った 96px の絵（元の色は緑。描くと `tint` の赤になる）。 */
    private fun solid(): ImageBitmap = ImageBitmap(96, 96).also {
        Canvas(it).drawRect(Rect(0f, 0f, 96f, 96f), Paint().apply { color = Color.Green })
    }

    private fun count(match: (Int) -> Boolean): Int {
        val bitmap = rule.onRoot().captureToImage().asAndroidBitmap()
        val pixels = IntArray(bitmap.width * bitmap.height)
        bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
        return pixels.count(match)
    }

    private fun red() = count { it == 0xFFFF0000.toInt() }

    @Test
    fun drawsTheImageInTheTintColorAtTheIconSize() {
        show { url ->
            requested += url
            solid()
        }
        assertEquals(listOf("a", "a-on", "b"), requested.sorted())
        val side = with(rule.density) { 24 * density }
        // 選んだタブの絵だけが赤い（24dp の正方形。文字の画素が少し足される）。
        assertTrue("red ${red()}", red() >= side * side && red() < side * side * 1.5f)
        assertEquals(0, count { it == 0xFF00FF00.toInt() })
        assertEquals(emptyList<String>(), issues)
    }

    @Test
    fun aFailedImageKeepsTheNamedIconAndIsRetriedWhenTheTabChanges() {
        var broken = true
        show { url ->
            requested += url
            if (!broken) {
                solid()
            } else if (url == "b") {
                null
            } else {
                error("offline")
            }
        }
        assertEquals(3, requested.size)
        assertEquals(listOf("invalidApp@tabs.0.iconImage", "invalidApp@tabs.0.iconImage", "invalidApp@tabs.1.iconImage"), issues.sorted())
        val side = with(rule.density) { 24 * density }
        assertTrue("the named icon is drawn", red() > 0 && red() < side * side)
        // まだ取れないままタブを変えても、報告は増えない。
        rule.onNodeWithText("TabB").performClick()
        rule.waitForIdle()
        assertEquals(6, requested.size)
        assertEquals(3, issues.size)
        broken = false
        rule.onNodeWithText("TabA").performClick()
        rule.waitForIdle()
        assertEquals(9, requested.size)
        assertTrue(red() >= side * side)
        // 取れたものは、もう取りに行かない。
        rule.onNodeWithText("TabB").performClick()
        rule.waitForIdle()
        assertEquals(9, requested.size)
    }

    @Test
    fun withoutALoaderTheNamedIconIsDrawnAndReported() {
        show(null)
        assertEquals(listOf("invalidApp@tabs.0.iconImage", "invalidApp@tabs.0.iconImage", "invalidApp@tabs.1.iconImage"), issues.sorted())
        assertTrue(red() > 0)
    }

    /** アプリの `withTimeout` が切れたのも、取れなかったものとして報告し、タブが変わったら取り直す。 */
    @Test
    fun aTimedOutImageIsReportedAndRetried() {
        show { url ->
            requested += url
            withTimeout(0) { awaitCancellation() }
        }
        assertEquals(3, issues.size)
        assertEquals(3, requested.size)
        rule.onNodeWithText("TabB").performClick()
        rule.waitForIdle()
        assertEquals(6, requested.size)
        assertEquals(3, issues.size)
    }

    /** 取っている間にタブが変わり、その後で失敗したら、次の切り替えを待たずに取り直す（iOS と同じ）。 */
    @Test
    fun aFailureAfterTheTabChangedIsRetriedAtOnce() {
        val first = CompletableDeferred<ImageBitmap?>()
        show { url ->
            requested += url
            if (requested.size > 3) solid() else first.await()
        }
        assertEquals(3, requested.size)
        rule.onNodeWithText("TabB").performClick()
        rule.waitForIdle()
        assertEquals(3, requested.size)
        first.complete(null)
        rule.waitForIdle()
        assertEquals(6, requested.size)
    }
}
