package io.github.flockstead.jsonui.compose

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** `button`・`icon` の `menu`（仕様 13 節）。押すと開き、選んだ項目の onTap だけが走る（ノードの onTap は走らない）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIMenuTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = JsonUIDocument.parse(
        """
        {"state": {"log": "", "name": "メモ 😀"},
         "body": {"type": "column", "children": [
           {"type": "button", "props": {"title": "並べ替え"},
            "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'tap;'}"},
            "onLongPress": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'long;'}"},
            "menu": [
              {"label": "新しい順", "icon": "chevronUp",
               "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'new;'}"}},
              {"label": "${'$'}{state.name}を削除", "role": "destructive",
               "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'delete;'}"}}
            ]},
           {"type": "icon", "props": {"name": "more", "alt": "その他"},
            "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'iconTap;'}"},
            "menu": [{"label": "共有", "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'share;'}"}}]},
           {"type": "button", "props": {"title": "押せない", "disabled": true},
            "menu": [{"label": "出ない項目"}]},
           {"type": "button", "props": {"title": "読み上げ", "accessibilityLabel": "読み上げのメニュー"},
            "menu": [{"label": "読み上げの項目", "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'a11y;'}"}}]},
           {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}
         ]}}
        """.trimIndent(),
    )

    @Test
    fun buttonMenuRunsOnlyTheSelectedItem() {
        rule.setContent { JsonUIView(document) }
        // menu があれば onLongPress は走らない（長押しの操作も持たない）。
        rule.onNodeWithText("並べ替え").assert(SemanticsMatcher.keyNotDefined(SemanticsActions.OnLongClick))
        rule.onNodeWithText("新しい順").assertDoesNotExist()
        rule.onNodeWithText("並べ替え").performSemanticsAction(SemanticsActions.OnClick)
        // 項目の文字は ${} を評価する（日本語・絵文字のまま）。
        rule.onNodeWithText("メモ 😀を削除").assertExists()
        rule.onNodeWithText("新しい順").performSemanticsAction(SemanticsActions.OnClick)
        rule.onNodeWithText("log=new;").assertExists()
        // 選ぶと閉じる。
        rule.onNodeWithText("新しい順").assertDoesNotExist()
        rule.onNodeWithText("並べ替え").performSemanticsAction(SemanticsActions.OnClick)
        rule.onNodeWithText("メモ 😀を削除").performSemanticsAction(SemanticsActions.OnClick)
        rule.onNodeWithText("log=new;delete;").assertExists()
    }

    @Test
    fun iconMenuOpensFromTheFrame() {
        rule.setContent { JsonUIView(document) }
        rule.onNodeWithContentDescription("その他").performSemanticsAction(SemanticsActions.OnClick)
        rule.onNodeWithText("共有").performSemanticsAction(SemanticsActions.OnClick)
        // icon の onTap は走らず、選んだ項目だけが走る。
        rule.onNodeWithText("log=share;").assertExists()
    }

    @Test
    fun disabledButtonDoesNotOpen() {
        rule.setContent { JsonUIView(document) }
        rule.onNodeWithText("押せない").assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.Disabled)).performClick()
        rule.onNodeWithText("出ない項目").assertDoesNotExist()
    }

    /** 読み上げのラベルがあっても、「押す」操作でメニューが開く（ノードの onTap ではなく）。 */
    @Test
    fun labeledButtonOpensTheMenuFromAccessibility() {
        rule.setContent { JsonUIView(document) }
        rule.onNodeWithContentDescription("読み上げのメニュー").performSemanticsAction(SemanticsActions.OnClick)
        rule.onNodeWithText("読み上げの項目").performSemanticsAction(SemanticsActions.OnClick)
        rule.onNodeWithText("log=a11y;").assertExists()
    }
}
