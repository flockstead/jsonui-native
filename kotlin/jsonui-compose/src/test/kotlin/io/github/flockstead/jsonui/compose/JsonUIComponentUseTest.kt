package io.github.flockstead.jsonui.compose

import android.os.Looper
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration

/** 画面の `components` の部品（仕様 1.6 節）。中は使う側で評価した `args` だけで描き、`visible` は使う側で見る。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIComponentUseTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun templateRowsReadArgsButNotTheCallerItem() {
        val document = JsonUIDocument.parse(
            """
            {"state": {"rows": [{"name": "が❤️"}, {"name": "ＡＢＣ"}], "picked": ""},
             "components": {"row": {"args": {"label": ""}, "body": {"type": "column", "children": [
               {"type": "button", "props": {"title": "${'$'}{args.label}"},
                "onTap": {"type": "setState", "path": "picked", "value": "${'$'}{args.label}"}},
               {"type": "text", "props": {"text": "item=${'$'}{item.name};"}}]}}},
             "body": {"type": "column", "children": [
               {"type": "list", "props": {"items": "${'$'}{state.rows}"},
                "template": {"type": "@component/row", "args": {"label": "${'$'}{item.name}"}}},
               {"type": "text", "props": {"text": "picked=${'$'}{state.picked}"}}]}}
            """.trimIndent(),
        )
        rule.setContent { JsonUIView(document) }
        rule.waitUntil(2_000) { shown("が❤️") && shown("ＡＢＣ") }
        // 使う側の item は部品の中から見えない（空文字になる）。
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("item=;")).fetchSemanticsNodes().size == 2 }
        rule.onNodeWithText("が❤️").performClick()
        rule.waitUntil(2_000) { shown("picked=が❤️") }
    }

    @Test
    fun argsFollowTheCallerState() {
        val document = JsonUIDocument.parse(
            """
            {"state": {"n": 1},
             "components": {"label": {"args": {"value": 0}, "body": {"type": "text", "props": {"text": "value=${'$'}{args.value}"}}}},
             "body": {"type": "column", "children": [
               {"type": "@component/label", "args": {"value": "${'$'}{state.n}"}},
               {"type": "button", "props": {"title": "増やす"}, "onTap": {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}}]}}
            """.trimIndent(),
        )
        rule.setContent { JsonUIView(document) }
        rule.waitUntil(2_000) { shown("value=1") }
        rule.onNodeWithText("増やす").performClick()
        rule.waitUntil(2_000) { shown("value=2") }
    }

    @Test
    fun visibleOnTheUseRunsAppearAndDisappearOnce() = appearAndDisappear("null")

    /** 出入りの動き（AnimatedVisibility の経路）でも、onAppear・onDisappear は 1 回ずつ。 */
    @Test
    fun visibleWithTransitionRunsAppearAndDisappearOnce() = appearAndDisappear("\"fade\"")

    private fun appearAndDisappear(transition: String) {
        val document = JsonUIDocument.parse(
            """
            {"state": {"show": true, "log": ""},
             "components": {"note": {"body": {"type": "text", "props": {"text": "お知らせ 📣"},
               "onAppear": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'in;'}"},
               "onDisappear": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'out;'}"}}}},
             "body": {"type": "column", "children": [
               {"type": "@component/note", "visible": "${'$'}{state.show}", "transition": $transition},
               {"type": "button", "props": {"title": "切り替え"}, "onTap": {"type": "setState", "path": "show", "value": "${'$'}{!state.show}"}},
               {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}]}}
            """.trimIndent(),
        )
        rule.setContent { JsonUIView(document) }
        waitFor("log=in;")
        rule.onNodeWithText("切り替え").performClick()
        waitFor("log=in;out;")
        rule.onNodeWithText("切り替え").performClick()
        waitFor("log=in;out;in;")
    }

    /**
     * 出入りの動きのフレームを進めながら待つ（Robolectric の waitUntil は、再コンポーズの仕事が無いとフレームの時計を進めない）。
     * 2 秒で時間切れ。
     */
    private fun waitFor(text: String) {
        val deadline = System.nanoTime() + 2_000_000_000L
        while (!shown(text)) {
            if (System.nanoTime() > deadline) throw AssertionError("not shown: $text")
            rule.mainClock.advanceTimeByFrame()
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(FRAME_MILLIS))
            rule.waitForIdle()
        }
    }

    private fun shown(text: String): Boolean = rule.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()

    private companion object {
        const val FRAME_MILLIS = 16L
    }
}
