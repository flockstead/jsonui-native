package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiFontFamily
import io.github.flockstead.sdui.core.style.SduiTextDecoration
import io.github.flockstead.sdui.core.style.SduiTextStyle

/** `markdown` の 1 つのかたまり（仕様 13.7 節）。Swift の `SduiMarkdownBlock` と同じ。 */
public sealed interface SduiMarkdownBlock {
    /** 段落。行の区切りはそのまま改行として描く。 */
    public data class Paragraph(val spans: List<SduiTextSpan>) : SduiMarkdownBlock

    /** 見出し。[level] は 1〜6。 */
    public data class Heading(val level: Int, val spans: List<SduiTextSpan>) : SduiMarkdownBlock

    /** 箇条書き。[ordered] なら番号付きで、最初の番号は [start]。[items] は項目ごとの部分の並び。 */
    public data class ListBlock(val ordered: Boolean, val start: Long, val items: List<List<SduiTextSpan>>) : SduiMarkdownBlock {
        /** [index] 番目（0 から）の項目の印（`•`・`3.`）。 */
        public fun marker(index: Int): String = if (ordered) "${start + index}." else "•"
    }

    /** コードのかたまり。[text] はそのまま（装飾しない）。[language] は囲みの後ろの最初の語（無ければ `null`）。 */
    public data class Code(val text: String, val language: String?) : SduiMarkdownBlock

    /** 区切り線。 */
    public data object Divider : SduiMarkdownBlock

    /**
     * 画像（`html` だけが作る。仕様 13.7.1 節）。[width]・[height] は `img` に書いた大きさ（無ければ `null`）。[link] はリンクの中の
     * 画像の URL（押すと `onLink`）。
     */
    public data class Image(val url: String, val alt: String?, val width: Int?, val height: Int?, val link: String?) : SduiMarkdownBlock {
        /** 枠の幅 ÷ 高さ（1/[MAX_ASPECT_RATIO]〜[MAX_ASPECT_RATIO]）。大きさが 2 つそろっていなければ [DEFAULT_ASPECT_RATIO]。 */
        public val aspectRatio: Double
            get() = if (width != null && height != null && width > 0 && height > 0) {
                (width.toDouble() / height).coerceIn(1 / MAX_ASPECT_RATIO, MAX_ASPECT_RATIO)
            } else {
                DEFAULT_ASPECT_RATIO
            }

        public companion object {
            /** 大きさの分からない画像の枠の幅 ÷ 高さ。 */
            public const val DEFAULT_ASPECT_RATIO: Double = 1.5

            /** 幅 ÷ 高さの上限（逆数が下限）。サーバの文字列だけで、画面に置けない大きさの枠を作らせない。 */
            public const val MAX_ASPECT_RATIO: Double = 20.0
        }
    }

    /** 表（`html` だけが作る。仕様 13.7.1 節）。[cells] は結合を解いた置き場所を持つマスで、行の順・列の順。列は 2 以上。 */
    public data class Table(val columnCount: Int, val rowCount: Int, val cells: List<Cell>) : SduiMarkdownBlock {
        /**
         * マス。[row]・[column] は 0 からの番号、[rowSpan]・[columnSpan] はまたぐ数（1 以上）。[header] は見出し（`th`）、[align] は横の揃え
         * （書いていなければ `null`。ノードの `textAlign` に従う）。
         */
        public data class Cell(
            val row: Int,
            val column: Int,
            val rowSpan: Int = 1,
            val columnSpan: Int = 1,
            val header: Boolean = false,
            val align: SduiAlignment? = null,
            val spans: List<SduiTextSpan>,
        ) {
            /** 途中で折り返すと読みにくいマスか（[SduiTableCellAppearance.keepsOneLine]）。 */
            public val keepsOneLine: Boolean get() = SduiTableCellAppearance(spans.joinToString("") { it.text }).keepsOneLine
        }
    }

    /** 字下げしたかたまり（`html` だけが作る。箇条書きの中・引用など）。[level] は段（1 から）。[block] は字下げを含まない。 */
    public data class Indented(val level: Int, val block: SduiMarkdownBlock) : SduiMarkdownBlock {
        public companion object {
            /** 1 段の字下げ（pt / dp）。 */
            public const val WIDTH: Double = 20.0
        }
    }
}

/**
 * Markdown（CommonMark の一部と、取り消し線の `~~`）を、かたまりと部分の並びにする（仕様 13.7 節）。Swift の `SduiMarkdown` と同じ。
 *
 * 文字はコードポイントで数える。記号はどれも ASCII なので、日本語・絵文字・結合文字は、そのまま文字として通す。
 */
