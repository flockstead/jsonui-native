package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `calendar` の `labels` の文字は端末の文字の大きさに合わせて大きくなり、日の丸と重ならないように、その分だけ升が高くなる
 * （仕様 13.1 節）。iOS の同じ確かめは `CalendarLabelTests`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w800dp-h800dp-mdpi")
class SduiCalendarLabelTest {
    @get:Rule
    val rule = createComposeRule()

    /** 文字の大きさ 1・2 倍で描いた、2026 年 12 月（5 週）の calendar の高さ。 */
    private fun heights(labels: String): List<Int> {
        val document = SduiDocument.parse(
            """
            {"version": 1, "state": {"v": "2026-12-05"},
             "body": {"type": "column", "children": [
               {"type": "calendar", "id": "c", "props": {"bind": "v", "today": "2026-12-01", "labels": $labels}}
             ]}}
            """,
        )
        val recorders = listOf(1f, 2f).associateWith { SduiFrameRecorder() }
        rule.setContent {
            Row {
                recorders.forEach { (scale, recorder) ->
                    CompositionLocalProvider(LocalDensity provides Density(1f, fontScale = scale), LocalSduiFrameRecorder provides recorder) {
                        SduiView(document, Modifier.width(350.dp))
                    }
                }
            }
        }
        rule.waitForIdle()
        return recorders.values.map { it.frames.getValue("c").height.toInt() }
    }

    @Test
    fun labelRowGrowsWithTheTextSize() {
        // 升は 40 の丸＋札の行（12sp と上下の 2）。56 → 68 が 5 週分。
        val (normal, large) = heights("""{"2026-12-05": "¥12,800"}""")
        assertEquals(5 * 12, large - normal)
    }

    @Test
    fun withoutLabelsTheCellsKeepTheirHeight() {
        val (normal, large) = heights("{}")
        assertEquals(normal, large)
    }
}
