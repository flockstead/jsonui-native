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
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Canvas で描く部品（`chart`・`barcode`・`qrCode`）を共通のスタイル（`width`・`height`・`aspectRatio`）で大きくしたとき、
 * 絵が枠いっぱいに広がって描かれること。スタイルの大きさの枠は中身の最小の制約をゆるめる（`wrapContentSize`）ので、Canvas が
 * 広がらないと高さか幅が 0 になり、外枠（描画の記録・配置の検査が見るもの）は正しいまま何も描かれない（#1691。`confetti` の同じ崩れは
 * [JsonUIConfettiTest]）。ここでは絵の中の画素を読み、枠の下の端の帯に色があるかを見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class JsonUICanvasFillTest {
    @get:Rule
    val rule = createComposeRule()

    /** [node] を白い地に置き、枠（id `c`）の下の 4 分の 1 の帯で白でない画素の数を返す。 */
    private fun paintedNearBottom(node: String): Int {
        val document = JsonUIDocument.parse(
            """
            {"version": 1, "body": {"type": "column", "id": "root", "props": {"width": "fill", "height": "fill", "background": "#FFFFFF"}, "children": [$node]}}
            """,
        )
        val recorder = JsonUIFrameRecorder()
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f), LocalJsonUIFrameRecorder provides recorder) {
                Box(Modifier.size(400.dp, 600.dp)) { JsonUIView(document) }
            }
        }
        rule.waitForIdle()
        val frame = recorder.frames.getValue("c")
        assertTrue("枠の大きさ $frame", frame.width > 0f && frame.height > 0f)
        val image = rule.onRoot().captureToImage().asAndroidBitmap()
        val top = (frame.top + frame.height * 0.75f).toInt()
        val bottom = minOf((frame.top + frame.height).toInt(), image.height)
        val left = frame.left.toInt().coerceAtLeast(0)
        val right = minOf((frame.left + frame.width).toInt(), image.width)
        var painted = 0
        for (y in top until bottom) {
            for (x in left until right) {
                if (image.getPixel(x, y) != 0xFFFFFFFF.toInt()) painted++
            }
        }
        return painted
    }

    private val items = """[{"m": "a", "v": 3}, {"m": "b", "v": 5}, {"m": "c", "v": 4}]"""

    /** 高さ 360 の棒グラフは、既定の 200 でなく 360 まで描く（棒と軸が枠の下の端にある）。 */
    @Test
    fun aBarChartSizedByHeightFillsTheFrame() {
        val node = """{"type": "chart", "id": "c", "props": {"items": $items, "label": "m", "series": [{"value": "v"}], "width": "fill", "height": 360}}"""
        assertTrue(paintedNearBottom(node) > 0)
    }

    /** 幅と aspectRatio で決めた円グラフも、高さの向きに広げて描く。 */
    @Test
    fun aPieChartSizedByAspectRatioFillsTheFrame() {
        val node = """{"type": "chart", "id": "c", "props": {"variant": "pie", "items": $items, "label": "m", "series": [{"value": "v"}], "width": 300, "aspectRatio": 1}}"""
        assertTrue(paintedNearBottom(node) > 0)
    }

    @Test
    fun aBarcodeSizedByWidthAndHeightFillsTheFrame() {
        val node = """{"type": "barcode", "id": "c", "props": {"value": "MEMBER-0042", "width": 300, "height": 160}}"""
        assertTrue(paintedNearBottom(node) > 0)
    }

    /** 高さだけ書いたバーコードは、幅は既定のまま高さの向きに広げて描く。 */
    @Test
    fun aBarcodeSizedByHeightOnlyFillsTheFrame() {
        val node = """{"type": "barcode", "id": "c", "props": {"value": "4901234567894", "height": 160}}"""
        assertTrue(paintedNearBottom(node) > 0)
    }

    @Test
    fun aBarcodeSizedByWidthAndAspectRatioFillsTheFrame() {
        val node = """{"type": "barcode", "id": "c", "props": {"value": "MEMBER-0042", "width": 300, "aspectRatio": 3}}"""
        assertTrue(paintedNearBottom(node) > 0)
    }

    @Test
    fun aQRCodeSizedByHeightFillsTheFrame() {
        val node = """{"type": "qrCode", "id": "c", "props": {"value": "https://example.com", "height": 220}}"""
        assertTrue(paintedNearBottom(node) > 0)
    }
}
