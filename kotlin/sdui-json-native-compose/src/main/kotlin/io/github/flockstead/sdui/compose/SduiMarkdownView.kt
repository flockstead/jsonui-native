package io.github.flockstead.sdui.compose

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiContentMode
import io.github.flockstead.sdui.core.component.SduiMarkdown
import io.github.flockstead.sdui.core.component.SduiMarkdownBlock
import io.github.flockstead.sdui.core.component.SduiTextSpan
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiTextStyle

/**
 * `markdown`（仕様 13.7 節）と `html`（13.7.1 節）を、かたまりごとに縦に並べて描く。読むのはコアの `SduiMarkdown`・`SduiHtml`。
 *
 * 段落・見出し・箇条書きの項目は [SduiSpanText] で描く（リンクは [onLink] に URL の文字列を渡す）。
 * 幅は親の幅いっぱいにする（文書として折り返すため。SwiftUI と同じ）。`maxLines`・`textOverflow` は使わない。
 */
@Composable
internal fun SduiMarkdownView(
    markdown: SduiComponent.Markdown,
    style: SduiTextStyle,
    defaultColor: Color,
    modifier: Modifier,
    onLink: ((JsonValue) -> Unit)?,
    imageProvider: SduiImageProvider?,
) {
    val base = style.copy(maxLines = null, textOverflow = null)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(markdown.spacing.dp)) {
        for (outer in markdown.blocks) {
            val block = (outer as? SduiMarkdownBlock.Indented)?.block ?: outer
            val indent = Modifier.padding(start = SduiMarkdownBlock.Indented.WIDTH.dp * ((outer as? SduiMarkdownBlock.Indented)?.level ?: 0))
            when (block) {
                is SduiMarkdownBlock.Paragraph -> MarkdownSpans(block.spans, markdown.linkColor, base, defaultColor, indent, onLink)
                is SduiMarkdownBlock.Heading -> MarkdownSpans(
                    block.spans,
                    markdown.linkColor,
                    SduiMarkdown.headingStyle(base, block.level),
                    defaultColor,
                    indent.semantics { heading() },
                    onLink,
                )
                is SduiMarkdownBlock.ListBlock -> Column(indent, verticalArrangement = Arrangement.spacedBy(4.dp)) {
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
                    indent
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
                is SduiMarkdownBlock.Image -> MarkdownImage(block, indent, onLink, imageProvider)
                is SduiMarkdownBlock.Table -> SduiHtmlTableView(block, markdown, base, defaultColor, indent, onLink)
                // 字下げは重ねない（コアは 1 つの段にまとめる）。
                is SduiMarkdownBlock.Indented -> Unit
                SduiMarkdownBlock.Divider -> Box(
                    indent
                        .fillMaxWidth()
                        .height(1.dp)
                        .background(DEFAULT_DIVIDER_COLOR),
                )
            }
        }
    }
}

/** 画像。枠は `img` に書いた大きさだけで決め（読み込んだ絵の大きさでは変えない）、幅は書いた幅と親の幅の小さいほう。 */
@Composable
private fun MarkdownImage(
    image: SduiMarkdownBlock.Image,
    modifier: Modifier,
    onLink: ((JsonValue) -> Unit)?,
    imageProvider: SduiImageProvider?,
) {
    val link = image.link
    val content = SduiComponent.Image(image.url, SduiContentMode.FIT, image.alt)
    Box(
        modifier
            .then(image.width?.let { Modifier.widthIn(max = it.dp) } ?: Modifier)
            .fillMaxWidth()
            .aspectRatio(image.aspectRatio.toFloat())
            .clipToBounds()
            .then(
                if (link != null && onLink != null) {
                    Modifier
                        .clickable { onLink(JsonValue.Str(link)) }
                        // alt が無ければ、ブラウザと同じくリンクの URL を名前にする（名前の無い押せる物にしない）。
                        .then(if (image.alt == null) Modifier.semantics { contentDescription = link } else Modifier)
                } else {
                    Modifier
                },
            ),
        propagateMinConstraints = true,
    ) {
        if (imageProvider != null) imageProvider(content) else SduiImagePlaceholder(content)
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
