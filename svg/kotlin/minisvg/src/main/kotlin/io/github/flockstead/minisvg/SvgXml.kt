package io.github.flockstead.minisvg

/** XML の要素。属性は書いた順（同じ名前は最初のもの）。 */
internal class SvgXmlElement(
    val name: String,
    val attributes: Map<String, String>,
    val children: List<SvgXmlElement>,
    /** 直下の文字と CDATA をつないだもの（`style` 要素の中身に使う）。 */
    val text: String,
    /** 場所。報告に使う。 */
    val location: SvgLocation,
)

/**
 * 要素の場所。親をたどって `svg/g[1]/path[0]`（数は親の中の要素の番号）を作る。文字列は報告するときだけ作る
 * （深い入れ子の要素ごとに長い文字列を持つと、要素の数 × 深さの分だけメモリを使うので）。
 */
internal class SvgLocation(
    val parent: SvgLocation?,
    val name: String,
    val index: Int,
) {
    /** [ancestor] がこの場所か、その祖先か（同じオブジェクトかで比べる）。 */
    fun isWithin(ancestor: SvgLocation): Boolean {
        var l: SvgLocation? = this
        while (l != null) {
            if (l === ancestor) return true
            l = l.parent
        }
        return false
    }

    override fun toString(): String {
        val parts = ArrayList<String>()
        var l: SvgLocation? = this
        while (l != null) {
            parts.add(if (l.parent == null) l.name else "${l.name}[${l.index}]")
            l = l.parent
        }
        return parts.asReversed().joinToString("/")
    }
}

/** XML として読めない。[code] が `tooLarge` なら大きすぎる。 */
internal class SvgXmlException(
    val code: SvgDocument.Issue.Code,
    val detail: String,
) : Exception(detail)

/**
 * SVG に要る分だけの小さな XML の読み手。
 *
 * DTD（`<!DOCTYPE …>`）は内部サブセットごと読み飛ばし、entity は XML の 5 つと数値の文字参照だけを解く（外のファイルを
 * 読まない・entity で膨らまない）。名前空間は解かず、名前をそのまま持つ（`svg:rect` の `svg:` だけ外す）。
 * 改行は XML の決まりどおり CR LF と CR を LF にそろえてから読む。要素・属性の名前は [MAX_NAME] 文字まで。
 * Swift の `SVGXML` と同じ規則。
 */
internal object SvgXml {
    private class Open(
        val name: String,
        val attributes: Map<String, String>,
        val location: SvgLocation,
    ) {
        val children = ArrayList<SvgXmlElement>()
        val text = StringBuilder()

        fun build() = SvgXmlElement(name, attributes, children, text.toString(), location)
    }

    /** 要素・属性の名前の長さの上限。 */
    const val MAX_NAME: Int = 256