public object SduiMarkdown {
    /** リンクの文字（`[` と `]` の間）の長さの上限（コードポイント）。超えたらリンクにしない。 */
    internal const val MAX_LINK_TEXT: Int = 500

    /** 強調の閉じから、開きを探す深さ。 */
    private const val MAX_LOOKBACK: Int = 32

    /** 文字の大きさの指定が無いときの大きさ（仕様 13 節）。 */
    private const val DEFAULT_FONT_SIZE: Double = 17.0

    /** 読む長さの上限（コードポイント）。超えた分は読まずに報告する。 */
    internal const val MAX_LENGTH: Int = 20_000

    /** 見出しの文字の大きさ（pt / sp。`level` 1〜6）。 */
    internal fun headingFontSize(level: Int): Double = when (level) {
        1 -> 28.0
        2 -> 22.0
        3 -> 20.0
        else -> 17.0
    }

    /** 見出しの文字の太さ。 */
    internal fun headingFontWeight(level: Int): Int = if (level <= 2) 700 else 600

    /** 見出しを描く文字の見た目（ノードの見た目に、見出しの大きさと太さを重ねる）。 */
    public fun headingStyle(base: SduiTextStyle, level: Int): SduiTextStyle =
        base.copy(fontSize = headingFontSize(level), fontWeight = headingFontWeight(level), maxLines = null)

    /** コードのかたまりを描く文字の見た目（等幅で、ノードの大きさより 2 小さい。下限は 1）。 */
    public fun codeStyle(base: SduiTextStyle): SduiTextStyle = base.copy(
        fontFamily = SduiFontFamily.Monospace,
        fontSize = maxOf(1.0, (base.fontSize ?: DEFAULT_FONT_SIZE) - 2),
        maxLines = null,
    )

    /**
     * [text] を読みます。リンクの部分は [linkColor] で塗り、`link` に URL の文字列を入れる。文の中のコードは等幅で
     * [codeBackground] を敷く。長さは呼ぶ側が [MAX_LENGTH] で切る。1 つの段落・見出し・項目の部分が
     * [SduiTextSpan.MAX_SPANS] を超えたら、超えた所から後ろを飾らない 1 つの部分にまとめ、[onCapped] を呼ぶ。
     */
    internal fun parse(
        text: String,
        linkColor: SduiColor?,
        codeBackground: SduiColor?,
        onCapped: () -> Unit = {},
    ): List<SduiMarkdownBlock> = BlockParser(lines(text), Inline(linkColor, codeBackground, onCapped)).parse()

    /**
     * `text` の `format: markdown`（仕様 13.6 節）: 文の中の記法だけを読み、かたまり（見出し・箇条書き・コードの囲み）は作らない。
     * 改行・行頭と行末の空白は文字のまま残す。部分が [SduiTextSpan.MAX_SPANS] を超えたら [parse] と同じくまとめて [onCapped] を呼ぶ。
     */
    internal fun inline(
        text: String,
        linkColor: SduiColor?,
        codeBackground: SduiColor?,
        onCapped: () -> Unit = {},
    ): List<SduiTextSpan> = Inline(linkColor, codeBackground, onCapped, readsValueMarks = true)
        .spans(normalized(text).codePoints().toArray())

    /**
     * 埋め込んだ値の ASCII の記号の前に置く印（U+FFFF。Unicode の非文字で、文字としては使わない）。[inline] は、印の直後の
     * ASCII の記号を、どこにあっても（コードの中・リンクの URL の中を含む）ただの文字として読み、印は描かない。
     */
    internal const val VALUE_MARK: Int = 0xFFFF

    /**
     * `${}` で埋め込んだ値 [value] を、記法として読ませない形にする（`text` の `format: markdown`。仕様 13.6 節）。
     * ASCII の記号の前に [VALUE_MARK] を置く。日本語・絵文字・結合文字・空白・改行はそのまま。Swift の `markValue` と同じ。
     */
    internal fun markValue(value: String): String {
        val out = StringBuilder(value.length)
        var i = 0
        while (i < value.length) {
            val c = value.codePointAt(i)
            if (isPunct(c)) out.appendCodePoint(VALUE_MARK)
            out.appendCodePoint(c)
            i += Character.charCount(c)
        }
        return out.toString()
    }

    /** [prefixCountingMarks] の結果。[text] は前の部分、[unmarked] はそこから印を外した文字、[cut] は切ったか。 */
    internal class MarkedPrefix(val text: String, val unmarked: String, val cut: Boolean)

