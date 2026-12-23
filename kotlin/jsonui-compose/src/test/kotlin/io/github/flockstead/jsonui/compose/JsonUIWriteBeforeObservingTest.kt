package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 画面を描いてから購読を張るまでの間（描いた直後の apply の段）に部品が書いた `state` も、画面に出る
 * （購読を張るときに、描いたときの値と比べて拾う。[JsonUIFirstFrameRedrawTest] はモデルだけで、これは実物の画面で確かめる）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIWriteBeforeObservingTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun stateWrittenInSideEffectIsShown() {
        val document = JsonUIDocument.parse(
            """{"state":{"a":"か"},"body":{"type":"column","children":[
              {"type":"text","props":{"text":"値 ${'$'}{state.a}"}},
              {"type":"writer","onWrite":{"type":"setState","path":"a","value":"が❤️"}}
            ]}}""",
        )
        var written = false
        val writer: JsonUIComponentBuilder = { node ->
            // 最初の描画の apply の段（LaunchedEffect で購読を張るより前）で 1 回だけ書く。
            SideEffect {
                if (!written) {
                    written = true
                    node.fire("onWrite")
                }
            }
            BasicText("書く")
        }
        rule.setContent {
            JsonUIConfiguration(components = JsonUIComponents(mapOf("writer" to writer))) { JsonUIView(document) }
        }
        rule.waitForIdle()
        assertTrue(written)
        rule.waitUntil(2_000) { rule.onAllNodesWithText("値 が❤️").fetchSemanticsNodes().isNotEmpty() }
    }
}
