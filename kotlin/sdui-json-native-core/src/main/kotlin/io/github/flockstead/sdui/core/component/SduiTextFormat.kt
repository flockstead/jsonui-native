package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.style.PropReader

/** `text` の `props.format`（仕様 13.6 節）。Swift の `SduiTextFormat` と同じ。 */
internal enum class SduiTextFormat(val rawValue: String) {
    /** 書いたとおりの文字（既定）。 */
    PLAIN("plain"),

    /** 文の中の Markdown の記法（太字・斜体・取り消し線・コード・リンク）だけを読む。 */
    MARKDOWN("markdown"),
}

/**
 * `text` を `props` から読む。`format: markdown` なら、`text` の文の中の記法を部分の並び（`spans`）にする（仕様 13.6 節）。
 * `spans` も書いてあれば `spans` を使い、`format` を報告する。Swift の `SduiComponent.Text.resolve` と同じ。
 */
internal fun PropReader.textComponent(): SduiComponent.Text {
    val text = text("text")
    val spans = spans()
    if (choice("format", SduiTextFormat.entries) { it.rawValue } != SduiTextFormat.MARKDOWN) return SduiComponent.Text(text, spans)
    if (spans != null) {
        reportAt("format", "spans and format: markdown cannot be used together; spans is drawn")
        return SduiComponent.Text(SduiMarkdown.prefixCountingMarks(text, Int.MAX_VALUE).unmarked, spans)
    }
    // 長さは、埋め込んだ値の印を数えずに数える（印と記号の間では切らない）。
    val source = SduiMarkdown.prefixCountingMarks(text, SduiMarkdown.MAX_LENGTH)
    if (source.cut) reportAt("text", "expected at most ${SduiMarkdown.MAX_LENGTH} characters")
    val linkColor = color("linkColor") ?: SduiComponent.Markdown.DEFAULT_LINK_COLOR
    val codeBackground = color("codeBackground") ?: SduiComponent.Markdown.DEFAULT_CODE_BACKGROUND
    var capped = false
    val parsed = SduiMarkdown.inline(source.text, linkColor, codeBackground) { capped = true }
    if (capped) reportAt("text", "expected at most ${SduiTextSpan.MAX_SPANS} styled parts")
    // 中身が空なら、format の無い text と同じく空の文字を描く。
    if (parsed.isEmpty()) return SduiComponent.Text("")
    return SduiComponent.Text(parsed.joinToString("") { it.text }, parsed)
}
