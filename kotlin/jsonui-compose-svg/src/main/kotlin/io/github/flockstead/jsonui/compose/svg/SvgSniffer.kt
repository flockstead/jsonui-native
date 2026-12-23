package io.github.flockstead.jsonui.compose.svg

/** SVG の見分け（[JsonUISvg.isSvg]）。決まりは `schema/samples/image/svg-sniff.json`。Android に依存しない（JVM のテストで回す）。 */
internal object SvgSniffer {
    /** 見る先頭のバイト数。 */
    private const val HEAD = 1024

    fun isSvg(bytes: ByteArray): Boolean {
        // 1024 バイト目で文字が切れたら、置き換え文字（U+FFFD）になる（Swift の String(decoding:as:) と同じ）。
        val text = String(bytes, 0, minOf(bytes.size, HEAD), Charsets.UTF_8)
        var i = if (text.startsWith('\uFEFF')) 1 else 0
        while (true) {
            while (i < text.length && text[i] in WHITESPACE) i++
            i =
                when {
                    text.startsWith("<?", i) -> end(text, "?>", i + 2) ?: return false
                    text.startsWith("<!--", i) -> end(text, "-->", i + 4) ?: return false
                    text.startsWith("<!DOCTYPE", i) -> doctypeEnd(text, i + 9) ?: return false
                    else -> break
                }
        }
        return text.startsWith("<svg", i) && i + 4 < text.length && (text[i + 4] in WHITESPACE || text[i + 4] == '>' || text[i + 4] == '/')
    }

    /** DOCTYPE の終わりの `>` の直後。内部サブセット（`[ … ]`。Illustrator の書き出しの `<!ENTITY …>`）は、`]` まで飛ばしてから探す。 */
    private fun doctypeEnd(
        text: String,
        from: Int,
    ): Int? {
        val close = text.indexOf('>', from).takeIf { it >= 0 } ?: return null
        val open = text.indexOf('[', from)
        if (open < 0 || open > close) return close + 1
        val subset = text.indexOf(']', open + 1).takeIf { it >= 0 } ?: return null
        return end(text, ">", subset + 1)
    }

    /** [from] から探した [close] の直後。見つからなければ `null`。 */
    private fun end(
        text: String,
        close: String,
        from: Int,
    ): Int? = text.indexOf(close, from).takeIf { it >= 0 }?.let { it + close.length }

    private const val WHITESPACE = " \t\r\n"
}
