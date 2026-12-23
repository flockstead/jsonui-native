package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Density
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `animation` のある枠の `width` を指定なしと数の間で変えると、今の大きさから新しい大きさへ動かす（仕様 12 節。iOS は SwiftUI の
 * frame の動きで同じ。前の Android は数から数のときだけ動かし、指定なしから数へはすぐ切り替えていた）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp-mdpi")
class JsonUISizeKindAnimationTest {
    @get:Rule
    val rule = createComposeRule()

    /** 最後に計った幅の移り変わり（失敗の説明に出す）。 */
    private var trace = ""

    /**
     * 中身の幅 100 の `stack` の `width` を、[from]（幅 [start]）から [to] へ変える（1 秒・`linear`）。半分の時点の幅と、終わった後の幅を返す。
     * 密度 1 なので px = dp。
     */
    private fun widths(from: String, to: String, start: Float): Pair<Float, Float> {
        val document = JsonUIDocument.parse(
            """
            {"version": 1, "state": {"on": false},
             "body": {"type": "column", "props": {"width": "fill"}, "children": [
               {"type": "stack", "id": "box", "props": {"width": "${'$'}{state.on ? $to : $from}", "background": "#EEEEEE",
                 "animation": {"duration": 1000, "curve": "linear"}},
                "children": [{"type": "column", "props": {"width": 100, "height": 40}}]},
               {"type": "button", "props": {"title": "切り替える"}, "onTap": {"type": "setState", "path": "on", "value": true}},
               {"type": "text", "props": {"text": "on=${'$'}{state.on}"}}
             ]}}
            """,
        )
        val recorder = JsonUILayoutRecorder()
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f), LocalJsonUILayoutRecorder provides recorder) {
                JsonUIView(document)
            }
        }
        rule.waitForIdle()
        fun width() = recorder.frames.first { it.id == "box" }.bounds.width
        assertEquals("動かす前", start, width(), 1f)
        rule.mainClock.autoAdvance = false
        rule.onNodeWithText("切り替える").performClick()
        // 押した結果（state の書き込み）が描かれるまで 1 コマずつ進め（上限つき。アクションの列はメインの Looper で走る）、
        // そこから動きの半分まで進める。
        var frames = 0
        while (rule.onAllNodesWithText("on=true").fetchSemanticsNodes().isEmpty() && frames < 30) {
            rule.mainClock.advanceTimeByFrame()
            rule.waitForIdle()
            frames++
        }
        // 半分（500ms）までコマごとの幅を残し、合わないときに失敗の説明に出す。
        val steps = mutableListOf(width())
        repeat(31) {
            rule.mainClock.advanceTimeByFrame()
            steps += width()
        }
        val middle = width()
        trace = "押してから $frames コマで state が描かれ、その後のコマごとの幅: $steps"
        rule.mainClock.autoAdvance = true
        rule.mainClock.advanceTimeBy(1000)
        rule.waitForIdle()
        return middle to width()
    }

    @Test
    fun widthFromUnspecifiedToANumberGrowsFromTheCurrentSize() {
        val (middle, end) = widths("null", "300", start = 100f)
        assertEquals("半分の時点で 100 と 300 の間の真ん中あたり（$trace）", 200f, middle, 25f)
        assertEquals(300f, end, 1f)
    }

    @Test
    fun widthFromANumberToUnspecifiedShrinksFromTheCurrentSize() {
        val (middle, end) = widths("300", "null", start = 300f)
        assertEquals("半分の時点で 300 と 100 の間の真ん中あたり（$trace）", 200f, middle, 25f)
        assertEquals(100f, end, 1f)
    }

    @Test
    fun widthFromFillToANumberShrinksFromTheCurrentSize() {
        val (middle, end) = widths("'fill'", "100", start = 400f)
        assertEquals("半分の時点で 400 と 100 の間の真ん中あたり（$trace）", 250f, middle, 25f)
        assertEquals(100f, end, 1f)
    }
}
