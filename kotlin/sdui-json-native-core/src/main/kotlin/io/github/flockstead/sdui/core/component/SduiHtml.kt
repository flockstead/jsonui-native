package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiFontFamily
import io.github.flockstead.sdui.core.style.SduiTextDecoration

/**
 * HTML の文字列を、`markdown` と同じかたまりと部分の並びにする（`html` の部品。仕様 13.7.1 節）。Swift の `SduiHtml` と同じ。
 *
 * ブラウザの組み立てをそのままなぞるのではなく、本文に使うタグだけを前から 1 回で読む。スクリプト・埋め込み・スタイルは捨て、
 * 知らないタグは中の文字だけを出す。どんな入力でも落ちず、長さに比例する手間で終わる（再帰しない）。
 */
internal object SduiHtml {
    /** 読む長さの上限（コードポイント）。超えた分は読まずに報告する。 */
    const val MAX_LENGTH: Int = 50_000

    /** 開いたままのタグの深さの上限。超えたタグは見た目を足さず、中の文字だけを出す。 */
    const val MAX_DEPTH: Int = 256

    /** 字下げの段の上限。 */
    const val MAX_INDENT: Int = 8

    fun parse(text: String, linkColor: SduiColor?, codeBackground: SduiColor?, onCapped: () -> Unit = {}): List<SduiMarkdownBlock> =
        Parser(text.codePoints().toArray(), linkColor, codeBackground, onCapped).parse()

    /** 中を文字のまま読み、丸ごと捨てるタグ。 */
    private val RAW = setOf("script", "style", "title", "textarea", "iframe", "noembed", "noframes", "xmp")

    /** 中のタグごと捨てるタグ。 */
    private val DROPPED = setOf("svg", "math", "template", "object", "applet", "select", "datalist", "video", "audio", "canvas")

    /** 中身を持たないタグ（`br`・`hr`・`img` は別に読む）。 */
    private val VOID = setOf("meta", "link", "input", "wbr", "col", "area", "base", "embed", "param", "source", "track")

    /** 前後で段落を切るタグ。 */
    private val BLOCKS = setOf(
        "p", "div", "section", "article", "header", "footer", "main", "nav", "aside", "figure", "figcaption", "address", "blockquote",
        "ul", "ol", "li", "menu", "dl", "dt", "dd", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "hgroup", "fieldset", "legend", "form",
        "details", "summary", "center", "table", "caption", "thead", "tbody", "tfoot", "tr", "td", "th", "html", "head", "body",
    )

    private val LISTS = setOf("ul", "ol", "menu")

    /** 閉じを省けるタグと、さかのぼって探すのをやめるタグ。 */
    private val IMPLIED: Map<String, Pair<Set<String>, Set<String>>> = mapOf(
        "li" to (setOf("li") to LISTS),
        "dt" to (setOf("dt", "dd") to setOf("dl")),
        "dd" to (setOf("dt", "dd") to setOf("dl")),
    )

    /** 表の区切りのタグ。 */
    private val SECTIONS = mapOf("thead" to SduiHtmlTableSection.HEAD, "tbody" to SduiHtmlTableSection.BODY, "tfoot" to SduiHtmlTableSection.FOOT)

    private val CELL_TAGS = setOf("td", "th", "caption")
    private val ROW_TAGS = CELL_TAGS + "tr"

    /** 表のタグと、開いたときに閉じるタグ（いちばん内側の表の中の、開いたままのものを全部）。`table` は何も閉じない。 */
    private val TABLE_CLOSES: Map<String, Set<String>> =
        mapOf("table" to emptySet<String>(), "tr" to ROW_TAGS) + CELL_TAGS.associateWith { CELL_TAGS } + SECTIONS.keys.associateWith { ROW_TAGS + SECTIONS.keys }

    private val TABLE_ONLY = setOf("table")

    /** 表のタグでない閉じ・閉じの省略が、越えて探さないタグ（マスの中から外のタグを閉じない）。 */
    private val TABLE_SCOPE = CELL_TAGS + "table"

    private data class Look(
        val bold: Boolean = false,
        val italic: Boolean = false,
        val strike: Boolean = false,
        val underline: Boolean = false,
        val code: Boolean = false,
        val link: String? = null,
    )

