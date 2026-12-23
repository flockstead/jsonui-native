package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.DpRect
import androidx.compose.ui.unit.LayoutDirection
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
 * 押しても周りの部品の位置が変わらないこと、スイッチが潰れないことを、描いた枠で確かめる（#237）。
 * どれも 2026-11-23 に実機で見つかり、CI が緑のまま通っていたもの（#232・#236）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class JsonUIStableLayoutTest {
    @get:Rule
    val rule = createComposeRule()

    private val switch = SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Switch)

    private fun SemanticsNodeInteraction.bounds(): DpRect = getUnclippedBoundsInRoot()

    /**
     * `row` の取り分が、スイッチの幅と文字との間隔（52 + 8 = 60dp）より 1 少ない・ちょうど・1 多いとき。
     * 足りなければスイッチの幅（60dp）を保って先頭側へはみ出し、足りれば取り分いっぱいに広がる。右端はいつも取り分の右端。
     */
    @Test
    fun aToggleKeepsTheSwitchWidthAroundTheBoundary() {
        val document = JsonUIDocument.parse(
            """{"state": {"on": false}, "body": {"type": "row", "props": {"width": "fill"}, "children": [
              {"type": "toggle", "props": {"label": "", "bind": "on"}}
            ]}}""",
        )
        for (share in listOf(59, 60, 61)) {
            val rect = renderToggle(document, share)
            val expectedWidth = maxOf(share, 60)
            assertEquals("取り分 ${share}dp の幅", expectedWidth.toFloat(), (rect.right - rect.left).value, 0.5f)
            assertEquals("取り分 ${share}dp の右端", share.toFloat(), rect.right.value, 0.5f)
            assertEquals("取り分 ${share}dp の左端（はみ出しは先頭側）", (share - expectedWidth).toFloat(), rect.left.value, 0.5f)
        }
    }

    /**
     * 右から左の言語では、末尾は左端。取り分が足りなければスイッチの幅を保って先頭側（右）へはみ出す
     * （iOS は `AccessibilityFrameTests.testToggleKeepsItsMinimumWidthInANarrowShareRightToLeft`。#234）。
     */
    @Test
    fun aToggleKeepsTheSwitchWidthRightToLeft() {
        val document = JsonUIDocument.parse(
            """{"state": {"on": false}, "body": {"type": "row", "props": {"width": "fill"}, "children": [
              {"type": "toggle", "props": {"label": "", "bind": "on"}}
            ]}}""",
        )
        rule.setContent {
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                Box(Modifier.width(share.intValue.dp)) { JsonUIView(document) }
            }
        }
        for (width in listOf(59, 60, 61)) {
            share.intValue = width
            rule.waitForIdle()
            val rect = rule.onNode(switch).bounds()
            val expectedWidth = maxOf(width, 60)
            assertEquals("取り分 ${width}dp の幅", expectedWidth.toFloat(), (rect.right - rect.left).value, 0.5f)
            assertEquals("取り分 ${width}dp の左端（末尾）", 0f, rect.left.value, 0.5f)
            assertEquals("取り分 ${width}dp の右端（はみ出しは先頭側）", expectedWidth.toFloat(), rect.right.value, 0.5f)
        }
    }

    /** 文字の無い `row` に、`spacer` とスイッチを並べても潰れない（見本の設定の画面の形）。 */
    @Test
    fun aToggleNextToASpacerIsNotSquashed() {
        rule.setContent {
            Box(Modifier.width(320.dp)) {
                JsonUIView(
                    JsonUIDocument.parse(
                        """{"state": {"on": true}, "body": {"type": "row", "props": {"width": "fill"}, "children": [
                          {"type": "text", "props": {"text": "通知"}},
                          {"type": "spacer"},
                          {"type": "toggle", "props": {"label": "", "bind": "on"}}
                        ]}}""",
                    ),
                )
            }
        }
        val rect = rule.onNode(switch).bounds()
        assertEquals(320f, rect.right.value, 0.5f)
        assertTrue("スイッチが潰れた: $rect", (rect.right - rect.left).value >= 60f - 0.5f)
    }

    /** スイッチを押しても、スイッチ自身と下の部品の位置は変わらない。 */
    @Test
    fun switchingDoesNotMoveNeighbours() {
        rule.setContent {
            JsonUIView(
                JsonUIDocument.parse(
                    """{"state": {"on": false}, "body": {"type": "column", "children": [
                      {"type": "toggle", "props": {"label": "通知を受け取る", "bind": "on"}},
                      {"type": "text", "props": {"text": "below"}}
                    ]}}""",
                ),
            )
        }
        val toggleBefore = rule.onNode(switch).bounds()
        val belowBefore = rule.onNodeWithText("below").bounds()
        rule.onNode(switch).performClick()
        rule.waitForIdle()
        assertEquals(toggleBefore, rule.onNode(switch).bounds())
        assertEquals(belowBefore, rule.onNodeWithText("below").bounds())
    }

    /**
     * 押すと絵を入れ替えるアイコン（いいねの `heart` → `heart.fill`。出すほうは `transition: scale`）を押しても、
     * 隣の数・下の部品は、アニメーションの途中も終わった後も動かない（#232 で、出し入れの間に下の要素がずれた）。
     */
    @Test
    fun swappingAnIconDoesNotMoveNeighboursEvenWhileAnimating() {
        rule.setContent {
            JsonUIView(
                JsonUIDocument.parse(
                    """{"state": {"liked": false}, "body": {"type": "column", "children": [
                      {"type": "row", "props": {"spacing": 4, "alignment": "center"},
                       "onTap": {"type": "setState", "path": "liked", "value": "${'$'}{!state.liked}"},
                       "children": [
                        {"type": "stack", "props": {"alignment": "center"}, "children": [
                          {"type": "icon", "props": {"name": "heart", "size": 18}, "visible": "${'$'}{!state.liked}"},
                          {"type": "icon", "props": {"name": "heart.fill", "size": 18}, "visible": "${'$'}{state.liked}", "transition": "scale"}
                        ]},
                        {"type": "text", "props": {"text": "count ${'$'}{state.liked ? 129 : 128}"}}
                      ]},
                      {"type": "text", "props": {"text": "below"}}
                    ]}}""",
                ),
            )
        }
        // 数は押すと変わるので、文字の頭で探す。row の onTap が中の文字を押せるノードにまとめるので、まとめる前の文字の枠を測る。
        val count = { rule.onNodeWithText("count ", substring = true, useUnmergedTree = true) }
        val countBefore = count().bounds()
        val belowBefore = rule.onNodeWithText("below").bounds()

        rule.mainClock.autoAdvance = false
        count().performClick()
        // 押した結果が描かれるまで 1 コマずつ進め（上限つき）、そこからアニメーションの途中（既定の長さより短い時点）まで進める。
        var frames = 0
        while (rule.onAllNodesWithText("count 129", useUnmergedTree = true).fetchSemanticsNodes().isEmpty() && frames < 30) {
            rule.mainClock.advanceTimeByFrame()
            frames++
        }
        rule.onNodeWithText("count 129", useUnmergedTree = true).assertExists()
        rule.mainClock.advanceTimeBy(60)
        assertEquals("途中の数の位置", countBefore.left, count().bounds().left)
        assertEquals("途中の下の部品", belowBefore, rule.onNodeWithText("below").bounds())

        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
        rule.onNodeWithText("count 129", useUnmergedTree = true).assertExists()
        assertEquals("終わった後の数の位置", countBefore.left, count().bounds().left)
        assertEquals("終わった後の下の部品", belowBefore, rule.onNodeWithText("below").bounds())
    }

    /** 幅を状態で変えて描き直す（同じ rule で setContent は 1 回だけ）。 */
    private val share = mutableIntStateOf(0)
    private var shown = false

    /** [width] dp の幅に描いたスイッチの枠。 */
    private fun renderToggle(document: JsonUIDocument, width: Int): DpRect {
        share.intValue = width
        if (!shown) {
            shown = true
            rule.setContent { Box(Modifier.width(share.intValue.dp)) { JsonUIView(document) } }
        }
        rule.waitForIdle()
        return rule.onNode(switch).bounds()
    }
}
