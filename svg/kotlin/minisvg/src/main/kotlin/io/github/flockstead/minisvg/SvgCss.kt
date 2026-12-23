package io.github.flockstead.minisvg

/**
 * `style` 要素と `style` 属性の、SVG に要る分だけの CSS。
 *
 * 選択子は「要素名・`.class`・`#id`・`*` をつないだ 1 つの複合選択子」と、そのカンマ区切りだけを使う。子孫・子・兄弟の
 * 結合子、`:` の疑似クラス、`[属性]` を含む選択子の規則は読み飛ばして報告する。`@` の規則（`@media` など）も読み飛ばす。
 * Swift の `SVGCSS` と同じ規則。
 */
internal object SvgCss {
    /** 1 つの複合選択子。 */
    class Selector(
        val tag: String?,
        val id: String?,
        val classes: List<String>,
    ) {
        /** 詳細度（id の数, class の数, 要素名の数）を 1 つの数にしたもの。class は 99 個までで数える（id の桁にあふれないように）。 */
        val specificity: Int = (if (id != null) 10_000 else 0) + minOf(classes.size, 99) * 100 + (if (tag != null) 1 else 0)

        /** [ownClasses] は要素の `class`（[classList]）。要素ごとに 1 度だけ作って渡す。 */
        fun matches(
            element: SvgXmlElement,
            ownClasses: Set<String>,
        ): Boolean {
            if (tag != null && tag != element.name) return false
            if (id != null && element.attributes["id"] != id) return false
            return classes.all { it in ownClasses }
        }
    }

    class Rule(
        val selector: Selector,
        val declarations: Map<String, String>,
        /** 書いた順（同じ詳細度なら後のものが勝つ）。 */
        val order: Int,
    )

    /** 規則の数の上限（文書全体）。超えた分は読まない。 */
    const val MAX_RULES: Int = 2_000

    /** [parse] の結果。[overflow] は上限を超えて読まなかった規則があったか。 */
    class Sheet(
        val rules: List<Rule>,
        val overflow: Boolean,
    )

    fun classList(element: SvgXmlElement): Set<String> =
        element.attributes["class"]?.svgWords()?.toSet().orEmpty()

    /** `a: b; c: d` を名前（小文字）と値に分ける。`!important` は外す。 */
    fun declarations(text: String): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        for (part in stripComments(text).split(';')) {
            val colon = part.indexOf(':')
            if (colon <= 0) continue
            val name = part.substring(0, colon).svgTrim().asciiLowercase()
            var value = part.substring(colon + 1).svgTrim()
            if (value.endsWith("!important")) value = value.removeSuffix("!important").svgTrim()
            if (name.isNotEmpty() && value.isNotEmpty()) out[name] = value
        }
        return out
    }

    /**
     * スタイルシートを読む。規則は [limit] 個まで（文書全体の上限の残り）。読み飛ばした選択子は [unsupported] に入れる。
     */
    fun parse(
        text: String,
        firstOrder: Int,
        limit: Int,
        unsupported: MutableList<String>,
    ): Sheet {
        val s = stripComments(text)
        val rules = ArrayList<Rule>()
        var overflow = false
        var i = 0
        var order = firstOrder
        while (i < s.length) {
            while (i < s.length && SvgScanner.isSpace(s[i])) i++
            if (i >= s.length) break
            if (s[i] == '@') {
                // @import …; か @media … { … }。中身ごと読み飛ばす。前から 1 度だけ見る（毎回終わりまで探さない）。
                var j = i
                while (j < s.length && s[j] != ';' && s[j] != '{') j++
                i = when {
                    j >= s.length -> s.length
                    s[j] == ';' -> j + 1
                    else -> skipBlock(s, j)
                }
                continue
            }
            val open = s.indexOf('{', i)
            if (open < 0) break
            val close = s.indexOf('}', open)
            if (close < 0) break
            val selectors = s.substring(i, open)
            val decls = declarations(s.substring(open + 1, close))
            for (raw in selectors.split(',')) {
                val text0 = raw.svgTrim()
                if (text0.isEmpty()) continue
                val selector = selector(text0)
                if (selector == null) {
                    unsupported.add(text0)
                    continue
                }
                if (rules.size < limit) rules.add(Rule(selector, decls, order++)) else overflow = true
            }
            i = close + 1
        }
        return Sheet(rules, overflow)
    }

    private fun skipBlock(
        s: String,
        open: Int,
    ): Int {
        var depth = 0
        var i = open
        while (i < s.length) {
            if (s[i] == '{') depth++
            if (s[i] == '}') {
                depth--
                if (depth == 0) return i + 1
            }
            i++
        }
        return s.length
    }

    private fun stripComments(text: String): String {
        if (!text.contains("/*")) return text
        val out = StringBuilder()
        var i = 0
        while (i < text.length) {
            if (text.startsWith("/*", i)) {
                val end = text.indexOf("*/", i + 2)
                i = if (end < 0) text.length else end + 2
            } else {
                out.append(text[i])
                i++
            }
        }
        return out.toString()
    }

    /** 名前に使える文字：ASCII の英数字・`-`・`_` と、ASCII でない文字。 */
    private fun isNameChar(c: Char) = c in 'a'..'z' || c in 'A'..'Z' || c in '0'..'9' || c == '-' || c == '_' || c.code >= 0x80

    /** 複合選択子を読む。使わない形なら `null`。 */
    private fun selector(text: String): Selector? {
        if (text == "*") return Selector(null, null, emptyList())
        var tag: String? = null
        var id: String? = null
        val classes = ArrayList<String>()
        var i = 0
        fun name(): String {
            val start = i
            while (i < text.length && isNameChar(text[i])) i++
            return text.substring(start, i)
        }
        if (i < text.length && text[i] == '*') {
            i++
        } else if (i < text.length && text[i] != '.' && text[i] != '#') {
            tag = name().ifEmpty { return null }
        }
        while (i < text.length) {
            when (text[i]) {
                '.' -> {
                    i++
                    classes.add(name().ifEmpty { return null })
                }
                '#' -> {
                    i++
                    if (id != null) return null
                    id = name().ifEmpty { return null }
                }
                else -> return null
            }
        }
        return Selector(tag, id, classes)
    }
}
