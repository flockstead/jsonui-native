package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * `confetti` の大きさ（仕様 13 節）。大きさは `width`・`height`・`aspectRatio` で決める（SwiftUI と同じ）。外枠は共有のレイアウトの表で
 * 比べるので、ここでは枠の中に片を描くこと（中の絵が枠いっぱいに広がること）を見る。UI のテストは無限の動きを止めるので、
 * 舞い上がった一コマ（`Confetti.STILL_MILLISECONDS`）で描く。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class JsonUIConfettiTest {
    @get:Rule
    val rule = createComposeRule()

    /** [size] の props の `confetti` を白い地に置き、左上 200×200 の中で白でない画素の数を返す。 */
    private fun paintedPixels(size: String): Int {
        val document = JsonUIDocument.parse(
            """
            {"version": 1, "body": {"type": "column", "id": "root", "props": {"width": "fill", "height": "fill", "background": "#FFFFFF"}, "children": [
              {"type": "confetti", "id": "c", "props": {$size, "count": 300, "seed": 7, "colors": ["#FF0000"]}}
            ]}}
            """,
        )
        val recorder = JsonUIFrameRecorder()
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f), LocalJsonUIFrameRecorder provides recorder) {
                Box(Modifier.size(320.dp, 480.dp)) { JsonUIView(document) }
            }
        }
        rule.waitForIdle()
        // 外枠は 200×200（書き方によらない）。
        val frame = recorder.frames.getValue("c")
        assertEquals(200f, frame.width, 0.5f)
        assertEquals(200f, frame.height, 0.5f)
        val image = rule.onRoot().captureToImage().asAndroidBitmap()
        var painted = 0
        for (y in 0 until 200) {
            for (x in 0 until 200) {
                if (image.getPixel(x, y) != 0xFFFFFFFF.toInt()) painted++
            }
        }
        return painted
    }

    @Test
    fun aConfettiSizedByWidthAndHeightPaints() {
        assertTrue(paintedPixels(""""width": 200, "height": 200""") > 0)
    }

    /** 幅と `aspectRatio` だけでも、高さの向きに絵を広げて片を描く（高さ 0 の絵にして何も描かない、にならない）。 */
    @Test
    fun aConfettiSizedByWidthAndAspectRatioPaints() {
        assertTrue(paintedPixels(""""width": 200, "aspectRatio": 1""") > 0)
    }

    /** 高さと `aspectRatio` だけでも、幅の向きに絵を広げて片を描く。 */
    @Test
    fun aConfettiSizedByHeightAndAspectRatioPaints() {
        assertTrue(paintedPixels(""""height": 200, "aspectRatio": 1""") > 0)
    }
}
