package io.github.flockstead.jsonui.compose

import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 読み上げの指定（仕様 12.1 節）を semantics に写すこと。何を掛けるかはコアの表（`accessibility/applied.json`）で確かめるので、
 * ここでは写し方（ラベルで子孫をまとめる・button の操作を残す・隠す・見出し・ヒント・入力では使わない）を見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIAccessibilityTest {
    @get:Rule
    val rule = createComposeRule()

    private fun show(body: String) {
        val document = JsonUIDocument.parse(
            """{"state": {"taps": 0, "name": ""}, "body": {"type": "column", "children": [$body,
          {"type": "text", "props": {"text": "taps=${'$'}{state.taps}"}}]}}""",
        )
        rule.setContent { JsonUIView(document) }
    }

    private val tap = """{"type": "setState", "path": "taps", "value": "${'$'}{state.taps + 1}"}"""

    @Test
    fun aLabelReplacesTheDescendantsText() {
        show(
            """{"type": "row", "props": {"accessibilityLabel": "評価 ❤️ 4.5"}, "children": [
          {"type": "text", "props": {"text": "★"}}, {"type": "text", "props": {"text": "4.5"}}]}""",
        )
        rule.onNodeWithContentDescription("評価 ❤️ 4.5").assertExists()
        // 統合した木（TalkBack が読むもの）に、子孫の文字は残らない（指定が無ければ text ごとに 1 つ残る）。
        rule.onAllNodesWithText("4.5").assertCountEquals(0)
    }

    @Test
    fun aLabelOnAButtonKeepsTheButton() {
        show("""{"type": "button", "props": {"title": "×", "accessibilityLabel": "閉じる", "accessibilityHint": "画面を閉じます"}, "onTap": $tap}""")
        val node = rule.onNodeWithContentDescription("閉じる")
        node.assert(hasClickAction())
        node.assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Button))
        node.assert(SemanticsMatcher("hint is the click label") { it.config.getOrNull(SemanticsActions.OnClick)?.label == "画面を閉じます" })
        node.performSemanticsAction(SemanticsActions.OnClick)
        rule.onNodeWithText("taps=1").assertExists()
    }

    @Test
    fun aHintWithoutALabelBecomesTheClickLabel() {
        show("""{"type": "button", "props": {"title": "送る", "accessibilityHint": "メッセージを送ります"}, "onTap": $tap}""")
        val node = rule.onNodeWithText("送る")
        node.assert(SemanticsMatcher("hint is the click label") { it.config.getOrNull(SemanticsActions.OnClick)?.label == "メッセージを送ります" })
        // TalkBack が呼ぶ経路（指でのクリックではなく、差し替えた onClick）。
        node.performSemanticsAction(SemanticsActions.OnClick)
        rule.onNodeWithText("taps=1").assertExists()
    }

    @Test
    fun aDisabledButtonWithAHintStaysDisabled() {
        show("""{"type": "button", "props": {"title": "送る", "disabled": true, "accessibilityHint": "メッセージを送ります"}, "onTap": $tap}""")
        val node = rule.onNodeWithText("送る")
        node.assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.Disabled))
        node.assert(SemanticsMatcher("no hint on a disabled button") { it.config.getOrNull(SemanticsActions.OnClick)?.label == null })
    }

    @Test
    fun aLabelWinsOverAlt() {
        show("""{"type": "image", "props": {"url": "https://example.com/a.png", "width": 10, "height": 10, "alt": "画像", "accessibilityLabel": "地図", "accessibilityHeading": true}}""")
        rule.onNodeWithContentDescription("画像").assertDoesNotExist()
        rule.onNodeWithContentDescription("地図").assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.Heading))
    }

    @Test
    fun aDisabledButtonWithALabelCannotBeTapped() {
        show("""{"type": "button", "props": {"title": "×", "disabled": true, "accessibilityLabel": "閉じる"}, "onTap": $tap}""")
        rule.onNodeWithContentDescription("閉じる").assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.Disabled))
        rule.onNodeWithContentDescription("閉じる").assert(SemanticsMatcher.keyNotDefined(SemanticsActions.OnClick))
    }

    @Test
    fun hiddenRemovesTheNodeAndItsDescendants() {
        show(
            """{"type": "column", "props": {"accessibilityHidden": true, "accessibilityLabel": "飾り"}, "children": [
          {"type": "text", "props": {"text": "見えない"}}]}""",
        )
        rule.onAllNodesWithText("見えない").assertCountEquals(0)
    }

    @Test
    fun hiddenOnAnAsyncWithoutAStyleHidesTheSlotItDraws() {
        // スタイルの無い async は自分の枠を持たず、指定を中身に掛ける（#555）。中身が文字 1 つでも隠れる。
        show("""{"type": "async", "source": "feed", "props": {"accessibilityHidden": true}, "loading": {"type": "text", "props": {"text": "読み込み中"}}}""")
        rule.onAllNodesWithText("読み込み中").assertCountEquals(0)
    }

    @Test
    fun aLabelOnAnAsyncWithoutAStyleReplacesTheSlotsText() {
        show("""{"type": "async", "source": "feed", "props": {"accessibilityLabel": "読み込んでいます"}, "loading": {"type": "text", "props": {"text": "…"}}}""")
        rule.onNodeWithContentDescription("読み込んでいます").assertExists()
        rule.onAllNodesWithText("…").assertCountEquals(0)
    }

    @Test
    fun aHeadingMergesTheDescendants() {
        show(
            """{"type": "column", "props": {"accessibilityHeading": true}, "children": [
          {"type": "text", "props": {"text": "第 1 章"}}, {"type": "text", "props": {"text": "はじめに"}}]}""",
        )
        val node = rule.onNode(SemanticsMatcher.keyIsDefined(SemanticsProperties.Heading))
        assertEquals(listOf("第 1 章", "はじめに"), node.fetchSemanticsNode().config[SemanticsProperties.Text].map { it.text })
    }

    /** 選択中はラベルで作り直しても、ラベルの無い押せる枠でも、button の操作を残したまま付く（#1318）。false は付けない。 */
    @Test
    fun selectedMarksTheNodeAndKeepsTheButton() {
        show(
            """{"type": "row", "children": [
          {"type": "button", "props": {"title": "★5", "accessibilityLabel": "星 5 つ", "accessibilitySelected": true}, "onTap": $tap},
          {"type": "row", "props": {"accessibilitySelected": true}, "onTap": $tap, "children": [{"type": "text", "props": {"text": "新しい順"}}]},
          {"type": "button", "props": {"title": "すべて", "accessibilitySelected": false}}]}""",
        )
        rule.onNodeWithContentDescription("星 5 つ").assertIsSelected().performClick()
        rule.onNodeWithText("taps=1").assertExists()
        // 選択中を付けても、押せるノードのまま（ボタンも押せる row も）。
        rule.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.Selected) and hasClickAction()).assertCountEquals(2)
        rule.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.Selected)).assertCountEquals(2)
        rule.onNodeWithText("新しい順").assertIsSelected()
    }

    @Test
    fun anImageWithoutAltIsReadWithALabel() {
        show("""{"type": "image", "props": {"url": "https://example.com/a.png", "width": 10, "height": 10, "accessibilityLabel": "地図"}}""")
        rule.onNodeWithContentDescription("地図").assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Image))
    }

    @Test
    fun inputsIgnoreTheLabel() {
        show("""{"type": "toggle", "props": {"bind": "on", "label": "通知", "accessibilityLabel": "別の名前"}}""")
        rule.onNodeWithContentDescription("別の名前").assertDoesNotExist()
    }

    /** `variant: checkbox` は Role.Checkbox で、押すとオン・オフが反転する。押せないときは変わらない（仕様 13.1 節）。 */
    @Test
    fun aCheckboxToggleIsReadAsACheckbox() {
        show(
            """{"type": "toggle", "props": {"bind": "on", "label": "同意する", "variant": "checkbox"}},
          {"type": "toggle", "props": {"bind": "locked", "label": "押せない", "variant": "checkbox", "disabled": true}},
          {"type": "text", "props": {"text": "on=${'$'}{state.on == true}"}}""",
        )
        val box = rule.onNodeWithText("同意する")
        box.assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Checkbox))
        box.assertIsOff()
        box.performClick()
        box.assertIsOn()
        rule.onNodeWithText("on=true").assertExists()
        val locked = rule.onNodeWithText("押せない")
        locked.assertIsNotEnabled()
        locked.assertIsOff()
    }
}
