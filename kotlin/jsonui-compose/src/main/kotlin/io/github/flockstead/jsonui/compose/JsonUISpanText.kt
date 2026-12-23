package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.component.JsonUITextSpan
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.JsonUITextStyle

/**
 * `text` の `spans`（部分ごとに装飾した文字。仕様 13 節）を、1 つの文字のかたまりとして描く。
 *
 * [linkColor] は `JsonUIComponent.Text.linkColor`（markdown では最初のリンクの部分の色）。
 * 部分ごとの見た目はコアの `JsonUITextSpan.style` が決める。リンクの部分は、押すと [onLink] に値を渡す（URL として開かない）。
 * リンクの色はノードで 1 色（`linkColor`）にそろえる（SwiftUI がリンクを 1 色でしか塗れないのに合わせる）。
 * [onLink] が `null`（`onLink` が無い）なら、リンクの部分も押せない文字として描く。
 */
@Composable
internal fun JsonUISpanText(
    spans: List<JsonUITextSpan>,
    linkColor: JsonUIColor?,
    style: JsonUITextStyle,
    defaultColor: Color,
    modifier: Modifier,
    maxLines: Int,
    onLink: ((JsonValue) -> Unit)?,
) {
    val layoutDirection = LocalLayoutDirection.current
    val fonts = LocalJsonUISettings.current.fonts
    // onLink のラムダは描き直すたびに作り直されるので、最新のものを持ち、文字列は中身が変わったときだけ組み立てる
    // （LinkAnnotation はリスナーも等価に含めるので、毎回作ると BasicText が毎回測り直す）。
    val latestOnLink by rememberUpdatedState(onLink)
    val linkable = onLink != null
    // ノードのグラデーションは、受け継ぐ部分にだけ測った範囲のブラシで付ける（段落にブラシを付けると、Android は部分の色を
    // 無視してシェーダで塗るため。測る前は最初の色）。
    val fill = rememberJsonUITextGradient(style.colorGradient)
    val brush = fill?.brush
    val base = style.compose(defaultColor, layoutDirection, fonts)
    // 縮める（minimumScaleFactor）なら、部分の字の大きさを全体に対する割合にして一緒に縮める。
    val autoSize = style.autoSize(base)
    val relative = autoSize != null
    val density = LocalDensity.current
    val annotated = remember(spans, style, linkColor, defaultColor, layoutDirection, fonts, linkable, brush, relative, density) {
        buildAnnotatedString {
            for (span in spans) {
                val resolved = span.style(style, linkColor)
                val spanStyle = resolved.compose(defaultColor, layoutDirection, fonts).toSpanStyle()
                    // ノードのグラデーションで塗る部分は、測った範囲のブラシで塗る。
                    .let { s -> if (resolved.colorGradient != null && brush != null) s.copy(brush = brush) else s }
                    .let { s -> span.backgroundColor?.let { s.copy(background = it.compose) } ?: s }
                    .let { s -> if (relative) s.relativeTo(base.fontSize, density) else s }
                val link = span.link
                if (link != null && linkable) {
                    withLink(LinkAnnotation.Clickable(tag = "link") { latestOnLink?.invoke(link) }) {
                        withStyle(spanStyle) { append(span.text) }
                    }
                } else {
                    withStyle(spanStyle) { append(span.text) }
                }
            }
        }
    }
    // 折り返した文字の枠は、いちばん長い行の幅に詰める（SwiftUI と同じ。JsonUITextHug）。
    val hug = rememberJsonUITextHug()
    BasicText(
        annotated,
        modifier.then(hug.modifier),
        style = base,
        onTextLayout = { layout ->
            hug.onTextLayout(layout)
            fill?.onTextLayout(layout)
        },
        overflow = TextOverflow.Ellipsis,
        maxLines = maxLines,
        autoSize = autoSize,
    )
}
