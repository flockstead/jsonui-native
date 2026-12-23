package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** はみ出し（仕様 13 節）のうち、共有のレイアウトの表に書けないもの（右から左の向き・端末の画素の上限・切り抜き）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w480dp-h800dp-mdpi")
class JsonUIOverflowTest {
    @get:Rule
    val rule = createComposeRule()

    private fun document(text: String): JsonUIDocument = JsonUIDocument.parse(text)

    private fun column(alignment: String): JsonUIDocument = document(
        """
        {"version": 1, "body": {"type": "column", "id": "root", "props": {"width": "fill", "height": "fill"}, "children": [
          {"type": "column", "id": "c", "props": {"width": 100, "alignment": "$alignment"}, "children": [
            {"type": "stack", "id": "big", "props": {"width": 200, "height": 20}}
          ]}
        ]}}
        """,
    )

    /** 右から左では、start は右の端に揃えて左へ、end は左の端に揃えて右へはみ出す（左右を入れ替えた位置）。 */
    @Test
    fun rightToLeftMirrorsTheOverflow() {
        val start = JsonUIFrameRecorder()
        val end = JsonUIFrameRecorder()
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f), LocalLayoutDirection provides LayoutDirection.Rtl) {
                Box(Modifier.size(320.dp, 480.dp)) {
                    CompositionLocalProvider(LocalJsonUIFrameRecorder provides start) { JsonUIView(column("start")) }
                }
                Box(Modifier.size(320.dp, 480.dp)) {
                    CompositionLocalProvider(LocalJsonUIFrameRecorder provides end) { JsonUIView(column("end")) }
                }
            }
        }
        rule.waitForIdle()
        for ((recorder, expected) in listOf(start to 120f, end to 220f)) {
            val root = recorder.frames.getValue("root")
            val c = recorder.frames.getValue("c")
            val big = recorder.frames.getValue("big")
            // 枠は右の端（320 - 100）。
            assertEquals(220f, c.left - root.left, 0.5f)
            assertEquals(expected, big.left - root.left, 0.5f)
            assertEquals(200f, big.width, 0.5f)
        }
    }

    /**
     * `fill` の column（大きさで止まる並べるもの。#99）でも、右から左では start のはみ出しが左へ出る（右の端をそろえる）。
     * Swift の `JsonUILayoutTests.testOverflowFollowsTheRightToLeftLayout` と同じ形（#101）。
     */
    @Test
    fun rightToLeftOverflowOfAFillColumn() {
        val recorder = JsonUIFrameRecorder()
        rule.setContent {
            CompositionLocalProvider(
                LocalDensity provides Density(1f),
                LocalLayoutDirection provides LayoutDirection.Rtl,
                LocalJsonUIFrameRecorder provides recorder,
            ) {
                Box(Modifier.size(320.dp, 480.dp)) {
                    JsonUIView(
                        document(
                            """
                            {"version": 1, "body": {"type": "column", "id": "root", "props": {"width": "fill", "height": "fill"}, "children": [
                              {"type": "stack", "id": "big", "props": {"width": 500, "height": 20}},
                              {"type": "stack", "id": "small", "props": {"width": 50, "height": 20}}
                            ]}}
                            """,
                        ),
                    )
                }
            }
        }
        rule.waitForIdle()
        val root = recorder.frames.getValue("root")
        val big = recorder.frames.getValue("big")
        val small = recorder.frames.getValue("small")
        assertEquals(320f, big.right - root.left, 0.5f)
        assertEquals(-180f, big.left - root.left, 0.5f)
        assertEquals(320f, small.right - root.left, 0.5f)
    }

    /** 縦横とも上限（10000）の固定の大きさを、密度の高い端末で親より大きく描いても落ちない（Constraints で表せる大きさに抑える）。 */
    @Test
    fun largestFixedSizeDoesNotCrashOnDenseScreens() {
        val recorder = JsonUIFrameRecorder()
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(4f), LocalJsonUIFrameRecorder provides recorder) {
                Box(Modifier.size(100.dp, 100.dp)) {
                    JsonUIView(
                        document(
                            """
                            {"version": 1, "body": {"type": "stack", "id": "root", "props": {"width": 50, "height": 50, "alignment": "center"}, "children": [
                              {"type": "stack", "id": "big", "props": {"width": 10000, "height": 10000}}
                            ]}}
                            """,
                        ),
                    )
                }
            }
        }
        rule.waitForIdle()
        val big = recorder.frames.getValue("big")
        assertEquals(MAX_CONSTRAINT_PX.toFloat(), big.width, 0.5f)
        assertEquals(MAX_CONSTRAINT_PX.toFloat(), big.height, 0.5f)
    }

    /**
     * `scroll` の枠より高い子は、高さを保ったまま枠の下の端で切られる（仕様 13 節）。horizontalScroll は交わる向き（縦）を
     * 影のために 30dp 広げて切るだけなので、その内側（枠の下 15dp）で確かめる。
     */
    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun scrollClipsChildrenTallerThanItsFrame() {
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f)) {
                Box(Modifier.size(100.dp, 100.dp)) {
                    JsonUIView(
                        document(
                            """
                            {"version": 1, "body": {"type": "column", "id": "root", "props": {"width": "fill", "height": "fill", "background": "#0000FF"}, "children": [
                              {"type": "scroll", "id": "h", "props": {"axis": "horizontal", "width": "fill", "height": 40}, "children": [
                                {"type": "stack", "id": "tall", "props": {"width": 50, "height": 90, "background": "#FF0000"}}
                              ]}
                            ]}}
                            """,
                        ),
                    )
                }
            }
        }
        rule.waitForIdle()
        val image = rule.onRoot().captureToImage().asAndroidBitmap()
        // 枠の中は子の色、枠の下（子の高さの内側）は親の色。
        assertEquals(0xFFFF0000.toInt(), image.getPixel(10, 39))
        assertEquals(0xFF0000FF.toInt(), image.getPixel(10, 40))
        assertEquals(0xFF0000FF.toInt(), image.getPixel(10, 55))
    }
}