    /**
     * 印（[VALUE_MARK] + ASCII の記号）を 1 文字と数えて、[max] コードポイントまでの前の部分（印と記号の間では切らない）。
     * Swift の `prefixCountingMarks` と同じ。
     */
    internal fun prefixCountingMarks(text: String, max: Int): MarkedPrefix {
        val cps = text.codePoints().toArray()
        val kept = StringBuilder()
        val unmarked = StringBuilder()
        var count = 0
        var k = 0
        while (k < cps.size && count < max) {
            if (cps[k] == VALUE_MARK && k + 1 < cps.size && isPunct(cps[k + 1])) {
                kept.appendCodePoint(cps[k])
                k++
            }
            kept.appendCodePoint(cps[k])
            unmarked.appendCodePoint(cps[k])
            k++
            count++
        }
        return MarkedPrefix(kept.toString(), unmarked.toString(), k < cps.size)
    }

    /** CRLF と CR を LF にそろえる。 */
    private fun normalized(text: String): String = text.replace("\r\n", "\n").replace('\r', '\n')

    private fun lines(text: String): List<IntArray> = normalized(text).split('\n').map { it.codePoints().toArray() }

    // ---- かたまり ----

    private class BlockParser(private val lines: List<IntArray>, private val inline: Inline) {
        private val out = mutableListOf<SduiMarkdownBlock>()
        private var i = 0

        fun parse(): List<SduiMarkdownBlock> {
            while (i < lines.size) {
                val line = lines[i]
                if (isBlank(line)) {
                    i++
                    continue
                }
                val open = fence(line)
                val head = heading(line)
                val first = item(line)
                when {
                    open != null -> code(open)
                    head != null -> {
                        out += SduiMarkdownBlock.Heading(head.first, inline.spans(head.second))
                        i++
                    }
                    isBreak(line) -> {
                        out += SduiMarkdownBlock.Divider
                        i++
                    }
                    first != null -> list(first)
                    else -> paragraph()
                }
            }
            return out
        }

        private fun paragraph() {
            val buf = mutableListOf<Int>()
            while (i < lines.size && !isBlank(lines[i]) && (buf.isEmpty() || !interrupts(lines[i]))) {
                if (buf.isNotEmpty()) buf += NL
                buf.addAll(trim(lines[i]).toList())
                i++
            }
            out += SduiMarkdownBlock.Paragraph(inline.spans(buf.toIntArray()))
        }

        private fun list(first: Item) {
            val items = mutableListOf<MutableList<Int>>()
            var current = first.content.toMutableList()
            i++
            while (i < lines.size) {
                val line = lines[i]
                val next = item(line)
                if (isBlank(line)) {
                    var k = i
                    while (k < lines.size && isBlank(lines[k])) k++
                    val after = lines.getOrNull(k)?.let { item(it) }
                    if (after != null && after.kind == first.kind && !isBreak(lines[k])) {
                        i = k
                        continue
                    }
                    break
                }
                if (next != null && !isBreak(line)) {
                    if (next.kind != first.kind) break
                    items += current
                    current = next.content.toMutableList()
                    i++
                    continue
                }
                if (interrupts(line)) break
                current += NL
                current.addAll(trim(line).toList())
                i++
            }
            items += current
            out += SduiMarkdownBlock.ListBlock(first.ordered, first.start, items.map { inline.spans(it.toIntArray()) })
        }

        private fun code(open: Fence) {
            val body = mutableListOf<String>()
            i++
            while (i < lines.size) {
                val line = lines[i]
                if (closes(line, open)) {
                    i++
                    break
                }
                // 開きの囲みの字下げ（3 つまで）だけ、各行の頭の空白を外す。
                var drop = 0
                while (drop < open.indent && drop < line.size && line[drop] == SPACE) drop++
                body += string(line, drop, line.size)
                i++
            }
            out += SduiMarkdownBlock.Code(body.joinToString("\n"), open.language)
        }

        private fun interrupts(line: IntArray): Boolean = fence(line) != null || heading(line) != null || isBreak(line) || item(line) != null
    }

    private class Fence(val char: Int, val length: Int, val indent: Int, val language: String?)

    private class Item(val kind: String, val ordered: Boolean, val start: Long, val content: IntArray)

    private fun indent(line: IntArray): Int {
        var n = 0
        while (n < line.size && (line[n] == SPACE || line[n] == TAB)) n++
        return n
    }

