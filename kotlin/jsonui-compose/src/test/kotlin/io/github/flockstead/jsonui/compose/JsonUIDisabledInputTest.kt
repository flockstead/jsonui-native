package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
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
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 使えない入力（仕様 13.1 節）は、ノードの背景・枠線・`padding` を含めて全体を不透明度 0.4 で描く（`button` と同じ）。
 * 前は `slider`・`calendar` だけが中身だけを薄くし、ノードの背景は濃いままだった（ほかの入力は背景も薄くしていた）。
 * iOS の同じ確かめは `DisabledInputTests`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w480dp-h800dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class JsonUIDisabledInputTest {
    @get:Rule
    val rule = createComposeRule()

    /** [type] と [props] の入力を [disabled] で作る（赤い背景・`padding` 20、白い地）。 */
    private fun document(type: String, props: String, disabled: Boolean): JsonUIDocument = JsonUIDocument.parse(
        """
        {"version": 1, "state": {"v": null},
         "body": {"type": "column", "props": {"width": "fill", "height": "fill", "background": "#FFFFFF"}, "children": [
           {"type": "$type", "id": "input",
            "props": {$props, "bind": "v", "disabled": $disabled, "width": "fill", "background": "#FF0000", "padding": 20}}
         ]}}
        """,
    )

    /**
     * 使える入力と使えない入力を横に並べて描き（1 つのテストで描けるのは 1 回だけ）、それぞれの枠の左上から 5 の所
     * （背景だけの所）の色を返す。
     */
    private fun backgroundPixels(type: String, props: String): Pair<Int, Int> {
        val enabled = JsonUIFrameRecorder()
        val disabled = JsonUIFrameRecorder()
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f)) {
                Row {
                    Box(Modifier.size(220.dp, 400.dp)) {
                        CompositionLocalProvider(LocalJsonUIFrameRecorder provides enabled) { JsonUIView(document(type, props, false)) }
                    }
                    Box(Modifier.size(220.dp, 400.dp)) {
                        CompositionLocalProvider(LocalJsonUIFrameRecorder provides disabled) { JsonUIView(document(type, props, true)) }
                    }
                }
            }
        }
        rule.waitForIdle()
        val image = rule.onRoot().captureToImage().asAndroidBitmap()

        // 外枠は根の座標（2 つ目は 220 右）。
        fun pixel(recorder: JsonUIFrameRecorder): Int {
            val frame = recorder.frames.getValue("input")
            return image.getPixel((frame.left + 5).toInt(), (frame.top + 5).toInt())
        }
        return pixel(enabled) to pixel(disabled)
    }

    private fun assertColor(expected: Int, actual: Int, name: String) {
        // 赤・緑・青のそれぞれを 3 まで許す（丸め）。
        for (shift in listOf(16, 8, 0)) {
            val e = expected shr shift and 0xFF
            val a = actual shr shift and 0xFF
            assertEquals("$name の色（${Integer.toHexString(actual)}）", e.toFloat(), a.toFloat(), 3f)
        }
    }

    private fun check(name: String, type: String, props: String) {
        // 使えるときは赤のまま、使えないときは白の上に 0.4 の赤（#FF9999）。
        val (enabled, disabled) = backgroundPixels(type, props)
        assertColor(0xFF0000, enabled, "$name（使える）")
        assertColor(0xFF9999, disabled, "$name（使えない）")
    }

    @Test
    fun aDisabledSliderDimsItsBackground() = check("slider", "slider", """"min": 0, "max": 10""")

    @Test
    fun aDisabledRangeSliderDimsItsBackground() = check("範囲の slider", "slider", """"min": 0, "max": 10, "range": true""")

    @Test
    fun aDisabledCalendarDimsItsBackground() = check("calendar", "calendar", """"locale": "ja"""")

    @Test
    fun aDisabledPickerDimsItsBackground() = check("picker", "picker", """"options": [{"value": "a", "label": "A"}]""")

    @Test
    fun aDisabledDatePickerDimsItsBackground() = check("datePicker", "datePicker", """"placeholder": "日付"""")

    @Test
    fun aDisabledSwitchDimsItsBackground() = check("toggle", "toggle", """"label": "通知"""")

    @Test
    fun aDisabledCheckboxDimsItsBackground() = check("checkbox", "toggle", """"label": "同意する", "variant": "checkbox"""")
}