    private class ListState(val ordered: Boolean, var next: Long)

    private class Item(val list: ListState, val number: Long, val level: Int) {
        var used = false
    }

    /** 今いる所。タグを閉じると開く前のものに戻す。 */
    private data class State(
        val look: Look = Look(),
        val heading: Int = 0,
        val pre: Boolean = false,
        val level: Int = 0,
        val list: ListState? = null,
        val item: Item? = null,
        val table: TableDraft? = null,
        val section: SduiHtmlTableSection = SduiHtmlTableSection.BODY,
        /** `tr` に書いた揃え。 */
        val rowAlign: SduiAlignment? = null,
        val cell: CellDraft? = null,
    ) {
        /** 表・マスの中の初めの様子（外の見出し・コード・箇条書きは持ち込まない。飾りと字下げは引き継ぐ）。 */
        fun inside(cell: CellDraft?): State = copy(cell = cell, heading = 0, pre = false, list = null, item = null)
    }

    private class CellDraft(override val columnSpan: Int, override val rowSpan: Int, val header: Boolean, val align: SduiAlignment?) : SduiHtmlTable.Spans {
        val blocks = ArrayList<Pair<Int, Draft>>()
    }

    /** 読んでいる表。[plain] は、並べるための表（`role`）で、表にしない。 */
    private class TableDraft(val plain: Boolean) {
        val rows = ArrayList<SduiHtmlTable.Row<CellDraft>>()

        /** 今の区切りの番号。区切りのタグを開く・閉じるたびに進める。 */
        var group = 0

        /** 今の行。`tr` の外のマスは 1 行にまとめる。 */
        var row: SduiHtmlTable.Row<CellDraft>? = null

        /** `caption` と、マスの外の文字。表の前に出す。 */
        val loose = ArrayList<Pair<Int, Draft>>()

        fun addRow(section: SduiHtmlTableSection): SduiHtmlTable.Row<CellDraft> = SduiHtmlTable.Row<CellDraft>(section, group).also {
            rows += it
            row = it
        }
    }

    private class Frame(val name: String, val block: Boolean, val before: State)

    private class Run(val look: Look) {
        val text = StringBuilder()
    }

    /** 作りかけのかたまり。箇条書きは項目を足していく。 */
    private sealed interface Draft {
        class Fixed(val block: SduiMarkdownBlock) : Draft
        class Spans(val heading: Int, val runs: List<Run>) : Draft
        class ListItems(val list: ListState, val start: Long, val items: MutableList<MutableList<Run>>) : Draft
        class Table(val grid: SduiHtmlTable.Grid<CellDraft>, val texts: Map<CellDraft, List<Run>>) : Draft
    }

