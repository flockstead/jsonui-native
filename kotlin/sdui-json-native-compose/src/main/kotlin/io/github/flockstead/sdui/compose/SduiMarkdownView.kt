package io.github.flockstead.sdui.compose

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiMarkdown
import io.github.flockstead.sdui.core.component.SduiMarkdownBlock
import io.github.flockstead.sdui.core.component.SduiTextSpan
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiTextStyle

/**
 * `markdown`（仕様 13.7 節）を、かたまりごとに縦に並べて描く。読むのはコアの `SduiMarkdown.parse`。
 *
 * 段落・見出し・箇条書きの項目は [SduiSpanText] で描く（リンクは [onLink] に URL の文字列を渡す）。
 * 幅は親の幅いっぱいにする（文書として折り返すため。SwiftUI と同じ）。`maxLines` は使わない。
 */
@Composable
internal fun SduiMarkdownView(
    markdown: SduiComponent.Markdown,
    style: SduiTextStyle,
    defaultColor: Color,
    modifier: Modifier,
    onLink: ((JsonValue) -> Unit)?,
) {
    val base = style.copy(maxLines = null)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(markdown.spacing.dp)) {
        for (block in markdown.blocks) {
            when (block) {
                is SduiMarkdownBlock.Paragraph -> MarkdownSpans(block.spans, markdown.linkColor, base, defaultColor, Modifier, onLink)
                is SduiMarkdownBlock.Heading -> MarkdownSpans(
                    block.spans,
                    markdown.linkColor,
                    SduiMarkdown.headingStyle(base, block.level),
                    defaultColor,
                    Modifier.semantics { heading() },
                    onLink,
                )
                is SduiMarkdownBlock.ListBlock -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    val layoutDirection = LocalLayoutDirection.current
                    val fonts = LocalSduiSettings.current.fonts
                    block.items.forEachIndexed { index, item ->
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            SduiBasicText(
                                block.marker(index),
                                Modifier.alignByBaseline(),
                                style = base.compose(defaultColor, layoutDirection, fonts),
                                gradient = base.colorGradient,
                            )
                            MarkdownSpans(item, markdown.linkColor, base, defaultColor, Modifier.alignByBaseline(), onLink)
                        }
                    }
                }
                is SduiMarkdownBlock.Code -> Box(
                    Modifier
                        .fillMaxWidth()
                        .background(markdown.codeBackground.compose, RoundedCornerShape(8.dp))
                        .padding(12.dp),
                ) {
                    SduiBasicText(
                        block.text,
                        Modifier,
                        style = SduiMarkdown.codeStyle(base).compose(defaultColor, LocalLayoutDirection.current, LocalSduiSettings.current.fonts),
                        gradient = base.colorGradient,
                    )
                }
                SduiMarkdownBlock.Divider -> Box(
                    Modifier
                        .fillMaxWidth()
                        .height(1.dp)
                        .background(DEFAULT_DIVIDER_COLOR),
                )
            }
        }
    }
}

@Composable
private fun MarkdownSpans(
    spans: List<SduiTextSpan>,
    linkColor: SduiColor,
    style: SduiTextStyle,
    defaultColor: Color,
    modifier: Modifier,
    onLink: ((JsonValue) -> Unit)?,
) {
    SduiSpanText(spans, linkColor, style, defaultColor, modifier, Int.MAX_VALUE, onLink)
}