    private fun fence(line: IntArray): Fence? {
        val ind = indent(line)
        if (ind > 3 || ind >= line.size) return null
        val c = line[ind]
        if (c != BACKTICK && c != TILDE) return null
        var n = 0
        while (ind + n < line.size && line[ind + n] == c) n++
        if (n < 3) return null
        // 空白とタブだけを外す（Unicode の空白の決まりに依らない）。
        val info = trim(line.copyOfRange(ind + n, line.size)).let { string(it, 0, it.size) }
        if (c == BACKTICK && info.contains('`')) return null
        val language = info.split(' ', '\t').firstOrNull()?.takeIf { it.isNotEmpty() }
        return Fence(c, n, ind, language)
    }

    private fun closes(line: IntArray, open: Fence): Boolean {
        val ind = indent(line)
        if (ind > 3) return false
        var n = 0
        while (ind + n < line.size && line[ind + n] == open.char) n++
        if (n < open.length) return false
        for (k in ind + n until line.size) if (line[k] != SPACE && line[k] != TAB) return false
        return true
    }

    private fun heading(line: IntArray): Pair<Int, IntArray>? {
        val ind = indent(line)
        if (ind > 3) return null
        var n = 0
        while (ind + n < line.size && line[ind + n] == HASH) n++
        if (n !in 1..6) return null
        val rest = ind + n
        if (rest < line.size && line[rest] != SPACE && line[rest] != TAB) return null
        var content = trim(line.copyOfRange(rest, line.size))
        // 閉じの # の並び（前に空白があるか、それだけのもの）を外す。
        var end = content.size
        while (end > 0 && content[end - 1] == HASH) end--
        if (end == 0 || content[end - 1] == SPACE || content[end - 1] == TAB) content = trim(content.copyOfRange(0, end))
        return n to content
    }

    private fun isBreak(line: IntArray): Boolean {
        if (indent(line) > 3) return false
        var mark = 0
        var count = 0
        for (c in line) {
            when {
                c == SPACE || c == TAB -> continue
                (c == DASH || c == STAR || c == UNDERSCORE) && (mark == 0 || mark == c) -> {
                    mark = c
                    count++
                }
                else -> return false
            }
        }
        return count >= 3
    }

    private fun item(line: IntArray): Item? {
        val ind = indent(line)
        if (ind > 3 || ind >= line.size) return null
        val c = line[ind]
        var after: Int
        val kind: String
        var start = 0L
        val ordered: Boolean
        if (c == DASH || c == STAR || c == PLUS) {
            after = ind + 1
            kind = String(Character.toChars(c))
            ordered = false
        } else {
            var n = 0
            while (ind + n < line.size && line[ind + n] in DIGIT_0..DIGIT_9 && n < 10) n++
            if (n !in 1..9 || ind + n >= line.size) return null
            val d = line[ind + n]
            if (d != DOT && d != PAREN_CLOSE) return null
            start = string(line, ind, ind + n).toLong()
            after = ind + n + 1
            kind = String(Character.toChars(d))
            ordered = true
        }
        if (after < line.size && line[after] != SPACE && line[after] != TAB) return null
        while (after < line.size && (line[after] == SPACE || line[after] == TAB)) after++
        return Item(kind, ordered, start, trim(line.copyOfRange(after, line.size)))
    }

    // ---- 文の中 ----

    /** 文の中の部品。 */
    private sealed interface Token {
        class Text(val cps: MutableList<Int>) : Token
        class Delim(val char: Int, val length: Int, val canOpen: Boolean, val canClose: Boolean) : Token {
            /** 閉じとして使った数（使った順。内側から）。 */
            val closes = mutableListOf<Int>()

            /** 開きとして使った数（使った順。内側から）。 */
            val opens = mutableListOf<Int>()
            var left = length
        }
        class Code(val text: String) : Token
        class Link(val url: String, val children: List<Token>) : Token
    }

    /** 字句を 1 つ読んだ結果。飾らない文字（[Text.char] を [Text.count] 個）か、トークン。[next] は次に読む位置。 */
    private sealed interface Lexeme {
        val next: Int

        class Text(val char: Int, val count: Int, override val next: Int) : Lexeme
        class Found(val token: Token, override val next: Int) : Lexeme
    }