    private class Parser(
        private val cps: IntArray,
        private val linkColor: SduiColor?,
        private val codeBackground: SduiColor?,
        private val onCapped: () -> Unit,
    ) {
        private var p = 0
        private var state = State()
        private val frames = ArrayList<Frame>()
        private val out = ArrayList<Pair<Int, Draft>>()

        /** 今のかたまりの文字。 */
        private var runs = ArrayList<Run>()
        private var last = -1

        /** 空白の並びの見た目（次の文字の前に、空白 1 つにして置く）。無ければ `null`。 */
        private var space: Look? = null

        /** 今の置き場所の最後が項目で、まだほかのかたまりを挟んでいないときの、その項目。 */
        private var openItem: Item? = null

        /** `pre` の直後の改行 1 つ（CRLF も 1 つ）を捨てるか。[droppedReturn] は、その CR だけを捨てた後。 */
        private var dropsNewline = false
        private var droppedReturn = false

        /** `ul`・`ol` の外の `li` が使う箇条書き。 */
        private val orphans = ListState(ordered = false, next = 1)

        fun parse(): List<SduiMarkdownBlock> {
            while (p < cps.size) {
                when (cps[p]) {
                    LESS -> markup()
                    AMP -> text(reference(cps.size))
                    else -> text(cps[p++])
                }
            }
            while (frames.isNotEmpty()) pop()
            flush()
            return out.map { (level, draft) ->
                val block = finish(draft)
                if (level > 0) SduiMarkdownBlock.Indented(level, block) else block
            }
        }

        // ---- 字句 ----

        private fun at(i: Int): Int = if (i < cps.size) cps[i] else -1

        private fun markup() {
            val next = at(p + 1)
            when {
                isLetter(next) -> tag()
                next == SLASH && isLetter(at(p + 2)) -> endTag()
                next == BANG && at(p + 2) == DASH && at(p + 3) == DASH -> {
                    var q = p + 2
                    while (q < cps.size && !(cps[q] == DASH && at(q + 1) == DASH && at(q + 2) == GREATER)) q++
                    p = minOf(q + 3, cps.size)
                }
                next == BANG || next == SLASH || next == QUESTION -> skipTo(GREATER)
                else -> text(cps[p++])
            }
        }

        private fun skipTo(c: Int) {
            while (p < cps.size && cps[p] != c) p++
            if (p < cps.size) p++
        }

        /** [p] から始まる `&…;` を読んで進める。文字参照でなければ `&` だけを進める。[end] は読んでよい終わり。 */
        private fun reference(end: Int): Int {
            var q = p + 1
            val limit = minOf(end, p + MAX_REFERENCE)
            while (q < limit && cps[q] != SEMICOLON && (isLetter(cps[q]) || isDigit(cps[q]) || cps[q] == HASH)) q++
            if (q < limit && cps[q] == SEMICOLON) {
                val name = String(cps, p + 1, q - p - 1)
                val found = when {
                    name.startsWith("#x") || name.startsWith("#X") -> number(name.substring(2), 16)
                    name.startsWith("#") -> number(name.substring(1), 10)
                    else -> SduiHtmlEntities.named(name)
                }
                if (found != null) {
                    p = q + 1
                    return found
                }
            }
            p++
            return AMP
        }

        /** 番号の参照。数でなければ `null`。大きすぎる数は範囲の外（U+FFFD）にする。 */
        private fun number(digits: String, radix: Int): Int? {
            if (digits.isEmpty()) return null
            var n = 0
            for (c in digits) {
                val d = when (c) {
                    in '0'..'9' -> c - '0'
                    in 'a'..'f' -> c - 'a' + 10
                    in 'A'..'F' -> c - 'A' + 10
                    else -> return null
                }
                if (d >= radix) return null
                n = minOf(n * radix + d, 0x110000)
            }
            return SduiHtmlEntities.numbered(n)
        }

        private fun name(): String {
            val from = p
            while (p < cps.size && !isWhite(cps[p]) && cps[p] != SLASH && cps[p] != GREATER) p++
            return lower(from, p)
        }

        private fun lower(from: Int, to: Int): String {
            val s = StringBuilder()
            for (i in from until to) s.appendCodePoint(if (cps[i] in 0x41..0x5A) cps[i] + 0x20 else cps[i])
            return s.toString()
        }

        /** タグの名前の後から `>` までの属性。同じ名前は先のもの。閉じていなければ（文の終わりまで来たら）`null`。 */
        private fun attributes(): Map<String, String>? {
            val out = HashMap<String, String>()
            while (true) {
                while (p < cps.size && (isWhite(cps[p]) || cps[p] == SLASH)) p++
                if (p >= cps.size) return null
                if (cps[p] == GREATER) {
                    p++
                    return out
                }
                val from = p
                p++ // 先頭の `=` も名前の文字（HTML の決まり）。
                while (p < cps.size && !isWhite(cps[p]) && cps[p] != SLASH && cps[p] != GREATER && cps[p] != EQUALS) p++
                val name = lower(from, p)
                while (p < cps.size && isWhite(cps[p])) p++
                var value = ""
                if (at(p) == EQUALS) {
                    p++
                    while (p < cps.size && isWhite(cps[p])) p++
                    val quote = at(p)
                    if (quote == QUOTE || quote == APOSTROPHE) {
                        p++
                        var end = p
                        while (end < cps.size && cps[end] != quote) end++
                        if (end >= cps.size) {
                            p = end
                            return null
                        }
                        value = value(end)
                        p = end + 1
                    } else {
                        var end = p
                        while (end < cps.size && !isWhite(cps[end]) && cps[end] != GREATER) end++
                        value = value(end)
                    }
                }
                if (name !in out) out[name] = value
            }
        }

        /** [p] から [end] までの属性の値（文字参照を読む）。 */
        private fun value(end: Int): String {
            val s = StringBuilder()
            while (p < end) s.appendCodePoint(if (cps[p] == AMP) reference(end) else cps[p++])
            return s.toString()
        }

        // ---- タグ ----

        private fun tag() {
            p++
            val name = name()
            val attributes = attributes() ?: return
            val closed = p >= 2 && at(p - 2) == SLASH
            when (name) {
                in RAW -> skipRaw(name)
                in DROPPED -> if (!closed) skipNested(name)
                in VOID -> Unit
                "br" -> lineBreak()
                "hr" -> {
                    closeParagraph()
                    flush()
                    emit(state.level, Draft.Fixed(SduiMarkdownBlock.Divider))
                }
                "img" -> image(attributes)
                else -> open(name, attributes)
            }
        }

        private fun endTag() {
            p += 2
            val name = name()
            if (attributes() == null) return
            if (name == "br") return lineBreak()
            // 開いていない p の閉じも、段落を切る（ブラウザは空の段落を作る）。
            if (name == "p" && frames.none { it.name == "p" }) return flush()
            close({ it == name || (isHeading(name) && isHeading(it)) }, scoped(name, IMPLIED[name]?.second.orEmpty()))
        }

        /** `</name` まで（中は文字のまま）捨てる。閉じが無ければ最後まで。 */
        private fun skipRaw(name: String) {
            while (p < cps.size) {
                if (cps[p] == LESS && at(p + 1) == SLASH) {
                    val end = p + 2 + name.length
                    if (end <= cps.size && lower(p + 2, end) == name && (end == cps.size || isWhite(cps[end]) || cps[end] == SLASH || cps[end] == GREATER)) {
                        p = end
                        skipTo(GREATER)
                        return
                    }
                }
                p++
            }
        }

        /** 同じ名前の入れ子を数えて、対の閉じまで捨てる。閉じが無ければ最後まで。 */
        private fun skipNested(name: String) {
            var depth = 1
            while (p < cps.size && depth > 0) {
                if (cps[p] != LESS) {
                    p++
                    continue
                }
                val end = at(p + 1) == SLASH
                if (isLetter(at(if (end) p + 2 else p + 1))) {
                    p += if (end) 2 else 1
                    val inner = name()
                    if (attributes() == null) return
                    when {
                        inner == name && end -> depth--
                        inner == name && at(p - 2) != SLASH -> depth++
                        inner in RAW && !end -> skipRaw(inner)
                    }
                } else if (at(p + 1) == BANG) {
                    markup()
                } else {
                    p++
                }
            }
        }

        private fun open(name: String, attributes: Map<String, String>) {
            val block = name in BLOCKS
            if (block) closeParagraph()
            IMPLIED[name]?.let { (names, stops) -> close({ it in names }, scoped(name, stops)) }
            TABLE_CLOSES[name]?.let { names -> while (close({ it in names }, TABLE_ONLY)) Unit }
            if (name == "a") close({ it == "a" }, scoped(name, emptySet()))
            if (block) flush()
            val before = state
            val look = state.look
            val next = when (name) {
                "b", "strong", "th" -> state.copy(look = look.copy(bold = true))
                "i", "em", "cite", "dfn", "var" -> state.copy(look = look.copy(italic = true))
                "s", "strike", "del" -> state.copy(look = look.copy(strike = true))
                "u", "ins" -> state.copy(look = look.copy(underline = true))
                "code", "kbd", "samp", "tt" -> state.copy(look = look.copy(code = true))
                "a" -> state.copy(look = look.copy(link = attributes["href"]?.let(::link)))
                "h1", "h2", "h3", "h4", "h5", "h6" -> state.copy(heading = name[1] - '0')
                "pre" -> state.copy(pre = true)
                "blockquote", "dd" -> state.copy(level = deeper(state.level))
                in LISTS -> {
                    val ordered = name == "ol"
                    // 項目に入れずに、箇条書きのすぐ中に書いた箇条書きも 1 段下げる。
                    val level = if (state.list != null && state.item == null) deeper(state.level) else state.level
                    state.copy(list = ListState(ordered, attributes["start"]?.takeIf { ordered }?.let(::integer) ?: 1L), item = null, level = level)
                }
                "li" -> {
                    val list = state.list ?: orphans
                    if (list.ordered) attributes["value"]?.let(::integer)?.let { list.next = it }
                    val item = Item(list, list.next, state.level)
                    list.next++
                    state.copy(level = deeper(state.level), item = item)
                }
                else -> state
            }
            if (name == "pre") dropsNewline = true
            if (frames.size >= MAX_DEPTH) return
            frames += Frame(name, block, before)
            state = if (name in TABLE_CLOSES) tablePart(name, attributes, next) else next
        }

        /** 表のタグでなければ、探すのをやめるタグに表・マスを足す。 */
        private fun scoped(name: String, stops: Set<String>): Set<String> = if (name in TABLE_CLOSES) TABLE_ONLY else stops + TABLE_SCOPE

        /** 表のタグを開いた後の様子。表の外の `tr`・`td` などは、段落を切るだけ。 */
        private fun tablePart(name: String, attributes: Map<String, String>, state: State): State {
            if (name == "table") {
                val role = attributes["role"].orEmpty().trim { isWhite(it.code) }.map(::ascii).joinToString("")
                return state.inside(null).copy(table = TableDraft(role == "presentation" || role == "none"), section = SduiHtmlTableSection.BODY, rowAlign = null)
            }
            val table = state.table ?: return state
            val section = SECTIONS[name]
            return when {
                section != null -> {
                    table.group++
                    table.row = null
                    state.copy(section = section)
                }
                name == "tr" -> {
                    table.addRow(state.section)
                    state.copy(rowAlign = align(attributes))
                }
                name == "caption" -> state
                else -> {
                    val cell = CellDraft(
                        columnSpan = (attributes["colspan"]?.let(::integer) ?: 1).coerceIn(1, SduiHtmlTable.MAX_COLUMNS.toLong()).toInt(),
                        // 整数は 9 桁までなので Int に収まる。
                        rowSpan = (attributes["rowspan"]?.let(::integer) ?: 1).let { if (it < 0) 1 else it.toInt() },
                        header = name == "th",
                        align = align(attributes) ?: state.rowAlign,
                    )
                    (table.row ?: table.addRow(state.section)).cells += cell
                    state.inside(cell)
                }
            }
        }

        /** 読み終えた表を、今の置き場所に置く。表にしない形なら、マスの中身を順に置く。 */
        private fun closeTable(table: TableDraft) {
            for ((level, draft) in table.loose) emit(level, draft)
            val rows = table.rows.sortedBy { it.section }
            val cells = rows.flatMap { it.cells }
            val grid = if (table.plain) null else SduiHtmlTable.place(rows)
            val texts = HashMap<CellDraft, List<Run>>()
            if (grid == null || !cells.all { cell -> cellText(cell)?.also { texts[cell] = it } != null }) {
                for (cell in cells) for ((level, draft) in cell.blocks) emit(level, draft)
                return
            }
            if (texts.values.any { it.isNotEmpty() }) emit(state.level, Draft.Table(grid, texts))
        }

        /** マスの文字。段落・見出し・項目を改行でつなぐ。画像・表など、文字でないかたまりがあれば `null`。 */
        private fun cellText(cell: CellDraft): List<Run>? {
            val out = ArrayList<Run>()

            fun line(runs: List<Run>) {
                if (out.isNotEmpty()) out += plain("\n")
                out += runs
            }
            for ((_, draft) in cell.blocks) {
                when (draft) {
                    is Draft.Spans -> line(if (draft.heading > 0) bold(draft.runs) else draft.runs)
                    is Draft.ListItems -> draft.items.forEachIndexed { i, item ->
                        line(listOf(plain(if (draft.list.ordered) "${draft.start + i}. " else "• ")) + item)
                    }
                    is Draft.Fixed, is Draft.Table -> return null
                }
            }
            // 見出しのマスは、つなぐ改行と項目の印も太字にする。
            return if (cell.header) bold(out) else out
        }

        private fun plain(text: String): Run = Run(Look()).also { it.text.append(text) }

        private fun bold(runs: List<Run>): MutableList<Run> =
            runs.mapTo(ArrayList()) { run -> Run(run.look.copy(bold = true)).also { it.text.append(run.text) } }

        /** 今の置き場所（文書か、表のマス・表の外に出す文字）。 */
        private val sink: MutableList<Pair<Int, Draft>> get() = state.cell?.blocks ?: state.table?.loose ?: out

        private fun deeper(level: Int): Int = minOf(level + 1, MAX_INDENT)

        /** 開いている `p` を閉じる（`p` の中に段落を切るタグは入らない）。中の飾りとリンクは、開いたまま次のかたまりへ引き継ぐ。 */
        private fun closeParagraph() {
            val i = frames.indexOfLast { it.block }
            if (i < 0 || frames[i].name != "p") return
            flush()
            frames.removeAt(i)
        }

        /** 上から探して最初に [matches] するタグまで閉じる。[stops] に先に当たれば何もしない。閉じたか。 */
        private fun close(matches: (String) -> Boolean, stops: Set<String>): Boolean {
            for (i in frames.indices.reversed()) {
                if (matches(frames[i].name)) {
                    while (frames.size > i) pop()
                    return true
                }
                if (frames[i].name in stops) return false
            }
            return false
        }

        private fun pop() {
            val frame = frames.removeAt(frames.size - 1)
            if (frame.block) flush()
            val table = state.table
            state = frame.before
            when {
                table == null -> Unit
                frame.name == "table" -> closeTable(table)
                frame.name == "tr" -> table.row = null
                frame.name in SECTIONS -> {
                    table.group++
                    table.row = null
                }
            }
        }

        // ---- 文字 ----

        private fun text(c: Int) {
            if (state.pre) {
                val drops = (dropsNewline && (c == NL || c == CR)) || (droppedReturn && c == NL)
                droppedReturn = dropsNewline && c == CR
                dropsNewline = false
                if (drops) return
                // CRLF と CR は改行 1 つ。
                when {
                    c == CR -> append(NL, state.look)
                    c == NL && p >= 2 && cps[p - 1] == NL && cps[p - 2] == CR -> Unit
                    else -> append(c, state.look)
                }
            } else if (isWhite(c)) {
                white()
            } else {
                space?.let { if (last != -1 && last != NL) append(SPACE, it) }
                space = null
                append(c, state.look)
            }
        }

        private fun white() {
            if (space == null) space = state.look
        }

        private fun lineBreak() {
            space = null
            dropsNewline = false
            // かたまりの頭の改行は描かない。
            if (last != -1) append(NL, state.look)
        }

        private fun append(c: Int, look: Look) {
            val run = runs.lastOrNull()?.takeIf { it.look == look } ?: Run(look).also { runs += it }
            run.text.appendCodePoint(c)
            last = c
        }

        private fun image(attributes: Map<String, String>) {
            val alt = attributes["alt"].orEmpty().split(' ', '\t', '\n', '\r', '\u000C').filter { it.isNotEmpty() }.joinToString(" ")
            val source = address(attributes["src"].orEmpty())
            // 遅れて読み込む画像は、本物の URL を data-src に持つ（src は無いか、仮の data:）。
            val url = if (source.isEmpty() || source.startsWith("data:")) address(attributes["data-src"].orEmpty()).ifEmpty { source } else source
            if (url.isEmpty()) {
                alt.codePoints().forEach { text(it) }
                return
            }
            val style = attributes["style"].orEmpty()
            val width = stylePixels(style, "width") ?: attributes["width"]?.let(::pixels)
            val height = stylePixels(style, "height") ?: attributes["height"]?.let(::pixels)
            // 計測用の 1×1・0×0 の画像は出さない。
            if (width != null && height != null && width <= 1 && height <= 1) return
            flush()
            val image = SduiMarkdownBlock.Image(url, alt.ifEmpty { null }, width?.takeIf { it > 0 }, height?.takeIf { it > 0 }, state.look.link)
            emit(state.level, Draft.Fixed(image))
        }

        // ---- かたまり ----

        private fun emit(level: Int, draft: Draft) {
            sink += level to draft
            openItem = null
        }

        /** ためた文字を、今いる所に合ったかたまりにする。文字が無ければ何も作らない。 */
        private fun flush() {
            space = null
            val done = runs
            runs = ArrayList()
            last = -1
            if (state.pre) {
                val code = done.joinToString("") { it.text }.removeSuffix("\n")
                if (code.any { it != '\n' && it != ' ' && it != '\t' }) emit(state.level, Draft.Fixed(SduiMarkdownBlock.Code(code, null)))
                return
            }
            while (done.isNotEmpty()) {
                val text = done.last().text
                while (text.isNotEmpty() && text.last() == '\n') text.setLength(text.length - 1)
                if (text.isNotEmpty()) break
                done.removeAt(done.size - 1)
            }
            if (done.isEmpty()) return
            val item = state.item
            if (item == null) {
                emit(state.level, Draft.Spans(state.heading, done))
                return
            }
            val previous = sink.lastOrNull()
            val list = previous?.second as? Draft.ListItems
            if (item.used) {
                if (openItem === item && list != null && state.heading == 0) {
                    // 同じ項目の次の段落は、改行を挟んで続ける。
                    val body = list.items.last()
                    body += plain("\n")
                    body += done
                } else {
                    emit(state.level, Draft.Spans(state.heading, done))
                }
                return
            }
            item.used = true
            val body: MutableList<Run> = if (state.heading > 0) bold(done) else done
            val continues = list != null && list.list === item.list && previous.first == item.level &&
                (!item.list.ordered || list.start + list.items.size == item.number)
            if (continues) list.items += body else emit(item.level, Draft.ListItems(item.list, item.number, mutableListOf(body)))
            openItem = item
        }

        private fun finish(draft: Draft): SduiMarkdownBlock = when (draft) {
            is Draft.Fixed -> draft.block
            is Draft.Spans -> {
                val spans = spans(draft.runs)
                if (draft.heading > 0) SduiMarkdownBlock.Heading(draft.heading, spans) else SduiMarkdownBlock.Paragraph(spans)
            }
            is Draft.ListItems ->
                SduiMarkdownBlock.ListBlock(draft.list.ordered, if (draft.list.ordered) draft.start else 0, draft.items.map(::spans))
            is Draft.Table -> SduiMarkdownBlock.Table(
                draft.grid.columnCount,
                draft.grid.rowCount,
                draft.grid.cells.map {
                    SduiMarkdownBlock.Table.Cell(it.row, it.column, it.rowSpan, it.columnSpan, it.cell.header, it.cell.align, spans(draft.texts[it.cell].orEmpty()))
                },
            )
        }

        /** 同じ見た目の隣をつなぎ、多すぎれば残りを飾らない 1 つにまとめる（`markdown` と同じ）。 */
        private fun spans(runs: List<Run>): List<SduiTextSpan> {
            val merged = ArrayList<Run>()
            for (run in runs) {
                val head = merged.lastOrNull()?.takeIf { it.look == run.look } ?: Run(run.look).also { merged += it }
                head.text.append(run.text)
            }
            val max = SduiTextSpan.MAX_SPANS
            if (merged.size <= max) return merged.map(::span)
            onCapped()
            return merged.take(max - 1).map(::span) + SduiTextSpan(merged.drop(max - 1).joinToString("") { it.text })
        }

        private fun span(run: Run): SduiTextSpan = SduiTextSpan(
            text = run.text.toString(),
            fontWeight = if (run.look.bold) 700 else null,
            color = if (run.look.link != null) linkColor else null,
            backgroundColor = if (run.look.code) codeBackground else null,
            italic = if (run.look.italic) true else null,
            fontFamily = if (run.look.code) SduiFontFamily.Monospace else null,
            // 線は 1 つだけ引ける（取り消し線が勝つ）。
            textDecoration = when {
                run.look.strike -> SduiTextDecoration.STRIKETHROUGH
                run.look.underline -> SduiTextDecoration.UNDERLINE
                else -> null
            },
            link = run.look.link?.let { JsonValue.Str(it) },
        )
    }

