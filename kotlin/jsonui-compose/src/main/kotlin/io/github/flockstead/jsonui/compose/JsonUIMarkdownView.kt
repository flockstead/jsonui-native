package io.github.flockstead.jsonui.compose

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
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIMarkdown
import io.github.flockstead.jsonui.core.component.JsonUIMarkdownBlock
import io.github.flockstead.jsonui.core.component.JsonUITextSpan
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.JsonUITextStyle

/**
 * `markdown`（仕様 13.7 節）を、かたまりごとに縦に並べて描く。読むのはコアの `JsonUIMarkdown.parse`。
 *
 * 段落・見出し・箇条書きの項目は [JsonUISpanText] で描く（リンクは [onLink] に URL の文字列を渡す）。
 * 幅は親の幅いっぱいにする（文書として折り返すため。SwiftUI と同じ）。`maxLines` は使わない。
 */
@Composable
internal fun JsonUIMarkdownView(
    markdown: JsonUIComponent.Markdown,
    style: JsonUITextStyle,
    defaultColor: Color,
    modifier: Modifier,
    onLink: ((JsonValue) -> Unit)?,
) {
    val base = style.copy(maxLines = null)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(markdown.spacing.dp)) {
        for (block in markdown.blocks) {
            when (block) {
                is JsonUIMarkdownBlock.Paragraph -> MarkdownSpans(block.spans, markdown.linkColor, base, defaultColor, Modifier, onLink)
                is JsonUIMarkdownBlock.Heading -> MarkdownSpans(
                    block.spans,
                    markdown.linkColor,
                    JsonUIMarkdown.headingStyle(base, block.level),
                    defaultColor,
                    Modifier.semantics { heading() },
                    onLink,
                )
                is JsonUIMarkdownBlock.ListBlock -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    val layoutDirection = LocalLayoutDirection.current
                    val fonts = LocalJsonUISettings.current.fonts
                    block.items.forEachIndexed { index, item ->
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            JsonUIBasicText(
                                block.marker(index),
                                Modifier.alignByBaseline(),
                                style = base.compose(defaultColor, layoutDirection, fonts),
                                gradient = base.colorGradient,
                            )
                            MarkdownSpans(item, markdown.linkColor, base, defaultColor, Modifier.alignByBaseline(), onLink)
                        }
                    }
                }
                is JsonUIMarkdownBlock.Code -> Box(
                    Modifier
                        .fillMaxWidth()
                        .background(markdown.codeBackground.compose, RoundedCornerShape(8.dp))
                        .padding(12.dp),
                ) {
                    JsonUIBasicText(
                        block.text,
                        Modifier,
                        style = JsonUIMarkdown.codeStyle(base).compose(defaultColor, LocalLayoutDirection.current, LocalJsonUISettings.current.fonts),
                        gradient = base.colorGradient,
                    )
                }
                JsonUIMarkdownBlock.Divider -> Box(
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
    spans: List<JsonUITextSpan>,
    linkColor: JsonUIColor,
    style: JsonUITextStyle,
    defaultColor: Color,
    modifier: Modifier,
    onLink: ((JsonValue) -> Unit)?,
) {
    JsonUISpanText(spans, linkColor, style, defaultColor, modifier, Int.MAX_VALUE, onLink)
}
