package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 大きさの決まった絵（`icon` の `size`、`progress` のバーの高さ 4・円の 40×40）は、`aspectRatio` の枠の中でも大きさを変えず、
 * 枠の左上に置く（仕様 13 節。`width`・`height` の枠と同じ。SwiftUI は比の枠の中で中身を左上に置く）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIDrawnSizeInFrameTest {
    @get:Rule
    val rule = createComposeRule()

    private fun show(child: String) {
        val document = JsonUIDocument.parse(
            """{"version": 1, "body": {"type": "column", "props": {"width": 200}, "children": [$child]}}""",
        )
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f)) {
                Box(Modifier.size(320.dp, 480.dp)) { JsonUIView(document) }
            }
        }
        rule.waitForIdle()
    }

    private fun progressBounds(): Rect =
        rule.onNode(SemanticsMatcher.keyIsDefined(SemanticsProperties.ProgressBarRangeInfo), useUnmergedTree = true).getBoundsInRoot().let {
            Rect(it.left.value, it.top.value, it.right.value, it.bottom.value)
        }

    private fun assertRect(expected: Rect, actual: Rect) {
        assertEquals("left", expected.left, actual.left, 0.5f)
        assertEquals("top", expected.top, actual.top, 0.5f)
        assertEquals("right", expected.right, actual.right, 0.5f)
        assertEquals("bottom", expected.bottom, actual.bottom, 0.5f)
    }

    @Test
    fun anIconInAnAspectRatioFrameKeepsItsSizeAtTheTopStart() {
        show("""{"type": "icon", "props": {"name": "heart", "alt": "お気に入り", "aspectRatio": 1}}""")
        val bounds = rule.onNodeWithContentDescription("お気に入り", useUnmergedTree = true).getBoundsInRoot()
        assertRect(Rect(0f, 0f, 24f, 24f), Rect(bounds.left.value, bounds.top.value, bounds.right.value, bounds.bottom.value))
    }

    @Test
    fun anIconInAWidthFrameKeepsItsSizeAtTheTopStart() {
        show("""{"type": "icon", "props": {"name": "heart", "alt": "お気に入り", "width": 120, "height": 80}}""")
        val bounds = rule.onNodeWithContentDescription("お気に入り", useUnmergedTree = true).getBoundsInRoot()
        assertRect(Rect(0f, 0f, 24f, 24f), Rect(bounds.left.value, bounds.top.value, bounds.right.value, bounds.bottom.value))
    }

    @Test
    fun aProgressBarInAnAspectRatioFrameStaysFourHighAtTheTop() {
        show("""{"type": "progress", "props": {"value": 0.5, "aspectRatio": 2}}""")
        assertRect(Rect(0f, 0f, 200f, 4f), progressBounds())
    }

    @Test
    fun aProgressCircleInAnAspectRatioFrameStaysFortyAtTheTopStart() {
        show("""{"type": "progress", "props": {"value": 0.5, "shape": "circle", "aspectRatio": 1}}""")
        assertRect(Rect(0f, 0f, 40f, 40f), progressBounds())
    }

    /** 枠（押す範囲・背景）は比の枠のまま（中の絵だけを左上に置く）。 */
    @Test
    fun theFrameItselfStillTakesTheAspectRatio() {
        val recorder = JsonUIFrameRecorder()
        val document = JsonUIDocument.parse(
            """{"version": 1, "body": {"type": "column", "props": {"width": 200}, "children": [{"type": "icon", "id": "i", "props": {"name": "heart", "aspectRatio": 2}}]}}""",
        )
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f), LocalJsonUIFrameRecorder provides recorder) {
                Box(Modifier.size(320.dp, 480.dp)) { JsonUIView(document) }
            }
        }
        rule.waitForIdle()
        val frame = recorder.frames.getValue("i")
        assertEquals(200f, frame.width, 0.5f)
        assertEquals(100f, frame.height, 0.5f)
    }
}