    /** URL の前後の空白と、中のタブ・改行を外す（ブラウザと同じ）。`//` で始まれば `https:` を足す。 */
    private fun address(text: String): String {
        val url = text.trim { it.code <= SPACE }.filter { it != '\t' && it != '\n' && it != '\r' }
        return if (url.startsWith("//")) "https:$url" else url
    }

    /** `href`。空・スクリプトを動かす URL はリンクにしない（`null`）。 */
    private fun link(href: String): String? {
        val url = address(href)
        val scheme = url.substringBefore(':', "").map { if (it in 'A'..'Z') it + 32 else it }.joinToString("")
        return url.takeIf { it.isNotEmpty() && scheme != "javascript" && scheme != "vbscript" && scheme != "data" }
    }

    /** `start`・`value` の整数（前の空白と符号を読み、後ろの文字は捨てる）。読めない・10 桁以上は `null`。 */
    private fun integer(text: String): Long? {
        val s = text.trimStart { isWhite(it.code) }
        val digits = (if (s.startsWith("-") || s.startsWith("+")) s.substring(1) else s).takeWhile { it in '0'..'9' }
        if (digits.isEmpty() || digits.length > 9) return null
        return if (s.startsWith("-")) -digits.toLong() else digits.toLong()
    }

    /** `style` の `width: 100px` のように、px で書いた大きさ（小数は切り捨て）。無い・px でなければ `null`。 */
    private fun stylePixels(style: String, name: String): Int? {
        for (declaration in style.split(';')) {
            val key = declaration.substringBefore(':').trim { isWhite(it.code) }
            if (key.length != name.length || !key.indices.all { ascii(key[it]) == name[it] }) continue
            val value = declaration.substringAfter(':', "").trim { isWhite(it.code) }
            if (value.takeLast(2).map(::ascii) != listOf('p', 'x')) continue
            pixels(value)?.let { return it }
        }
        return null
    }

