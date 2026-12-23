package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction

/**
 * URL から開く画面の対応表（アプリの骨格の `links`。仕様 18.2 節）。ディープリンク・アプリのリンク・プッシュ通知の URL から、
 * `navigate` の行き先（`route`・`params`・`presentation`）を決める。表をサーバから配れば、新しい画面へのリンクを足すのに
 * アプリを出し直さなくてよい。
 *
 * ```json
 * [ { "pattern": "/items/{id}", "route": "item", "params": { "id": "{id}" } },
 *   { "pattern": "/news", "route": "news", "presentation": "modal" } ]
 * ```
 *
 * アプリは受け取った URL を [match] に渡し、返った行き先をナビゲーションのホストに渡す。当たらなければ `null`（アプリが決める）。
 * URL は自前で分けて読む（OS の URL の型の違いで結果が変わらないように）。Swift の `JsonUIDeepLinks` と同じ。
 */
@ConsistentCopyVisibility
public data class JsonUIDeepLinks internal constructor(
    /** 読めた対応（書いた順。[MAX_LINKS] まで）。 */
    val links: List<Link>,
    /** パースの途中で見つかった問題（場所は `links.<添字>.<キー>`）。アプリの骨格から読んだときは空で、報告は `JsonUIAppDocument.issues` に入る。 */
    val issues: List<JsonUIIssue>,
) {
    /** 1 つの対応。 */
    @ConsistentCopyVisibility
    public data class Link internal constructor(
        /** URL のパスのパターン（`/items/{id}`）。 */
        val pattern: String,
        /** 開く画面の `route`。 */
        val route: String,
        /** 開く画面の `params` のひな形（文字列の中の `{名前}` を、URL から取った値に置き換える）。 */
        val params: JsonValue,
        /** 開き方。 */
        val presentation: JsonUIPresentation,
        internal val segments: List<Segment>,
    )

    /** パターンの 1 区切り。[capture] が真ならどんな区切りにも当たり、その値を [text] の名前で取る。偽なら [text] と同じ区切り。 */
    internal data class Segment(val text: String, val capture: Boolean)

    /** URL から決めた行き先（[match] が作る）。 */
    @ConsistentCopyVisibility
    public data class Target internal constructor(
        /** 開く画面の `route`。 */
        val route: String,
        /** 開く画面の `params`（ひな形の `{名前}` を置き換えたもの）。 */
        val params: JsonValue = JsonValue.Null,
        /** 開き方。 */
        val presentation: JsonUIPresentation = JsonUIPresentation.Push(),
    )

    /**
     * [url] に当たる最初の対応から、行き先を決めます。当たる対応が無い・URL が読めない・最初に当たった対応の `route` を
     * [canOpen] が断ったときは `null`（仕様 18.2 節）。
     *
     * - `http`・`https` の URL はパスだけを見る（ホストは見ない。どのホストの URL を渡すかはアプリが決める）。ほかのスキームの
     *   URL（`myapp://items/1`）は、`//` の後のホストの部分をパスの最初の区切りとして見る（`/items/1`）。`/` で始まる文字列は
     *   パスとして読む。
     * - パスは `/` で区切り、空の区切りは数えない（末尾の `/`・続く `/` を無視）。区切りごとにパーセントエンコードを解いてから、
     *   大文字小文字を区別して比べる。`#` からは見ない。
     * - `?` からのクエリの値も名前で取れる（`+` は空白。同じ名前はパスで取った値が先、クエリの中では先のもの）。
     */
    public fun match(url: String, canOpen: (String) -> Boolean = { true }): Target? {
        val request = request(url) ?: return null
        for (link in links) {
            val values = capture(link.segments, request.first) ?: continue
            if (!canOpen(link.route)) return null
            for ((key, value) in request.second) values.putIfAbsent(key, value)
            return Target(link.route, fill(link.params, values), link.presentation)
        }
        return null
    }

    public companion object {
        /** 読む対応の数の上限。 */
        public const val MAX_LINKS: Int = 100

        /** 対応の無い表。 */
        public val EMPTY: JsonUIDeepLinks = JsonUIDeepLinks(emptyList(), emptyList())

        private val LINK_KEYS = setOf("pattern", "route", "params", "presentation")
        private const val SLASH = '/'.code.toByte()
        private const val QUESTION = '?'.code.toByte()
        private const val HASH = '#'.code.toByte()
        private const val COLON = ':'.code.toByte()
        private const val AMPERSAND = '&'.code.toByte()
        private const val EQUALS = '='.code.toByte()
        private const val OPEN_BRACE = '{'.code.toByte()
        private const val CLOSE_BRACE = '}'.code.toByte()

        /** `links` の配列の JSON のテキストから読みます。JSON として不正なときだけ例外を投げます。 */
        public fun parse(json: String): JsonUIDeepLinks = parse(JsonValue.parse(json))

        /** `links` の配列の JSON のバイト列（UTF-8）から読みます。JSON として不正なときだけ例外を投げます。 */
        public fun parse(bytes: ByteArray): JsonUIDeepLinks = parse(JsonValue.parse(bytes))

        /**
         * `links` の値（対応の配列）を読みます。`null` なら空。配列でなければ `invalidApp@links` を報告して空。
         * 読めない対応は報告して読み飛ばします（仕様 18.2 節）。
         */
        public fun parse(value: JsonValue?): JsonUIDeepLinks {
            val issues = mutableListOf<JsonUIIssue>()
            val links = parseLinks(value, issues)
            return JsonUIDeepLinks(links, issues.toList())
        }

        internal fun parseLinks(value: JsonValue?, issues: MutableList<JsonUIIssue>): List<Link> {
            if (value == null || value == JsonValue.Null) return emptyList()
            val items = value.arrayValue ?: run {
                issues += invalidApp("links", "links must be an array")
                return emptyList()
            }
            val links = mutableListOf<Link>()
            items.forEachIndexed { i, item ->
                val link = parseLink(item, "links.$i", issues) ?: return@forEachIndexed
                // 上限を超えた分は読み飛ばす（形の誤りは上限より先に、その場所に報告する）。
                if (links.size >= MAX_LINKS) {
                    issues += invalidApp("links.$i", "an app can have at most $MAX_LINKS links")
                    return@forEachIndexed
                }
                links += link
            }
            return links
        }

        private fun invalidApp(location: String, message: String) = JsonUIIssue(JsonUIIssue.Code.INVALID_APP, location, message)

        private fun parseLink(value: JsonValue, location: String, issues: MutableList<JsonUIIssue>): Link? {
            val f = value.objectValue ?: run {
                issues += invalidApp(location, "a link must be an object")
                return null
            }
            for (key in f.keys.sorted()) if (key !in LINK_KEYS) issues += invalidApp("$location.$key", "unknown key '$key'")
            val pattern = f["pattern"]?.stringValue
            val segments = pattern?.let(::parsePattern)
            if (segments == null) issues += invalidApp("$location.pattern", "pattern must be a path like '/items/{id}'")
            val route = f["route"]?.stringValue?.takeIf { it.isNotEmpty() }
            if (route == null) issues += invalidApp("$location.route", "a link needs a non-empty 'route'")
            var presentation: JsonUIPresentation = JsonUIPresentation.Push()
            f["presentation"]?.takeIf { it != JsonValue.Null }?.let { p ->
                val read = p.stringValue?.let { JsonUIPresentation.of(it) }
                if (read != null) {
                    presentation = read
                } else {
                    issues += invalidApp("$location.presentation", "presentation must be 'push', 'modal', 'sheet' or 'root'")
                }
            }
            if (pattern == null || segments == null || route == null) return null
            return Link(pattern, route, f["params"] ?: JsonValue.Null, presentation, segments)
        }

        /**
         * パターンを区切りに分けます。`/` で始まらない・`?`・`#` を含む・`{名前}` の形でない `{`・`}` がある・同じ名前を 2 回取る・
         * パーセントエンコードが壊れているなら `null`。空の区切り（続く `/`・末尾の `/`）は数えない。
         */
        internal fun parsePattern(pattern: String): List<Segment>? {
            val bytes = utf8(pattern)
            if (bytes.firstOrNull() != SLASH || QUESTION in bytes || HASH in bytes) return null
            val segments = mutableListOf<Segment>()
            val names = mutableSetOf<String>()
            for (raw in split(bytes, 0, bytes.size, SLASH)) {
                if (raw.isEmpty()) continue
                if (OPEN_BRACE in raw || CLOSE_BRACE in raw) {
                    if (raw.size < 3 || raw.first() != OPEN_BRACE || raw.last() != CLOSE_BRACE) return null
                    val name = captureName(raw.copyOfRange(1, raw.size - 1)) ?: return null
                    if (!names.add(name)) return null
                    segments += Segment(name, capture = true)
                } else {
                    segments += Segment(decode(raw, plusIsSpace = false) ?: return null, capture = false)
                }
            }
            return segments
        }

        /** URL を、解いたパスの区切りとクエリ（名前と値の組。書いた順）に分ける。読めなければ `null`。 */
        internal fun request(url: String): Pair<List<String>, List<Pair<String, String>>>? {
            val all = utf8(url)
            var end = all.indexOf(HASH).takeIf { it >= 0 } ?: all.size
            var queryStart = -1
            all.indexOfFirstIn(0, end, QUESTION).takeIf { it >= 0 }?.let {
                queryStart = it + 1
                end = it
            }
            val path: ByteArray
            if (end > 0 && all[0] == SLASH) {
                path = all.copyOfRange(0, end)
            } else {
                // スキーム（英字で始まり、英数字・`+`・`-`・`.`）の後に `://` が続くものだけを読む。
                val colon = all.indexOfFirstIn(0, end, COLON)
                if (colon < 0 || colon + 3 > end || all[colon + 1] != SLASH || all[colon + 2] != SLASH) return null
                if (!isScheme(all, colon)) return null
                val scheme = all.copyOfRange(0, colon).decodeToString().lowercase()
                val rest = all.copyOfRange(colon + 3, end)
                path = if (scheme == "http" || scheme == "https") {
                    val slashAt = rest.indexOf(SLASH).takeIf { it >= 0 } ?: rest.size
                    rest.copyOfRange(slashAt, rest.size)
                } else {
                    // ホストの部分を最初の区切りにする（`myapp://items/1` は `/items/1`）。
                    byteArrayOf(SLASH) + rest
                }
            }
            val segments = mutableListOf<String>()
            for (raw in split(path, 0, path.size, SLASH)) {
                if (raw.isEmpty()) continue
                segments += decode(raw, plusIsSpace = false) ?: return null
            }
            val query = mutableListOf<Pair<String, String>>()
            if (queryStart >= 0) {
                val queryEnd = all.indexOf(HASH).takeIf { it >= 0 } ?: all.size
                for (pair in split(all, queryStart, queryEnd, AMPERSAND)) {
                    if (pair.isEmpty()) continue
                    val eq = pair.indexOf(EQUALS)
                    // 解けない組と、名前が空の組は読み飛ばす。
                    val key = decode(if (eq >= 0) pair.copyOfRange(0, eq) else pair, plusIsSpace = true) ?: continue
                    if (key.isEmpty()) continue
                    val value = if (eq >= 0) decode(pair.copyOfRange(eq + 1, pair.size), plusIsSpace = true) ?: continue else ""
                    query += key to value
                }
            }
            return segments to query
        }

        /** パターンの区切りがパスの区切りにちょうど当たれば、取った値（名前 → 値）。当たらなければ `null`。 */
        internal fun capture(segments: List<Segment>, path: List<String>): MutableMap<String, String>? {
            if (segments.size != path.size) return null
            val values = mutableMapOf<String, String>()
            for ((segment, part) in segments.zip(path)) {
                if (segment.capture) {
                    values[segment.text] = part
                } else if (segment.text != part) {
                    // 正規化せずに比べる（Swift もバイトで比べる）。
                    return null
                }
            }
            return values
        }

        /**
         * ひな形の文字列の `{名前}` を置き換える。文字列がちょうど `{名前}` なら、その値（取っていなければ `null`）。文字列の一部なら
         * 値の文字列（取っていなければ空文字）。名前の形でない `{…}` はそのまま。配列・オブジェクトの中も置き換える。
         */
        internal fun fill(template: JsonValue, values: Map<String, String>): JsonValue = when (template) {
            is JsonValue.Str -> {
                val s = template.value
                val whole = if (s.length >= 3 && s.first() == '{' && s.last() == '}') captureName(s.substring(1, s.length - 1)) else null
                if (whole != null) {
                    values[whole]?.let { JsonValue.Str(it) } ?: JsonValue.Null
                } else {
                    val out = StringBuilder()
                    var i = 0
                    while (i < s.length) {
                        val close = if (s[i] == '{') s.indexOf('}', i + 1) else -1
                        val name = if (close >= 0) captureName(s.substring(i + 1, close)) else null
                        if (name != null) {
                            out.append(values[name] ?: "")
                            i = close + 1
                        } else {
                            out.append(s[i])
                            i += 1
                        }
                    }
                    JsonValue.Str(out.toString())
                }
            }
            is JsonValue.Array -> JsonValue.Array(template.items.map { fill(it, values) })
            is JsonValue.Object -> JsonValue.Object(template.fields.mapValues { fill(it.value, values) })
            else -> template
        }

        /**
         * UTF-8 のバイト列にする。対のないサロゲートは U+FFFD にする（`encodeToByteArray` は `?` にするので、クエリの区切りに
         * 化けてしまう。Swift の `String` は対のないサロゲートを持てず、U+FFFD になる）。
         */
        internal fun utf8(text: String): ByteArray {
            val out = StringBuilder(text.length)
            var i = 0
            while (i < text.length) {
                val c = text[i]
                when {
                    c.isHighSurrogate() && i + 1 < text.length && text[i + 1].isLowSurrogate() -> {
                        out.append(c).append(text[i + 1])
                        i += 2
                        continue
                    }
                    c.isSurrogate() -> out.append('\uFFFD')
                    else -> out.append(c)
                }
                i += 1
            }
            return out.toString().encodeToByteArray()
        }

        private fun ByteArray.indexOfFirstIn(from: Int, to: Int, b: Byte): Int {
            for (i in from until to) if (this[i] == b) return i
            return -1
        }

        private fun split(bytes: ByteArray, from: Int, to: Int, separator: Byte): List<ByteArray> {
            val parts = mutableListOf<ByteArray>()
            var start = from
            for (i in from until to) {
                if (bytes[i] == separator) {
                    parts += bytes.copyOfRange(start, i)
                    start = i + 1
                }
            }
            parts += bytes.copyOfRange(start, to)
            return parts
        }

        private fun isAlpha(b: Byte): Boolean = b in 0x41..0x5A || b in 0x61..0x7A

        private fun isDigit(b: Byte): Boolean = b in 0x30..0x39

        /** 名前（英字か `_` で始まり、英数字と `_`）なら、その文字列。 */
        private fun captureName(bytes: ByteArray): String? {
            val first = bytes.firstOrNull() ?: return null
            if (!isAlpha(first) && first != '_'.code.toByte()) return null
            if (!bytes.all { isAlpha(it) || isDigit(it) || it == '_'.code.toByte() }) return null
            return bytes.decodeToString()
        }

        /** 文字の並びが名前の形なら、その文字列。 */
        private fun captureName(text: String): String? = if (text.all { it.code < 0x80 }) captureName(text.encodeToByteArray()) else null

        private fun isScheme(bytes: ByteArray, end: Int): Boolean {
            if (end == 0 || !isAlpha(bytes[0])) return false
            for (i in 0 until end) {
                val b = bytes[i]
                if (!isAlpha(b) && !isDigit(b) && b != '+'.code.toByte() && b != '-'.code.toByte() && b != '.'.code.toByte()) return false
            }
            return true
        }

        private fun hexValue(b: Byte): Int = when (b.toInt()) {
            in 0x30..0x39 -> b - 0x30
            in 0x41..0x46 -> b - 0x41 + 10
            in 0x61..0x66 -> b - 0x61 + 10
            else -> -1
        }

        /** パーセントエンコードを解く（[plusIsSpace] なら `+` は空白）。`%` の後に 16 進の 2 桁が無い・UTF-8 として読めないなら `null`。 */
        internal fun decode(bytes: ByteArray, plusIsSpace: Boolean): String? {
            val out = java.io.ByteArrayOutputStream(bytes.size)
            var i = 0
            while (i < bytes.size) {
                val b = bytes[i]
                if (b == '%'.code.toByte()) {
                    if (i + 2 >= bytes.size) return null
                    val high = hexValue(bytes[i + 1])
                    val low = hexValue(bytes[i + 2])
                    if (high < 0 || low < 0) return null
                    out.write(high shl 4 or low)
                    i += 3
                } else {
                    out.write(if (plusIsSpace && b == '+'.code.toByte()) 0x20 else b.toInt())
                    i += 1
                }
            }
            // 読めない並び（途中で切れた文字・サロゲートの符号など）は読み替えずに断る。
            val decoder = Charsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
            return try {
                decoder.decode(ByteBuffer.wrap(out.toByteArray())).toString()
            } catch (_: CharacterCodingException) {
                null
            }
        }
    }
}
