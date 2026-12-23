package io.github.flockstead.sdui.compose

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** `scroll` の中の入れ物の大きさの指定が付いたり消えたりしても、中身の状態は作り直さない（SwiftUI と同じ。#1757）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiBoundedAxesTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun togglingAFixedHeightKeepsTheContents() {
        val document = SduiDocument.parse(
            """
            {"version": 1, "state": {"tall": false, "appeared": 0},
             "body": {"type": "scroll", "children": [
               {"type": "stack", "props": {"height": "${'$'}{state.tall ? 200 : null}"}, "children": [
                 {"type": "column", "children": [
                   {"type": "text", "props": {"text": "中身"},
                    "onAppear": [{"type": "setState", "path": "appeared", "value": "${'$'}{state.appeared + 1}"}]}]}]},
               {"type": "text", "props": {"text": "切り替え ${'$'}{state.tall}"},
                "onTap": [{"type": "setState", "path": "tall", "value": "${'$'}{!state.tall}"}]},
               {"type": "text", "props": {"text": "出た回数 ${'$'}{state.appeared}"}}]}}
            """,
        )
        rule.setContent { SduiView(document) }
        rule.onNodeWithText("切り替え false").performClick()
        rule.onNodeWithText("切り替え true").performClick()
        rule.onNodeWithText("切り替え false").assertExists()
        rule.onNodeWithText("出た回数 1").assertExists()
    }
}
