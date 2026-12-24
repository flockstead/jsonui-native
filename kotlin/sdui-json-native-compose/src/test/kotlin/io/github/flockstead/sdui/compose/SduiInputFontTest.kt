package io.github.flockstead.sdui.compose

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.sp
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * `textField` の文字も `text` と同じ書体・斜体・文字の間隔・線で描き（仕様 12 節）、`placeholder` は空の欄の行数まで折り返す。
 * iOS の書体の確かめは `TextFieldFontTests`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SduiInputFontTest {
    @get:Rule
    val rule = createComposeRule()

    private fun SemanticsNodeInteraction.layout(): TextLayoutResult {
        val results = mutableListOf<TextLayoutResult>()
        fetchSemanticsNode().config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(results)
        return results.first()
    }

    private fun show(props: String, value: String) = rule.setContent {
        SduiView(
            SduiDocument.parse(
                """{"version": 1, "state": {"v": "$value"}, "body": {"type": "textField", "props": {"bind": "v", $props}}}""",
            ),
        )
    }

    @Test
    fun theFieldUsesTheFontOfTheStyle() {
        show(""""fontFamily": "monospace", "italic": true, "letterSpacing": 3, "textDecoration": "underline"""", "東京 Tokyo")
        val style = rule.onNodeWithText("東京 Tokyo").layout().layoutInput.style
        assertEquals(FontFamily.Monospace, style.fontFamily)
        assertEquals(FontStyle.Italic, style.fontStyle)
        assertEquals(3.sp, style.letterSpacing)
        assertEquals(TextDecoration.Underline, style.textDecoration)
    }

    private fun placeholderLines(rows: String): Int {
        show(""""width": 120, "placeholder": "$LONG"$rows""", "")
        return rule.onNodeWithText(LONG, useUnmergedTree = true).layout().lineCount
    }

    @Test
    fun aLongPlaceholderWrapsInAFieldOfThreeRows() = assertEquals(3, placeholderLines(""", "minRows": 3, "maxRows": 5"""))

    @Test
    fun aLongPlaceholderStaysOnOneLineWhenTheFieldIsOneRowHigh() = assertEquals(1, placeholderLines(""", "maxRows": 5"""))

    @Test
    fun aLongPlaceholderStaysOnOneLineInAFieldOfOneLine() = assertEquals(1, placeholderLines(""))

    private companion object {
        const val LONG = "ご意見・ご要望をできるだけくわしくお書きください。写真の番号があれば、いっしょに書いてください。"
    }
}