    private class Inline(
        private val linkColor: SduiColor?,
        private val codeBackground: SduiColor?,
        private val onCapped: () -> Unit,
        /** 埋め込んだ値の印（[VALUE_MARK] + ASCII の記号）を読むか（`text` の `format: markdown`）。`markdown` の部品は読まない。 */
        private val readsValueMarks: Boolean = false,
    ) {
        /** [k] が値の印（[VALUE_MARK] + ASCII の記号）の始まりか。 */
        private fun isMark(cps: IntArray, k: Int, to: Int): Boolean =
            readsValueMarks && cps[k] == VALUE_MARK && k + 1 < to && isPunct(cps[k + 1])

        /** [from] から [to] の文字から、値の印を外す（印の直後の記号だけを残す）。 */
        private fun unmarked(cps: IntArray, from: Int, to: Int): IntArray {
            val out = ArrayList<Int>(to - from)
            var k = from
            while (k < to) {
                if (isMark(cps, k, to)) k++
                out += cps[k]
                k++
            }
            return out.toIntArray()
        }

        /** 逆引用符の並び（両端まで続くもの）の始まりを、長さごとに前から並べたもの。閉じを探すのを二分探索にする。 */
        private var runs: Map<Int, IntArray> = emptyMap()

        fun spans(cps: IntArray): List<SduiTextSpan> {
            runs = backtickRuns(cps)
            val tokens = tokenize(cps, 0, cps.size, inLink = false)
            match(tokens)
            val out = mutableListOf<SduiTextSpan>()
            emit(tokens, Style(), null, out)
            return cap(merge(out))
        }

        /** 部分が多すぎるときは、上限の 1 つ前までを残し、残りの文字を飾らない 1 つの部分にまとめる（描く手間を抑える）。 */
        private fun cap(spans: List<SduiTextSpan>): List<SduiTextSpan> {
            if (spans.size <= SduiTextSpan.MAX_SPANS) return spans
            onCapped()
            val rest = spans.subList(SduiTextSpan.MAX_SPANS - 1, spans.size).joinToString("") { it.text }
            return spans.take(SduiTextSpan.MAX_SPANS - 1) + SduiTextSpan(rest)
        }

        private data class Style(val bold: Int = 0, val italic: Int = 0, val strike: Int = 0)

        private fun tokenize(cps: IntArray, from: Int, to: Int, inLink: Boolean): List<Token> {
            val tokens = mutableListOf<Token>()
            val buf = mutableListOf<Int>()
            var p = from
            while (p < to) {
                val lexeme = lex(cps, p, from, to, inLink)
                when (lexeme) {
                    is Lexeme.Text -> repeat(lexeme.count) { buf += lexeme.char }
                    is Lexeme.Found -> {
                        if (buf.isNotEmpty()) {
                            tokens += Token.Text(buf.toMutableList())
                            buf.clear()
                        }
                        tokens += lexeme.token
                    }
                }
                p = lexeme.next
            }
            if (buf.isNotEmpty()) tokens += Token.Text(buf.toMutableList())
            return tokens
        }

        /**
         * [p] から始まる字句を 1 つ読み、その結果と次の位置を返す。字句: 文字の印・`\` のエスケープ・コード・
         * 自動リンク（`<…>`）・リンク（`[…](…)`）・強調の記号・ふつうの文字。リンクの中ではリンクを読まない。
         */
        private fun lex(cps: IntArray, p: Int, from: Int, to: Int, inLink: Boolean): Lexeme {
            val c = cps[p]
            if (isMark(cps, p, to)) return Lexeme.Text(cps[p + 1], 1, p + 2)
            if (c == BACKSLASH && p + 1 < to && isPunct(cps[p + 1])) return Lexeme.Text(cps[p + 1], 1, p + 2)
            if (c == BACKTICK) {
                val n = run(cps, p, to)
                val close = codeClose(p + n, to, n)
                if (close < 0) return Lexeme.Text(BACKTICK, n, p + n)
                return Lexeme.Found(Token.Code(codeText(cps, p + n, close)), close + n)
            }
            if (c == LESS && !inLink) {
                val q = autolinkEnd(cps, p + 1, to)
                if (q >= 0) {
                    val text = Token.Text(cps.copyOfRange(p + 1, q).toMutableList())
                    return Lexeme.Found(Token.Link(string(cps, p + 1, q), listOf(text)), q + 1)
                }
            }
            if (c == BRACKET_OPEN && !inLink) {
                val link = link(cps, p, to)
                if (link != null) {
                    val (textEnd, urlFrom, urlTo) = link
                    val children = tokenize(cps, p + 1, textEnd, inLink = true)
                    match(children)
                    return Lexeme.Found(Token.Link(url(cps, urlFrom, urlTo), children), urlTo + 1)
                }
            }
            if (c == STAR || c == UNDERSCORE || c == TILDE) {
                val n = run(cps, p, to)
                // `~` は 2 つ以上続いたときだけ打ち消し線の記号。
                if (c == TILDE && n < 2) return Lexeme.Text(c, 1, p + 1)
                return Lexeme.Found(delimiter(cps, p, n, from, to), p + n)
            }
            return Lexeme.Text(c, 1, p + 1)
        }

        /**
         * [p] から [n] 個続く強調の記号。前後の文字から、開き・閉じになれるかを決める（前後が空白や端ならなれない。
         * `_` は語の中では開き・閉じにならない）。
         */
        private fun delimiter(cps: IntArray, p: Int, n: Int, from: Int, to: Int): Token.Delim {
            val c = cps[p]
            val before = if (p > from) cps[p - 1] else -1
            val after = if (p + n < to) cps[p + n] else -1
            var canOpen = after != -1 && !isSpace(after)
            var canClose = before != -1 && !isSpace(before)
            if (c == UNDERSCORE) {
                canOpen = canOpen && !isAlnum(before)
                canClose = canClose && !isAlnum(after)
            }
            return Token.Delim(c, n, canOpen, canClose)
        }

        /**
         * 強調の開きと閉じを組にする。記号ごとの積み上げで、交差する組は作らない（間の開きは捨てる）。開きは上から
         * [MAX_LOOKBACK] 個まで探す。開きと閉じのどちらかが両方になれる記号で、長さの和が 3 の倍数なら組にしない
         * （どちらも 3 の倍数のときを除く。CommonMark の「3 の規則」）。
         */
        private fun match(tokens: List<Token>) {
            // 不変条件: stacks には Delim の位置だけを積む（下の as Token.Delim は落ちない）。
            val stacks = mutableMapOf<Int, ArrayDeque<Int>>()
            for ((index, token) in tokens.withIndex()) {
                if (token !is Token.Delim) continue
                val own = stacks.getOrPut(token.char) { ArrayDeque() }
                if (token.canClose) {
                    while (token.left > 0) {
                        val found = openerDepth(token, own, tokens)
                        if (found < 0) break
                        val top = own[found]
                        val opener = tokens[top] as Token.Delim
                        val use = used(opener, token)
                        // 間にある開きは、もう閉じられない（組が交差しないように）。
                        while (own.size - 1 > found) own.removeLast()
                        for ((char, stack) in stacks) if (char != token.char) while ((stack.lastOrNull() ?: -1) > top) stack.removeLast()
                        opener.opens += use
                        opener.left -= use
                        token.closes += use
                        token.left -= use
                        if (opener.left == 0) own.removeLast()
                    }
                }
                if (token.canOpen && token.left > 0) own.addLast(index)
            }
        }

        /** [closer] と組になれる開きを、積み上げ [own]（[tokens] の添字）の上から [MAX_LOOKBACK] 個まで探し、[own] の中の位置を返す。無ければ -1。 */
        private fun openerDepth(closer: Token.Delim, own: ArrayDeque<Int>, tokens: List<Token>): Int {
            var depth = own.size - 1
            while (depth >= 0 && own.size - depth <= MAX_LOOKBACK) {
                if (pairs(tokens[own[depth]] as Token.Delim, closer)) return depth
                depth--
            }
            return -1
        }

        /** 組にした開きと閉じで使う記号の数。`~~` は 2、`*`・`_` は両方に 2 つ以上残っていれば 2（太字）、でなければ 1（斜体）。 */
        private fun used(opener: Token.Delim, closer: Token.Delim): Int =
            if (closer.char == TILDE || (opener.left >= 2 && closer.left >= 2)) 2 else 1

        private fun pairs(opener: Token.Delim, closer: Token.Delim): Boolean {
            if (closer.char == TILDE) return opener.left >= 2 && closer.left >= 2
            val both = (opener.canOpen && opener.canClose) || (closer.canOpen && closer.canClose)
            return !(both && (opener.length + closer.length) % 3 == 0 && !(opener.length % 3 == 0 && closer.length % 3 == 0))
        }

        private fun emit(tokens: List<Token>, outer: Style, link: String?, out: MutableList<SduiTextSpan>) {
            var style = outer
            for (token in tokens) {
                when (token) {
                    is Token.Text -> out += span(String(token.cps.toIntArray(), 0, token.cps.size), style, link, code = false)
                    is Token.Code -> out += span(token.text, style, link, code = true)
                    is Token.Link -> emit(token.children, style, token.url, out)
                    is Token.Delim -> {
                        for (use in token.closes) style = style.apply(token.char, use, -1)
                        if (token.left > 0) {
                            val literal = IntArray(token.left) { token.char }
                            out += span(String(literal, 0, literal.size), style, link, code = false)
                        }
                        for (use in token.opens) style = style.apply(token.char, use, +1)
                    }
                }
            }
        }

        private fun Style.apply(char: Int, use: Int, sign: Int): Style = when {
            char == TILDE -> copy(strike = strike + sign)
            use == 2 -> copy(bold = bold + sign)
            else -> copy(italic = italic + sign)
        }

        private fun span(text: String, style: Style, link: String?, code: Boolean): SduiTextSpan = SduiTextSpan(
            text = text,
            fontWeight = if (style.bold > 0) 700 else null,
            color = if (link != null) linkColor else null,
            backgroundColor = if (code) codeBackground else null,
            italic = if (style.italic > 0) true else null,
            fontFamily = if (code) SduiFontFamily.Monospace else null,
            textDecoration = if (style.strike > 0) SduiTextDecoration.STRIKETHROUGH else null,
            link = link?.let { JsonValue.Str(it) },
        )

        /** 見た目とリンクが同じ隣り合う部分をつなぐ。空の部分は捨てる（文字は StringBuilder にためて、つなぐたびに写さない）。 */
        private fun merge(spans: List<SduiTextSpan>): List<SduiTextSpan> {
            val out = mutableListOf<SduiTextSpan>()
            var head: SduiTextSpan? = null
            val text = StringBuilder()
            for (s in spans) {
                if (s.text.isEmpty()) continue
                val h = head
                if (h != null && sameLook(h, s)) {
                    text.append(s.text)
                } else {
                    if (h != null) out += h.copy(text = text.toString())
                    head = s
                    text.setLength(0)
                    text.append(s.text)
                }
            }
            head?.let { out += it.copy(text = text.toString()) }
            return out
        }

        private fun sameLook(a: SduiTextSpan, b: SduiTextSpan): Boolean = a.fontWeight == b.fontWeight && a.italic == b.italic &&
            a.textDecoration == b.textDecoration && a.fontFamily == b.fontFamily && a.backgroundColor == b.backgroundColor &&
            a.color == b.color && a.link == b.link && a.fontSize == b.fontSize

        private fun run(cps: IntArray, p: Int, to: Int): Int {
            var n = 0
            while (p + n < to && cps[p + n] == cps[p]) n++
            return n
        }

        /**
         * 長さ [n] の逆引用符の並びで閉じる位置（[from] 以降で最初の、ちょうど [n] の並び）。無ければ -1。
         * [from] は開きの並びの直後なので、そこから先の並びは両端まで続く並びだけ。表を引くだけにして、長い入力でも
         * 開きの数 × 文字数の時間をかけない。
         */
        private fun codeClose(from: Int, to: Int, n: Int): Int {
            val starts = runs[n] ?: return -1
            var lo = 0
            var hi = starts.size
            while (lo < hi) {
                val mid = (lo + hi) ushr 1
                if (starts[mid] < from) lo = mid + 1 else hi = mid
            }
            if (lo >= starts.size) return -1
            val k = starts[lo]
            return if (k + n <= to) k else -1
        }

        private fun backtickRuns(cps: IntArray): Map<Int, IntArray> {
            val out = HashMap<Int, MutableList<Int>>()
            var k = 0
            while (k < cps.size) {
                if (isMark(cps, k, cps.size)) {
                    k += 2
                } else if (cps[k] == BACKTICK) {
                    val m = run(cps, k, cps.size)
                    out.getOrPut(m) { mutableListOf() } += k
                    k += m
                } else {
                    k++
                }
            }
            return out.mapValues { it.value.toIntArray() }
        }

        /** 文の中のコードの中身。改行は空白にし、両端が空白で中身が空白だけでなければ、1 つずつ外す。 */
        private fun codeText(cps: IntArray, from: Int, to: Int): String {
            val body = unmarked(cps, from, to).map { if (it == NL) SPACE else it }
            val trimmed = if (body.size >= 2 && body.first() == SPACE && body.last() == SPACE && body.any { it != SPACE }) {
                body.subList(1, body.size - 1)
            } else {
                body
            }
            return String(trimmed.toIntArray(), 0, trimmed.size)
        }

        /** `<scheme:…>` の `>` の位置。読めなければ -1。 */
        private fun autolinkEnd(cps: IntArray, from: Int, to: Int): Int {
            var q = from
            while (q < to && cps[q] != GREATER && cps[q] != LESS && !isSpace(cps[q])) {
                // 埋め込んだ値の入った <…> は、自動のリンクにしない（値が URL を作らないように）。
                if (readsValueMarks && cps[q] == VALUE_MARK) return -1
                q++
            }
            if (q >= to || cps[q] != GREATER) return -1
            // 名前（英字で始まり、英数字・+ . - が 2〜32 文字）と : が要る。
            var k = from
            if (k >= q || !isAsciiLetter(cps[k])) return -1
            while (k < q && (isAlnum(cps[k]) || cps[k] == PLUS || cps[k] == DOT || cps[k] == DASH)) k++
            val scheme = k - from
            if (scheme < 2 || scheme > 32 || k >= q || cps[k] != COLON) return -1
            return q
        }

        /**
         * `[文字](URL)` の `]`・URL の始まり・`)` の位置。読めなければ `null`。リンクの文字は [MAX_LINK_TEXT] コードポイントまで
         * （閉じの無い `[` が並んでも、`[` の数 × 文字数の時間をかけない）。
         */
        private fun link(cps: IntArray, open: Int, to: Int): Triple<Int, Int, Int>? {
            var level = 1
            var k = open + 1
            var closed = false
            while (k < to && k - open - 1 <= MAX_LINK_TEXT) {
                val c = cps[k]
                when {
                    isMark(cps, k, to) -> {
                        k += 2
                        continue
                    }
                    // `\` が飛ばすのは直後の ASCII の記号だけ。値の印（U+FFFF）は記号でないので飛ばさず、次の周で印として読む
                    // （飛ばすと印の後ろの値の `]` がリンクを閉じ、印が文字として残る）。
                    c == BACKSLASH && k + 1 < to && isPunct(cps[k + 1]) -> {
                        k += 2
                        continue
                    }
                    c == BACKTICK -> {
                        val n = run(cps, k, to)
                        val close = codeClose(k + n, to, n)
                        k = if (close >= 0) close + n else k + n
                        continue
                    }
                    c == BRACKET_OPEN -> level++
                    c == BRACKET_CLOSE -> {
                        level--
                        if (level == 0) {
                            closed = true
                            break
                        }
                    }
                }
                k++
            }
            if (!closed || k + 1 >= to || cps[k + 1] != PAREN_OPEN) return null
            val urlFrom = k + 2
            var r = urlFrom
            while (r < to && cps[r] != PAREN_CLOSE) {
                if (isMark(cps, r, to)) {
                    r += 2
                    continue
                }
                if (isSpace(cps[r]) || cps[r] == LESS || cps[r] == PAREN_OPEN) return null
                r++
            }
            if (r >= to) return null
            return Triple(k, urlFrom, r)
        }

        /** リンクの URL の文字（値の印は外す）。 */
        private fun url(cps: IntArray, from: Int, to: Int): String {
            val out = unmarked(cps, from, to)
            return String(out, 0, out.size)
        }
    }

