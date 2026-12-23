package io.github.flockstead.jsonui.compose

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performSemanticsAction
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 画面の中に重ねるパネル（`panel`。仕様 13 節）。`bind` が true の間だけ中身を描き、利用者が閉じたときだけ
 * `false` を書いて `onDismiss` を実行する。アクションが閉じたときは `onDismiss` を実行しない。開くたびに `onAppear` を実行する。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIPanelTest {
    @get:Rule
    val rule = createComposeRule()

    private fun document(edge: String) = JsonUIDocument.parse(
        """
        {"state": {"open": false, "log": ""},
         "body": {"type": "column", "children": [
           {"type": "button", "props": {"title": "開く"}, "onTap": {"type": "setState", "path": "open", "value": true}},
           {"type": "panel", "props": {"bind": "open", "edge": "$edge"},
            "onAppear": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'appear;'}"},
            "onDismiss": {"type": "setState", "path": "log", "value": "${'$'}{state.log + (state.open ? 'dismiss-open;' : 'dismiss;')}"},
            "children": [
              {"type": "text", "props": {"text": "パネルの中身 ☕"}},
              {"type": "button", "props": {"title": "閉じる"}, "onTap": {"type": "setState", "path": "open", "value": false}}
            ]},
           {"type": "text", "props": {"text": "log=${'$'}{state.log} open=${'$'}{state.open}"}}
         ]}}
        """.trimIndent(),
    )

    // onDismiss は false を書いた後に走る（先に走ると dismiss-open; になる）。
    private val dismissible = SemanticsMatcher.keyIsDefined(SemanticsActions.Dismiss)

    @Test
    fun opensOnlyWhileBoundIsTrue() {
        rule.setContent { JsonUIView(document("bottom")) }
        // 閉じている間は中身を描かない（onAppear も実行しない）。
        rule.onNodeWithText("パネルの中身 ☕").assertDoesNotExist()
        rule.onNodeWithText("log= open=false").assertExists()
        rule.onNodeWithText("開く").performSemanticsAction(SemanticsActions.OnClick)
        rule.onNodeWithText("パネルの中身 ☕").assertExists()
        rule.onNodeWithText("log=appear; open=true").assertExists()
    }

    @Test
    fun userDismissWritesFalseThenRunsOnDismiss() {
        rule.setContent { JsonUIView(document("bottom")) }
        rule.onNodeWithText("開く").performSemanticsAction(SemanticsActions.OnClick)
        rule.onNode(dismissible).performSemanticsAction(SemanticsActions.Dismiss)
        rule.onNodeWithText("log=appear;dismiss; open=false").assertExists()
        rule.onNodeWithText("パネルの中身 ☕").assertDoesNotExist()
    }

    @Test
    fun drawerDismissWritesFalseThenRunsOnDismiss() {
        rule.setContent { JsonUIView(document("start")) }
        rule.onNodeWithText("開く").performSemanticsAction(SemanticsActions.OnClick)
        rule.onNode(dismissible).performSemanticsAction(SemanticsActions.Dismiss)
        rule.onNodeWithText("log=appear;dismiss; open=false").assertExists()
        rule.onNodeWithText("パネルの中身 ☕").assertDoesNotExist()
    }

    @Test
    fun closingByActionDoesNotRunOnDismissAndReopeningRunsOnAppearAgain() {
        rule.setContent { JsonUIView(document("end")) }
        rule.onNodeWithText("開く").performSemanticsAction(SemanticsActions.OnClick)
        rule.onNodeWithText("閉じる").performSemanticsAction(SemanticsActions.OnClick)
        rule.onNodeWithText("log=appear; open=false").assertExists()
        rule.onNodeWithText("パネルの中身 ☕").assertDoesNotExist()
        rule.onNodeWithText("開く").performSemanticsAction(SemanticsActions.OnClick)
        rule.onNodeWithText("log=appear;appear; open=true").assertExists()
    }

    @Test
    fun reopeningWhileClosingRunsOnAppearAgain() {
        rule.setContent { JsonUIView(document("bottom")) }
        rule.onNodeWithText("開く").performSemanticsAction(SemanticsActions.OnClick)
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
        rule.onNodeWithText("閉じる").performSemanticsAction(SemanticsActions.OnClick)
        rule.waitForIdle()
        rule.mainClock.advanceTimeBy(100)
        // 閉じたことは描いたが、閉じる動き（250ms）の途中なので中身はまだ残っている。ここで開き直す。
        rule.onNodeWithText("log=appear; open=false").assertExists()
        rule.onNodeWithText("パネルの中身 ☕").assertExists()
        rule.onNodeWithText("開く").performSemanticsAction(SemanticsActions.OnClick)
        rule.mainClock.autoAdvance = true
        rule.onNodeWithText("log=appear;appear; open=true").assertExists()
    }
}