    fun parse(source: String): SvgXmlElement {
        val s = if ('\r' in source) source.replace("\r\n", "\n").replace('\r', '\n') else source
        var i = if (s.startsWith('﻿')) 1 else 0
        val stack = ArrayList<Open>()
        var root: SvgXmlElement? = null
        var count = 0

        fun close(element: SvgXmlElement) {
            if (stack.isEmpty()) root = element else stack.last().children.add(element)
        }

        while (i < s.length) {
            if (s[i] != '<') {
                val end = s.indexOf('<', i).let { if (it < 0) s.length else it }
                stack.lastOrNull()?.text?.append(decode(s.substring(i, end)))
                i = end
                continue
            }
            when {
                s.startsWith("<!--", i) -> i = after(s, "-->", i + 4)
                s.startsWith("<![CDATA[", i) -> {
                    val end = s.indexOf("]]>", i + 9)
                    if (end < 0) throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, "CDATA")
                    stack.lastOrNull()?.text?.append(s, i + 9, end)
                    i = end + 3
                }
                s.startsWith("<!", i) -> i = skipDeclaration(s, i + 2)
                s.startsWith("<?", i) -> i = after(s, "?>", i + 2)
                s.startsWith("</", i) -> {
                    val end = nameEnd(s, i + 2)
                    checkName(i + 2, end)
                    val name = stripPrefix(s.substring(i + 2, end))
                    val j = skipSpace(s, end)
                    if (j >= s.length || s[j] != '>') throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, "</$name")
                    val top = stack.removeLastOrNull()
                    if (top == null || top.name != name) throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, "</$name>")
                    close(top.build())
                    i = j + 1
                }
                else -> {
                    if (root != null && stack.isEmpty()) throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, "second root")
                    val end = nameEnd(s, i + 1)
                    if (end == i + 1) throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, "<")
                    checkName(i + 1, end)
                    val name = stripPrefix(s.substring(i + 1, end))
                    count++
                    if (count > SvgDocument.MAX_ELEMENTS) throw SvgXmlException(SvgDocument.Issue.Code.TOO_LARGE, "elements")
                    if (stack.size >= SvgDocument.MAX_DEPTH) throw SvgXmlException(SvgDocument.Issue.Code.TOO_LARGE, "depth")
                    val attributes = LinkedHashMap<String, String>()
                    var j = end
                    var selfClosing = false
                    while (true) {
                        j = skipSpace(s, j)
                        if (j >= s.length) throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, "<$name")
                        if (s[j] == '>') {
                            j++
                            break
                        }
                        if (s.startsWith("/>", j)) {
                            j += 2
                            selfClosing = true
                            break
                        }
                        val keyEnd = nameEnd(s, j)
                        if (keyEnd == j) throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, "<$name")
                        checkName(j, keyEnd)
                        val key = s.substring(j, keyEnd)
                        j = skipSpace(s, keyEnd)
                        if (j >= s.length || s[j] != '=') throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, "$name.$key")
                        j = skipSpace(s, j + 1)
                        val quote = s.getOrNull(j)
                        if (quote != '"' && quote != '\'') throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, "$name.$key")
                        val valueEnd = s.indexOf(quote, j + 1)
                        if (valueEnd < 0) throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, "$name.$key")
                        if (key !in attributes) attributes[key] = decode(s.substring(j + 1, valueEnd))
                        j = valueEnd + 1
                    }
                    val parent = stack.lastOrNull()
                    val location = SvgLocation(parent?.location, name, parent?.children?.size ?: 0)
                    val open = Open(name, attributes, location)
                    if (selfClosing) close(open.build()) else stack.add(open)
                    i = j
                }
            }
        }
        if (stack.isNotEmpty()) throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, "<${stack.last().name}> is not closed")
        return root ?: throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, "no element")
    }

    /** `svg:rect` → `rect`。ほかの接頭辞は残す（知らない要素として読み飛ばす）。 */
    private fun stripPrefix(name: String): String = if (name.startsWith("svg:")) name.substring(4) else name

    private fun checkName(
        start: Int,
        end: Int,
    ) {
        if (end - start > MAX_NAME) throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, "name")
    }

    private fun isSpace(c: Char) = c == ' ' || c == '\t' || c == '\n' || c == '\r'

    private fun skipSpace(
        s: String,
        from: Int,
    ): Int {
        var i = from
        while (i < s.length && isSpace(s[i])) i++
        return i
    }

    private fun nameEnd(
        s: String,
        from: Int,
    ): Int {
        var i = from
        while (i < s.length) {
            val c = s[i]
            if (isSpace(c) || c == '>' || c == '/' || c == '=' || c == '<' || c == '"' || c == '\'') break
            i++
        }
        return i
    }

    private fun after(
        s: String,
        marker: String,
        from: Int,
    ): Int {
        val end = s.indexOf(marker, from)
        if (end < 0) throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, marker)
        return end + marker.length
    }

    /** `<!DOCTYPE …>` を、`[ … ]` の内部サブセットと引用符の中の `>` を含めて読み飛ばす。 */
    private fun skipDeclaration(
        s: String,
        from: Int,
    ): Int {
        var i = from
        var depth = 0
        var quote: Char? = null
        while (i < s.length) {
            val c = s[i]
            when {
                quote != null -> if (c == quote) quote = null
                c == '"' || c == '\'' -> quote = c
                c == '[' -> depth++
                c == ']' -> depth--
                c == '>' && depth <= 0 -> return i + 1
            }
            i++
        }
        throw SvgXmlException(SvgDocument.Issue.Code.INVALID_XML, "<!")
    }

    /** XML の 5 つの entity と数値の文字参照を解く。知らないものはそのまま残す。 */
    fun decode(s: String): String {
        if ('&' !in s) return s
        val out = StringBuilder(s.length)
        var i = 0
        while (i < s.length) {
            val c = s[i]
            if (c != '&') {
                out.append(c)
                i++
                continue
            }
            // `;` は近くだけ探す（`&` ばかりの長い文字で、毎回終わりまで探さないように）。
            var end = -1
            var k = i + 1
            while (k < s.length && k <= i + 12) {
                if (s[k] == ';') {
                    end = k
                    break
                }
                k++
            }
            val name = if (end >= i + 2) s.substring(i + 1, end) else null
            val replacement: String? = when {
                name == null -> null
                name == "lt" -> "<"
                name == "gt" -> ">"
                name == "amp" -> "&"
                name == "quot" -> "\""
                name == "apos" -> "'"
                name.startsWith("#x") || name.startsWith("#X") -> codePoint(name.substring(2), 16)
                name.startsWith("#") -> codePoint(name.substring(1), 10)
                else -> null
            }
            if (replacement == null || end < 0) {
                out.append(c)
                i++
            } else {
                out.append(replacement)
                i = end + 1
            }
        }
        return out.toString()
    }

    private fun codePoint(
        digits: String,
        radix: Int,
    ): String? {
        if (digits.isEmpty() || digits.length > 8) return null
        // ASCII の数字だけ（Character.digit は全角の数字も受けるので使わない）。
        val ok = digits.all { it in '0'..'9' || (radix == 16 && (it in 'a'..'f' || it in 'A'..'F')) }
        if (!ok) return null
        val value = digits.toLong(radix)
        if (value <= 0 || value > 0x10FFFF || value in 0xD800..0xDFFF) return null
        return String(Character.toChars(value.toInt()))
    }
}
