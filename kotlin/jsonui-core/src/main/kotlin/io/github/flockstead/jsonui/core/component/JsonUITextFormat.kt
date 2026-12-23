package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.style.PropReader

/** `text` の `props.format`（仕様 13.6 節）。Swift の `JsonUITextFormat` と同じ。 */
internal enum class JsonUITextFormat(val rawValue: String) {
    /** 書いたとおりの文字（既定）。 */
    PLAIN("plain"),

    /** 文の中の Markdown の記法（太字・斜体・取り消し線・コード・リンク）だけを読む。 */
    MARKDOWN("markdown"),
}

/**
 * `text` を `props` から読む。`format: markdown` なら、`text` の文の中の記法を部分の並び（`spans`）にする（仕様 13.6 節）。
 * `spans` も書いてあれば `spans` を使い、`format` を報告する。Swift の `JsonUIComponent.Text.resolve` と同じ。
 */
internal fun PropReader.textComponent(): JsonUIComponent.Text {
    val text = text("text")
    val spans = spans()
    if (choice("format", JsonUITextFormat.entries) { it.rawValue } != JsonUITextFormat.MARKDOWN) return JsonUIComponent.Text(text, spans)
    if (spans != null) {
        reportAt("format", "spans and format: markdown cannot be used together; spans is drawn")
        return JsonUIComponent.Text(JsonUIMarkdown.prefixCountingMarks(text, Int.MAX_VALUE).unmarked, spans)
    }
    // 長さは、埋め込んだ値の印を数えずに数える（印と記号の間では切らない）。
    val source = JsonUIMarkdown.prefixCountingMarks(text, JsonUIMarkdown.MAX_LENGTH)
    if (source.cut) reportAt("text", "expected at most ${JsonUIMarkdown.MAX_LENGTH} characters")
    val linkColor = color("linkColor") ?: JsonUIComponent.Markdown.DEFAULT_LINK_COLOR
    val codeBackground = color("codeBackground") ?: JsonUIComponent.Markdown.DEFAULT_CODE_BACKGROUND
    var capped = false
    val parsed = JsonUIMarkdown.inline(source.text, linkColor, codeBackground) { capped = true }
    if (capped) reportAt("text", "expected at most ${JsonUITextSpan.MAX_SPANS} styled parts")
    // 中身が空なら、format の無い text と同じく空の文字を描く。
    if (parsed.isEmpty()) return JsonUIComponent.Text("")
    return JsonUIComponent.Text(parsed.joinToString("") { it.text }, parsed)
}