    /** マス・`tr` の横の揃え（`style` の `text-align`、無ければ `align`）。読めなければ `null`。 */
    private fun align(attributes: Map<String, String>): SduiAlignment? =
        attributes["style"].orEmpty().split(';').asReversed().firstNotNullOfOrNull { declaration ->
            // CSS と同じく、後に書いたものが勝つ。
            val name = declaration.substringBefore(':').trim { isWhite(it.code) }.map(::ascii).joinToString("")
            if (name == "text-align") alignNamed(declaration.substringAfter(':', "")) else null
        } ?: alignNamed(attributes["align"].orEmpty())

    private fun alignNamed(text: String): SduiAlignment? =
        // 後ろの `!important` は捨てる。
        when (text.trimStart { isWhite(it.code) }.map(::ascii).takeWhile { it in 'a'..'z' }.joinToString("")) {
            "left", "start", "justify" -> SduiAlignment.START
            "center" -> SduiAlignment.CENTER
            "right", "end" -> SduiAlignment.END
            else -> null
        }

    private fun ascii(c: Char): Char = if (c in 'A'..'Z') c + 32 else c

    /** `width`・`height` の px。`50%` は読まない。読めない・6 桁以上は `null`。 */
    private fun pixels(text: String): Int? {
        val s = text.trim { isWhite(it.code) }
        val digits = s.takeWhile { it in '0'..'9' }
        if (digits.isEmpty() || digits.length > 5 || s.endsWith("%")) return null
        return digits.toInt()
    }

    private fun isHeading(name: String): Boolean = name.length == 2 && name[0] == 'h' && name[1] in '1'..'6'

    private fun isLetter(c: Int): Boolean = c in 0x61..0x7A || c in 0x41..0x5A

    private fun isDigit(c: Int): Boolean = c in 0x30..0x39

    /** HTML の空白（全角の空白・改行しない空白は文字のまま残す）。 */
    private fun isWhite(c: Int): Boolean = c == SPACE || c == TAB || c == NL || c == CR || c == 0x0C

    /** `&` から `;` までの長さの上限。 */
    private const val MAX_REFERENCE = 32

    private const val TAB = 0x09
    private const val NL = 0x0A
    private const val CR = 0x0D
    private const val SPACE = 0x20
    private const val BANG = 0x21
    private const val QUOTE = 0x22
    private const val HASH = 0x23
    private const val AMP = 0x26
    private const val APOSTROPHE = 0x27
    private const val DASH = 0x2D
    private const val SLASH = 0x2F
    private const val SEMICOLON = 0x3B
    private const val LESS = 0x3C
    private const val EQUALS = 0x3D
    private const val GREATER = 0x3E
    private const val QUESTION = 0x3F
}
