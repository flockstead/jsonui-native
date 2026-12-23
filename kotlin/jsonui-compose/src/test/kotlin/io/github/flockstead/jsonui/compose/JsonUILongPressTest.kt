package io.github.flockstead.jsonui.compose

import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** `onLongPress`（仕様 13 節）。onTap と同じノードに書け、長押しでは onTap を走らせない。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUILongPressTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = JsonUIDocument.parse(
        """
        {"state": {"log": ""},
         "body": {"type": "column", "children": [
           {"type": "row", "props": {"padding": 8},
            "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'tap;'}"},
            "onLongPress": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'long;'}"},
            "children": [{"type": "text", "props": {"text": "メッセージ 😀"}}]},
           {"type": "text", "props": {"text": "長押しだけ"},
            "onLongPress": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'only;'}"}},
           {"type": "button", "props": {"title": "ボタン"},
            "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'button;'}"},
            "onLongPress": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'buttonLong;'}"}},
           {"type": "button", "props": {"title": "押せない", "disabled": true},
            "onLongPress": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'disabled;'}"}},
           {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}
         ]}}
        """.trimIndent(),
    )

    @Test
    fun longPressRunsOnlyOnLongPress() {
        rule.setContent { JsonUIView(document) }
        rule.onNodeWithText("メッセージ 😀").performClick()
        rule.onNodeWithText("log=tap;").assertExists()
        rule.onNodeWithText("メッセージ 😀").performTouchInput { longClick() }
        rule.onNodeWithText("log=tap;long;").assertExists()
        // onTap の無いノードは、押しても何もせず、長押しで走る。
        rule.onNodeWithText("長押しだけ").performClick()
        rule.onNodeWithText("長押しだけ").performTouchInput { longClick() }
        rule.onNodeWithText("log=tap;long;only;").assertExists()
        rule.onNodeWithText("ボタン").performTouchInput { longClick() }
        rule.onNodeWithText("ボタン").performClick()
        rule.onNodeWithText("log=tap;long;only;buttonLong;button;").assertExists()
        // 押せないボタンは長押しも走らない。
        rule.onNodeWithText("押せない").performTouchInput { longClick() }
        rule.onNodeWithText("log=tap;long;only;buttonLong;button;").assertExists()
    }

    /** TalkBack などの長押しの操作（semantics の onLongClick）でも走る。 */
    @Test
    fun accessibilityLongClickRunsOnLongPress() {
        rule.setContent { JsonUIView(document) }
        rule.onNodeWithText("長押しだけ").performSemanticsAction(SemanticsActions.OnLongClick)
        rule.onNodeWithText("log=only;").assertExists()
    }

    /** 読み上げのラベル（clearAndSetSemantics）があっても、長押し・ボタンの役割・押す操作を付け直す。 */
    @Test
    fun labelsKeepTheLongPressAndTheButtonRole() {
        val labeled = JsonUIDocument.parse(
            """
            {"state": {"log": ""},
             "body": {"type": "column", "children": [
               {"type": "row", "props": {"accessibilityLabel": "行"},
                "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'rowTap;'}"},
                "onLongPress": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'rowLong;'}"},
                "children": [{"type": "text", "props": {"text": "中身"}}]},
               {"type": "text", "props": {"text": "長押しだけ", "accessibilityLabel": "長押しだけの文字"},
                "onLongPress": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'textLong;'}"}},
               {"type": "button", "props": {"title": "共有", "accessibilityLabel": "共有する"},
                "onLongPress": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'buttonLong;'}"}},
               {"type": "button", "props": {"title": "止め", "disabled": true, "accessibilityLabel": "押せない"},
                "onLongPress": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'disabled;'}"}},
               {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}
             ]}}
            """.trimIndent(),
        )
        rule.setContent { JsonUIView(labeled) }
        val button = SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Button)
        rule.onNodeWithContentDescription("行").assert(button).performSemanticsAction(SemanticsActions.OnClick)
        rule.onNodeWithContentDescription("行").performSemanticsAction(SemanticsActions.OnLongClick)
        rule.onNodeWithText("log=rowTap;rowLong;").assertExists()
        // onTap の無い枠はボタンとして読むが、押す操作は持たない。
        rule.onNodeWithContentDescription("長押しだけの文字").assert(button)
            .assert(SemanticsMatcher.keyNotDefined(SemanticsActions.OnClick))
            .performSemanticsAction(SemanticsActions.OnLongClick)
        rule.onNodeWithContentDescription("共有する").performSemanticsAction(SemanticsActions.OnLongClick)
        rule.onNodeWithText("log=rowTap;rowLong;textLong;buttonLong;").assertExists()
        rule.onNodeWithContentDescription("押せない").assert(SemanticsMatcher.keyNotDefined(SemanticsActions.OnLongClick))
    }

    /**
     * 入れ子では内側だけが走る。長押しの中の onTap だけのノードは、長く押しても onTap が走る（外の長押しは走らない）。
     * onTap の中の長押しだけのノードは、短く押しても何も走らない。
     */
    @Test
    fun nestedPressesRunOnlyTheInnerOne() {
        val nested = JsonUIDocument.parse(
            """
            {"state": {"log": ""},
             "body": {"type": "column", "children": [
               {"type": "row", "props": {"padding": 8},
                "onLongPress": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'outerLong;'}"},
                "children": [{"type": "text", "props": {"text": "内の押す"},
                  "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'innerTap;'}"}}]},
               {"type": "row", "props": {"padding": 8},
                "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'outerTap;'}"},
                "children": [{"type": "text", "props": {"text": "内の長押し"},
                  "onLongPress": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'innerLong;'}"}}]},
               {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}
             ]}}
            """.trimIndent(),
        )
        rule.setContent { JsonUIView(nested) }
        rule.onNodeWithText("内の押す").performTouchInput { longClick() }
        rule.onNodeWithText("内の長押し").performClick()
        rule.onNodeWithText("内の長押し").performTouchInput { longClick() }
        rule.onNodeWithText("log=innerTap;innerLong;").assertExists()
    }
}
