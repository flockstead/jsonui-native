package io.github.flockstead.sdui.compose

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.TouchInjectionScope
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 縦の `list` の `reorder`（仕様 14.1 節）。長押しして動かすと行が入れ替わり、離したときに 1 回だけ `bind` に書いて `onReorder` を走らせる。
 * 置く場所・速さの判定はコアの表（`lists/reorder.json`）で、ここは指の動きとのつなぎを見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiReorderTest {
    @get:Rule
    val rule = createComposeRule()

    private val issues = mutableListOf<SduiIssue>()

    /** 高さ 50 の行が並ぶ、高さ [height] の list。 */
    private fun show(count: Int = 5, height: Int = 400, items: String = "state.rows", extra: String = "", key: String = "\"key\": \"id\",", props: String = "", more: String = "") {
        val rows = (0 until count).joinToString(",") { """{"id": "${'a' + it}"}""" }
        val ids = (0 until count).joinToString("") { "§{state.rows[$it].id}" }
        val document = SduiDocument.parse(
            """
            {"state": {"rows": [$rows], "log": ""},
             "body": {"type": "column", "props": {"height": "fill", "width": "fill"}, "children": [
               {"type": "list", "id": "rows",
                "props": {"items": "§{$items}", $key $props "reorder": {"bind": "rows", "locale": "ja"}, "width": 320, "height": $height}, $more
                "onReorder": {"type": "setState", "path": "log", "value": "§{state.log}§{item.id}§{index};"},
                "template": {"type": "row", $extra "props": {"width": "fill", "height": 50},
                  "onTap": {"type": "setState", "path": "log", "value": "§{state.log + 'tap;'}"},
                  "children": [{"type": "text", "props": {"text": "行§{item.id}"}}]}},
               {"type": "text", "props": {"text": "log=§{state.log}"}},
               {"type": "text", "props": {"text": "order=$ids"}},
               {"type": "text", "onTap": {"type": "setState", "path": "rows", "value": [{"id": "z"}]}, "props": {"text": "入れ替える"}}
             ]}}
            """.trimIndent().replace('§', '$'),
        )
        rule.setContent { SduiConfiguration(issueReporter = { issues += it }) { SduiView(document) } }
        rule.waitForIdle()
    }

    private fun list() = rule.onNode(hasScrollToIndexAction())
    private fun log(text: String) = rule.onNodeWithText("log=$text").assertExists()
    private fun order(text: String) = rule.onNodeWithText("order=$text").assertExists()

    /** 行の上端（文字は行の中で 8 下がっている）。 */
    private fun top(id: String) = rule.onNodeWithText("行$id", useUnmergedTree = true).getUnclippedBoundsInRoot().top.value - 8f

    private fun TouchInjectionScope.grab(y: Int) {
        down(Offset(40f, y.dp.toPx()))
        advanceEventTime(viewConfiguration.longPressTimeoutMillis + 100)
        move()
    }

    private fun TouchInjectionScope.dragTo(y: Int, from: Int) {
        for (i in 1..10) moveTo(Offset(40f, (from + (y - from) * i / 10f).dp.toPx()))
    }

    @Test
    fun holdingAndDraggingWritesTheNewOrderOnce() {
        show()
        list().performTouchInput { grab(25) }
        rule.waitForIdle()
        list().performTouchInput { dragTo(125, 25) }
        rule.waitForIdle()
        // 動かしている間は、行が指に付き、ほかの行が場所を空ける。まだ書かない。
        assertEquals(100f, top("a"), 3f)
        assertEquals(0f, top("b"), 1f)
        assertEquals(50f, top("c"), 1f)
        order("abcde")
        list().performTouchInput { up() }
        rule.waitForIdle()
        order("bcade")
        // 行の onTap は走らない。onReorder では、動かした項目と新しい番号が読める。
        log("a2;")
        assertEquals(100f, top("a"), 1f)
        assertTrue(issues.toString(), issues.isEmpty())
    }

    @Test
    fun droppingAtTheSamePlaceWritesNothing() {
        show()
        list().performTouchInput { grab(75) }
        list().performTouchInput { dragTo(90, 75) }
        rule.waitForIdle()
        list().performTouchInput { up() }
        rule.waitForIdle()
        order("abcde")
        log("")
        assertEquals(50f, top("b"), 1f)
    }

    @Test
    fun aShortDragScrollsAndATapTaps() {
        show(count = 20)
        list().performTouchInput {
            down(Offset(40f, 300.dp.toPx()))
            dragTo(200, 300)
            up()
        }
        rule.waitForIdle()
        order("abcdefghijklmnopqrst")
        log("")
        list().performTouchInput { down(Offset(40f, 100.dp.toPx())); up() }
        rule.waitForIdle()
        log("tap;")
    }

    @Test
    fun holdingAtTheEdgeFlowsTheList() {
        show(count = 20, height = 300)
        rule.mainClock.autoAdvance = false
        list().performTouchInput { grab(25) }
        rule.mainClock.advanceTimeBy(100)
        list().performTouchInput { dragTo(298, 25) }
        rule.mainClock.advanceTimeBy(4000)
        // 端にいる間に、並びの最後まで流れる。
        rule.onNodeWithText("行t", useUnmergedTree = true).assertExists()
        list().performTouchInput { up() }
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
        order("bcdefghijklmnopqrsta")
        log("a19;")
    }

    @Test
    fun aChangeWhileHoldingCancels() {
        show()
        list().performTouchInput { grab(25) }
        list().performTouchInput { dragTo(125, 25) }
        rule.waitForIdle()
        rule.onNodeWithText("入れ替える").performSemanticsAction(SemanticsActions.OnClick)
        rule.waitForIdle()
        list().performTouchInput { up() }
        rule.waitForIdle()
        // 届いた並びが勝ち、何も書かない。
        order("z")
        assertEquals(0f, top("z"), 1f)
        log("")
    }

    @Test
    fun aFilteredViewIsNotPickedUp() {
        show(items = "filter(state.rows, 'id', 'a')")
        list().performTouchInput { grab(25) }
        list().performTouchInput { dragTo(125, 25); up() }
        rule.waitForIdle()
        order("abcde")
        assertEquals(listOf("body.children.0.props.reorder.bind"), issues.map { it.location })
    }

    @Test
    fun accessibilityActionsMoveTheRow() {
        show(extra = """"swipeActions": {"trailing": [{"label": "削除", "onTap": {"type": "setState", "path": "log", "value": "del"}}]},""")
        fun actions(id: String) =
            rule.onNode(hasText("行$id") and SemanticsMatcher.keyIsDefined(SemanticsActions.CustomActions)).fetchSemanticsNode().config[SemanticsActions.CustomActions]
        assertEquals(listOf("下へ移動", "削除"), actions("a").map { it.label })
        assertEquals(listOf("上へ移動", "下へ移動", "削除"), actions("c").map { it.label })
        assertEquals(listOf("上へ移動", "削除"), actions("e").map { it.label })
        rule.runOnIdle { actions("c")[0].action() }
        rule.waitForIdle()
        order("acbde")
        log("c1;")
    }

    /** つかんで端まで動かし、[time] ミリ秒流してから離す。 */
    private fun flow(from: Int, to: Int, time: Long) {
        rule.mainClock.autoAdvance = false
        list().performTouchInput { grab(from) }
        rule.mainClock.advanceTimeBy(100)
        list().performTouchInput { dragTo(to, from) }
        rule.mainClock.advanceTimeBy(time)
        list().performTouchInput { up() }
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
    }

    @Test
    fun aBottomAnchoredListStaysWhereTheRowWasDropped() {
        show(count = 20, height = 300, props = """"anchor": "bottom",""")
        rule.onNodeWithText("行t", useUnmergedTree = true).assertExists()
        flow(from = 275, to = 2, time = 4000)
        order("tabcdefghijklmnopqrs")
        // 下端へ飛ばず、置いた行が見えたまま。
        assertEquals(0f, top("t"), 1f)
    }

    @Test
    fun droppingWithoutAKeySettlesTheMovedRow() {
        show(key = "")
        rule.mainClock.autoAdvance = false
        list().performTouchInput { grab(25) }
        rule.mainClock.advanceTimeBy(100)
        list().performTouchInput { dragTo(135, 25) }
        rule.mainClock.advanceTimeBy(1000)
        list().performTouchInput { up() }
        // 置いた行だけが戻り、ほかの行は動かない。
        repeat(30) {
            rule.mainClock.advanceTimeByFrame()
            assertEquals(0f, top("b"), 1f)
            assertEquals(50f, top("c"), 1f)
            assertEquals(105f, top("a"), 6f)
        }
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
        assertEquals(100f, top("a"), 1f)
        order("bcade")
        log("a2;")
    }

    @Test
    fun aHeaderIsNotARowAndRowsBelowItMove() {
        show(items = "filter(state.rows, 'id', 'a')", more = """"header": {"type": "text", "props": {"text": "頭", "height": 60}},""")
        list().performTouchInput { grab(20) }
        list().performTouchInput { up() }
        rule.waitForIdle()
        assertTrue(issues.toString(), issues.isEmpty())
    }

    @Test
    fun aRowPushedOutOfViewStillFollowsTheFinger() {
        show(count = 30, height = 300, more = """"header": {"type": "text", "props": {"text": "頭", "height": 60}},""")
        list().performTouchInput { grab(85) }
        list().performTouchInput { dragTo(100, 85) }
        rule.waitForIdle()
        // 一度に大きく動いて、つかんだ行が見えない所へ出る。
        rule.runOnIdle { }
        list().performSemanticsAction(SemanticsActions.ScrollToIndex) { it(15) }
        rule.waitForIdle()
        list().performTouchInput { up() }
        rule.waitForIdle()
        val at = top("a")
        assertTrue("指の所にない: $at", at in 25f..125f)
    }
}
