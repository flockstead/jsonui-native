package io.github.flockstead.jsonui.compose

import androidx.activity.ComponentActivity
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 回転などの構成の変更で画面を作り直しても、出ているノードの `onAppear`・`onDisappear` は走らない（仕様 1.1 節。iOS は回転でビューを
 * 作り直さないので走らない。前の Android は作り直すたびに `onDisappear` の後に `onAppear` が走っていた）。作り直しの前に
 * 隠したノードは、いつもどおり走る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIAppearanceRecreateTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private val document = JsonUIDocument.parse(
        """
        {"version": 1, "state": {"appeared": 0, "disappeared": 0},
         "body": {"type": "column", "children": [
           {"type": "text", "props": {"text": "出 ${'$'}{state.appeared} 消 ${'$'}{state.disappeared}"},
            "onAppear": {"type": "setState", "path": "appeared", "value": "${'$'}{state.appeared + 1}"},
            "onDisappear": {"type": "setState", "path": "disappeared", "value": "${'$'}{state.disappeared + 1}"}}
         ]}}
        """,
    )

    /** 今の Activity に JsonUIView を置く（作り直した後の Activity にも置き直す。画面のモデルは ViewModel で残る）。 */
    private fun show() {
        rule.activityRule.scenario.onActivity { activity ->
            activity.setContentView(ComposeView(activity).apply { setContent { JsonUIView(document) } })
        }
    }

    private fun waitForText(text: String) {
        val deadline = System.currentTimeMillis() + 5_000
        while (System.currentTimeMillis() < deadline) {
            rule.waitForIdle()
            if (rule.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()) return
            Thread.sleep(20)
        }
        rule.waitForIdle()
        val shown = rule.onAllNodes(hasText("出", substring = true)).fetchSemanticsNodes()
            .flatMap { node -> node.config.getOrElse(SemanticsProperties.Text) { emptyList() } }
        fail("「$text」が出ない（出ているのは $shown）")
    }

    @Test
    fun recreatingDoesNotRunAppearanceEvents() {
        show()
        waitForText("出 1 消 0")
        rule.activityRule.scenario.recreate()
        show()
        // 作り直しの後の数フレーム（出直さなかったノードを片づける 2 フレームを含む）を待っても、数は変わらない。
        repeat(5) {
            rule.mainClock.advanceTimeByFrame()
            rule.waitForIdle()
        }
        waitForText("出 1 消 0")
    }
}