    // ---- 文字の種類（どれも ASCII と全角の空白だけで決め、Unicode の版に依らない） ----

    private const val NL = 0x0A
    private const val TAB = 0x09
    private const val SPACE = 0x20
    private const val IDEOGRAPHIC_SPACE = 0x3000
    private const val HASH = '#'.code
    private const val STAR = '*'.code
    private const val UNDERSCORE = '_'.code
    private const val TILDE = '~'.code
    private const val DASH = '-'.code
    private const val PLUS = '+'.code
    private const val DOT = '.'.code
    private const val COLON = ':'.code
    private const val BACKTICK = '`'.code
    private const val BACKSLASH = '\\'.code
    private const val LESS = '<'.code
    private const val GREATER = '>'.code
    private const val BRACKET_OPEN = '['.code
    private const val BRACKET_CLOSE = ']'.code
    private const val PAREN_OPEN = '('.code
    private const val PAREN_CLOSE = ')'.code
    private const val DIGIT_0 = '0'.code
    private const val DIGIT_9 = '9'.code

    private fun isSpace(c: Int): Boolean = c == SPACE || c == TAB || c == NL || c == IDEOGRAPHIC_SPACE

    private fun isAsciiLetter(c: Int): Boolean = c in 'a'.code..'z'.code || c in 'A'.code..'Z'.code

    private fun isAlnum(c: Int): Boolean = isAsciiLetter(c) || c in DIGIT_0..DIGIT_9

    private fun isPunct(c: Int): Boolean = c in 0x21..0x2F || c in 0x3A..0x40 || c in 0x5B..0x60 || c in 0x7B..0x7E

    private fun isBlank(line: IntArray): Boolean = line.all { it == SPACE || it == TAB }

    private fun trim(line: IntArray): IntArray {
        var a = 0
        var b = line.size
        while (a < b && (line[a] == SPACE || line[a] == TAB)) a++
        while (b > a && (line[b - 1] == SPACE || line[b - 1] == TAB)) b--
        return line.copyOfRange(a, b)
    }

    private fun string(cps: IntArray, from: Int, to: Int): String = String(cps, from, to - from)
}
