package io.github.flockstead.jsonui.example

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.font.FontFamily

/**
 * 見本の画面で、英数字の語が行の途中で切れて折り返していないかを見る（「high」が「hig / h」になるなど）。
 *
 * 幅が足りずに部品が潰れると、まず中の英数字の語が途中で切れる。スクショは撮った絵をそのまま期待画像にするので、
 * 潰れた絵でも撮り直せば緑になる（部品カタログの QR コードの「誤り訂正」が、幅 360dp で潰れたまま期待画像になっていた）。
 * 絵に頼らず、文字の折り返しの位置で崩れを見つける。画面の外（スクロールの下）の文字も見る。
 *
 * 日本語は語の途中で折り返してよいので、切れ目の両側が ASCII の英字・数字のときだけを崩れとする。
 * 等幅の書体（`fontFamily: monospace`）の文字は見ない（コードの見本で、長い識別子が大きな文字で折れるのは崩れではない）。
 */
internal object WordBreakCheck {
    /** 画面に描いた文字のうち、英数字の語の途中で折り返したもの（「語の前半 / 後半」の形）。 */
    fun brokenWords(rule: ComposeContentTestRule): List<String> =
        rule.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.GetTextLayoutResult), useUnmergedTree = true)
            .fetchSemanticsNodes(atLeastOneRootRequired = false)
            .flatMap { node ->
                val results = mutableListOf<TextLayoutResult>()
                node.config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(results)
                results.filter { it.layoutInput.style.fontFamily != FontFamily.Monospace }.flatMap { layout ->
                    val text = layout.layoutInput.text.text
                    brokenWords(text, (0 until layout.lineCount - 1).map { layout.getLineEnd(it) })
                }
            }

    /** [text] を [lineEnds]（各行の終わりの位置。最後の行は含めない）で折り返したとき、英数字の語の途中で切れた所。 */
    fun brokenWords(text: String, lineEnds: List<Int>): List<String> = lineEnds.mapNotNull { end ->
        if (end !in 1 until text.length || !text[end - 1].isAsciiWordChar() || !text[end].isAsciiWordChar()) return@mapNotNull null
        var start = end
        while (start > 0 && text[start - 1].isAsciiWordChar()) start--
        var stop = end
        while (stop < text.length && text[stop].isAsciiWordChar()) stop++
        "${text.substring(start, end)} / ${text.substring(end, stop)}（「${text.take(40)}」）"
    }

    private fun Char.isAsciiWordChar(): Boolean = this in 'a'..'z' || this in 'A'..'Z' || this in '0'..'9'
}
