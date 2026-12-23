package io.github.flockstead.jsonui.compose

import android.os.Looper
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotFocused
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.isFocused
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performTextInput
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration

/** `focus` アクション（仕様 9 節）。ノードの `id` の `textField` にフォーカスを移し、`null` で外す。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIFocusTest {
    @get:Rule
    val rule = createComposeRule()

    private val issues = mutableListOf<JsonUIIssue>()

    private fun show(json: String) {
        val document = JsonUIDocument.parse(json)
        rule.setContent { JsonUIConfiguration(issueReporter = { issues += it }) { JsonUIView(document) } }
    }

    private fun field(index: Int) = rule.onAllNodes(hasSetTextAction())[index]

    /**
     * [condition] が成り立つまで、描画の時計を 1 フレームずつ進めて待つ。時間切れのときは、そのときの報告を添えて落とす（CI の記録だけで
     * 原因を追えるように）。
     *
     * `focus` は画面の描画の時計（Choreographer）で次のフレームを待つ。Robolectric の止めた Looper では、Recomposer に仕事が無いと
     * テストの待ちが時計を進めず、次のフレームが来ない（実機では毎フレーム来る）。そこでテストの時計と Looper の時計を 1 フレームずつ進める。
     */
    private fun waitFor(what: String, condition: () -> Boolean) {
        val deadline = System.nanoTime() + 2_000_000_000L
        while (!condition()) {
            if (System.nanoTime() > deadline) throw AssertionError("$what: issues=$issues")
            rule.mainClock.advanceTimeByFrame()
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(FRAME_MILLIS))
            rule.waitForIdle()
        }
    }

    private companion object {
        /** 1 フレームの長さ。 */
        const val FRAME_MILLIS = 16L
    }

    /** 押したボタンの列で、`id` の欄に移す。続くアクションも走る。 */
    @Test
    fun movesTheFocusToTheFieldWithThatId() {
        show(
            """
            {"state": {"a": "", "b": "", "r": ""},
             "body": {"type": "column", "children": [
               {"type": "textField", "id": "メール📧", "props": {"bind": "a"}},
               {"type": "textField", "id": "password", "props": {"bind": "b"}},
               {"type": "button", "props": {"title": "次へ"},
                "onTap": [{"type": "focus", "id": "password"}, {"type": "setState", "path": "r", "value": "ok"}]},
               {"type": "button", "props": {"title": "前へ"}, "onTap": {"type": "focus", "id": "メール📧"}},
               {"type": "text", "props": {"text": "r=${'$'}{state.r}"}}
             ]}}
            """.trimIndent(),
        )
        rule.onNodeWithText("次へ").performClick()
        rule.waitUntil(2_000) { runCatching { field(1).assertIsFocused() }.isSuccess }
        rule.onNodeWithText("r=ok").assertExists()
        rule.onNodeWithText("前へ").performClick()
        rule.waitUntil(2_000) { runCatching { field(0).assertIsFocused() }.isSuccess }
        assertTrue(issues.toString(), issues.isEmpty())
    }

    /**
     * `null` は、`id` の無い欄からもフォーカスを外す。前にボタンを置くのは、Robolectric がタッチの状態でないため、外したフォーカスを
     * 画面の最初のフォーカスできるものへ戻すから（欄が最初だと、欄に戻る）。
     */
    @Test
    fun nullClearsTheFocusOfAFieldWithoutAnId() {
        show(
            """
            {"state": {"a": "", "r": ""},
             "body": {"type": "column", "children": [
               {"type": "button", "props": {"title": "上"}},
               {"type": "textField", "props": {"bind": "a"},
                "onChange": [{"type": "focus", "id": null}, {"type": "setState", "path": "r", "value": "ran"}]},
               {"type": "text", "props": {"text": "r=${'$'}{state.r}"}}
             ]}}
            """.trimIndent(),
        )
        field(0).performClick()
        field(0).assertIsFocused()
        field(0).performTextInput("が")
        waitFor("the chain runs") { runCatching { rule.onNodeWithText("r=ran").assertExists() }.isSuccess }
        waitFor("the field keeps the focus") { runCatching { field(0).assertIsNotFocused() }.isSuccess }
        assertTrue(issues.toString(), issues.isEmpty())
    }

    /** 同じ列の前の `setState` で出した欄にも移せる（次の描画を待ってから引く）。 */
    @Test
    fun movesTheFocusToAFieldShownByTheSameList() {
        show(
            """
            {"state": {"show": false, "code": ""},
             "body": {"type": "column", "children": [
               {"type": "textField", "id": "code", "visible": "${'$'}{state.show}", "props": {"bind": "code"}},
               {"type": "button", "props": {"title": "コードを入れる"},
                "onTap": [{"type": "setState", "path": "show", "value": true}, {"type": "focus", "id": "code"}]}
             ]}}
            """.trimIndent(),
        )
        rule.onNodeWithText("コードを入れる").performClick()
        rule.waitUntil(2_000) { runCatching { field(0).assertIsFocused() }.isSuccess }
        assertTrue(issues.toString(), issues.isEmpty())
    }

    /** 使えない欄・`template` の中の欄（1 件でも）・無い `id` には移さず、列を止めて報告する。 */
    @Test
    fun failsForADisabledFieldAFieldInATemplateAndAnUnknownId() {
        show(
            """
            {"state": {"d": "", "t": "", "items": [{"id": 1}], "r": ""},
             "body": {"type": "column", "children": [
               {"type": "textField", "id": "off", "props": {"bind": "d", "disabled": true}},
               {"type": "list", "props": {"items": "${'$'}{state.items}", "key": "id"},
                "template": {"type": "textField", "id": "memo", "props": {"bind": "t", "placeholder": "メモ"}}},
               {"type": "button", "props": {"title": "使えない欄"},
                "onTap": [{"type": "focus", "id": "off"}, {"type": "setState", "path": "r", "value": "ran"}]},
               {"type": "button", "props": {"title": "一覧の欄"}, "onTap": {"type": "focus", "id": "memo"}},
               {"type": "button", "props": {"title": "無い欄"}, "onTap": {"type": "focus", "id": "nope"}},
               {"type": "text", "props": {"text": "r=${'$'}{state.r}"}}
             ]}}
            """.trimIndent(),
        )
        for ((title, count) in listOf("使えない欄" to 1, "一覧の欄" to 2, "無い欄" to 3)) {
            rule.onNodeWithText(title).performClick()
            waitFor("$title: $count actionFailed") { issues.count { it.code == JsonUIIssue.Code.ACTION_FAILED } == count }
        }
        rule.onNodeWithText("r=").assertExists()
        // 使えない欄は文字を入れる操作を持たないので、フォーカスを持つ節が無いことで見る。
        rule.onAllNodes(isFocused()).assertCountEquals(0)
    }

    /** 確定キーは onSubmit を実行して、フォーカスを外す（キーボードを下げる。仕様 13.1 節。#846）。前のボタンは上と同じ理由。 */
    @Test
    fun theSubmitKeyRunsOnSubmitAndClearsTheFocus() {
        show(
            """
            {"state": {"a": "", "r": ""},
             "body": {"type": "column", "children": [
               {"type": "button", "props": {"title": "上"}},
               {"type": "textField", "props": {"bind": "a", "submitLabel": "search"},
                "onSubmit": {"type": "setState", "path": "r", "value": "検索🔍"}},
               {"type": "text", "props": {"text": "r=${'$'}{state.r}"}}
             ]}}
            """.trimIndent(),
        )
        field(0).performClick()
        field(0).assertIsFocused()
        field(0).performImeAction()
        rule.onNodeWithText("r=検索🔍").assertExists()
        field(0).assertIsNotFocused()
        assertTrue(issues.toString(), issues.isEmpty())
    }

    /**
     * onSubmit に `focus` があれば、確定キーでフォーカスを外さずに次の欄へ移す（Android はキーボードを下げない。仕様 9 節）。
     * 移す先が無い `focus` でも外さないことで、外すかどうかを列の中身で決めていることを確かめる。
     */
    @Test
    fun theSubmitKeyKeepsTheFocusWhenOnSubmitMovesIt() {
        show(
            """
            {"state": {"a": "", "b": ""},
             "body": {"type": "column", "children": [
               {"type": "button", "props": {"title": "上"}},
               {"type": "textField", "props": {"bind": "a", "submitLabel": "next"},
                "onSubmit": {"type": "if", "condition": true, "then": {"type": "focus", "id": "password"}}},
               {"type": "textField", "id": "password", "props": {"bind": "b"}},
               {"type": "textField", "props": {"bind": "a"}, "onSubmit": {"type": "focus", "id": "どこにもない"}}
             ]}}
            """.trimIndent(),
        )
        field(0).performClick()
        field(0).performImeAction()
        waitFor("moves to the password field") { runCatching { field(1).assertIsFocused() }.isSuccess }
        field(2).performClick()
        field(2).performImeAction()
        waitFor("reports the unknown id") { issues.isNotEmpty() }
        field(2).assertIsFocused()
    }

    /**
     * フォーカスが外れたら onBlur を実行する（仕様 13.1 節。#1427）。ほかの欄を押して移ったとき、確定キーで外したとき（onSubmit の後）、
     * onSubmit の `focus` で次の欄へ移ったとき（移った後に前の欄の onBlur）。フォーカスを持たないままでは実行しない。
     */
    @Test
    fun losingTheFocusRunsOnBlurAfterOnSubmit() {
        show(
            """
            {"state": {"a": "", "b": "", "log": ""},
             "body": {"type": "column", "children": [
               {"type": "button", "props": {"title": "上"}},
               {"type": "textField", "props": {"bind": "a", "submitLabel": "next"},
                "onSubmit": [{"type": "setState", "path": "log", "value": "${'$'}{state.log + 'S'}"}, {"type": "focus", "id": "second"}],
                "onBlur": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'A'}"}},
               {"type": "textField", "id": "second", "props": {"bind": "b"},
                "onSubmit": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 's'}"},
                "onBlur": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'B'}"}},
               {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}
             ]}}
            """.trimIndent(),
        )
        rule.onNodeWithText("log=").assertExists()
        field(0).performClick()
        field(1).performClick()
        waitFor("blurs the first field") { runCatching { rule.onNodeWithText("log=A").assertExists() }.isSuccess }
        field(0).performClick()
        field(0).performImeAction()
        waitFor("submits, then blurs, the first field") {
            runCatching { field(1).assertIsFocused() }.isSuccess &&
                runCatching { rule.onNodeWithText("log=ABSA").assertExists() }.isSuccess
        }
        field(1).performImeAction()
        waitFor("submits, then blurs, the second field") { runCatching { rule.onNodeWithText("log=ABSAsB").assertExists() }.isSuccess }
        assertTrue(issues.toString(), issues.isEmpty())
    }

    /** 列の中の `focus` の見つけ方。`if` の枝・`request` の続き・`finally` は見て、`null`・alert のボタン・`onResult` は見ない。 */
    @Test
    fun findsAFocusActionInsideTheList() {
        fun moves(onSubmit: String): Boolean {
            val document = JsonUIDocument.parse("""{"body": {"type": "textField", "props": {"bind": "a"}, "onSubmit": $onSubmit}}""")
            return document.body.events["onSubmit"]?.movesFocus() == true
        }
        val focus = """{"type": "focus", "id": "b"}"""
        val cases = mapOf(
            focus to true,
            """{"type": "focus", "id": null}""" to false,
            """{"type": "if", "condition": false, "then": [], "else": $focus}""" to true,
            """{"type": "request", "request": {"endpoint": "x"}, "onSuccess": $focus}""" to true,
            """{"do": [], "finally": $focus}""" to true,
            """{"type": "alert", "title": "t", "buttons": [{"label": "ok", "onTap": $focus}]}""" to false,
            """{"type": "navigate", "route": "next", "onResult": $focus}""" to false,
            """{"type": "setState", "path": "a", "value": 1}""" to false,
        )
        for ((json, expected) in cases) assertEquals(json, expected, moves(json))
    }
}
