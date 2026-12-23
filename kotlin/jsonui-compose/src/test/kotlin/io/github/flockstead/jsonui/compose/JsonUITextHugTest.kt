package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.junit4.createComposeRule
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

/**
 * 折り返した `text` の枠は、いちばん長い行の幅になる（SwiftUI の `Text` と同じ。仕様 12 節）。前の Compose は段落の幅
 * （親が許す幅いっぱい）を取り、背景を付けた吹き出しが広がり、`column` の `alignment: center` で真ん中に寄らなかった。
 * iOS は SwiftUI の `Text` の大きさのまま（`examples/ios/paint` の記録で、吹き出しの幅が行の幅になっている）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp-mdpi")
class JsonUITextHugTest {
    @get:Rule
    val rule = createComposeRule()

    /** 幅 200 の `column`（[alignment]）に、2 行目が 1 行目より長く、200 に届かない文字を置き、枠を返す（密度 1）。 */
    private fun frames(alignment: String, textProps: String = ""): Map<String, Rect> {
        val document = JsonUIDocument.parse(
            """
            {"version": 1,
             "body": {"type": "column", "id": "col", "props": {"width": 200, "alignment": "$alignment"}, "children": [
               {"type": "text", "id": "t", "props": {"text": "ab xxxxxxxxxxxxxxxxxxxx", "fontSize": 17, "background": "#FF0000"$textProps}}
             ]}}
            """,
        )
        val recorder = JsonUIFrameRecorder()
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f), LocalJsonUIFrameRecorder provides recorder) {
                Box(Modifier.size(400.dp, 400.dp)) { JsonUIView(document) }
            }
        }
        rule.waitForIdle()
        return recorder.frames
    }

    @Test
    fun aWrappedTextTakesItsLongestLine() {
        val frames = frames("start")
        val text = frames.getValue("t")
        val column = frames.getValue("col")
        assertTrue("折り返していない（高さ ${text.height}）", text.height > 30f)
        assertTrue("枠が段落の幅いっぱい（${text.width}）", text.width < column.width - 8f)
        assertEquals(column.left, text.left, 0.5f)
    }

    @Test
    fun aWrappedTextIsCenteredByItsColumn() {
        val frames = frames("center")
        val text = frames.getValue("t")
        val column = frames.getValue("col")
        assertTrue(text.width < column.width - 8f)
        assertEquals(column.center.x, text.center.x, 1f)
    }

    @Test
    fun aFillTextKeepsTheFullWidth() {
        val frames = frames("start", """, "width": "fill"""")
        assertEquals(frames.getValue("col").width, frames.getValue("t").width, 0.5f)
    }
}
