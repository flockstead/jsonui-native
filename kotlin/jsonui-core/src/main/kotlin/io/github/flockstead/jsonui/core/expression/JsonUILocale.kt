package io.github.flockstead.jsonui.core.expression

import java.util.Locale

/**
 * 今の言語（BCP 47 の言語タグ。仕様 16 節）。
 *
 * ライブラリは HTTP を叩かないので、言語をサーバに伝えるのはアプリの取得係です。この型は、その値の読み方と
 * 付け方をそろえます。
 *
 * - 端末の言語は [device]。アプリ内の言語設定があれば、その値で作って上書きします。
 * - 画面とデータを取るリクエストに [HEADER_NAME]（`Accept-Language`）として [tag] を付けます。見出しを付けられない
 *   取得では [appendingQuery] で URL に `?locale=` を付けます。
 * - 同じ値を式の `env.locale` に入れます（[tag]）。言語を切り替えたら `env.locale` を変え、
 *   `reloadOn: ["env.locale"]` のデータソースを取り直させます。
 *
 * ```kotlin
 * val locale = settings.language?.let(JsonUILocale::parse) ?: JsonUILocale.device()
 * connection.setRequestProperty(JsonUILocale.HEADER_NAME, locale.tag)
 * JsonUIView(document, env = JsonValue.Object(mapOf("locale" to JsonValue.Str(locale.tag))))
 * ```
 *
 * @property tag 形をそろえた言語タグ（`ja-JP`・`zh-Hant-TW`・`en`）。
 */
public class JsonUILocale private constructor(
    public val tag: String,
) {
    /** 言語の部分（`ja-JP` なら `ja`）。 */
    public val language: String get() = tag.substringBefore('-')

    /**
     * URL に `locale=<タグ>` のクエリを付けます。前からある `locale` のクエリは外し、`#` の後ろは触りません。
     * 表は `schema/samples/locale/tags.json` の `query`。
     */
    public fun appendingQuery(url: String): String {
        val hash = url.indexOf('#')
        val rest = if (hash >= 0) url.substring(0, hash) else url
        val fragment = if (hash >= 0) url.substring(hash + 1) else null
        val mark = rest.indexOf('?')
        val path = if (mark >= 0) rest.substring(0, mark) else rest
        val query = if (mark >= 0) rest.substring(mark + 1) else ""
        val pairs =
            query
                .split('&')
                .filter { it.isNotEmpty() && it.substringBefore('=') != QUERY_NAME }
                .plus("$QUERY_NAME=$tag")
        val result = path + "?" + pairs.joinToString("&")
        return if (fragment != null) "$result#$fragment" else result
    }

    override fun equals(other: Any?): Boolean = other is JsonUILocale && other.tag == tag

    override fun hashCode(): Int = tag.hashCode()

    override fun toString(): String = tag

    public companion object {
        /** 言語タグの長さの上限（文字数）。 */
        public const val MAX_LENGTH: Int = 64

        /** 言語を伝える見出しの名前。 */
        public const val HEADER_NAME: String = "Accept-Language"

        /** 言語を伝えるクエリの名前（`?locale=ja-JP`）。見出しと両方あるときは、クエリが勝つ。 */
        public const val QUERY_NAME: String = "locale"

        /** 端末の言語が読めないときの言語。 */
        public val FALLBACK: JsonUILocale = JsonUILocale("en")

        /**
         * 言語タグを読みます。`_` は `-` に読み、大文字小文字を BCP 47 の慣習にそろえます（言語は小文字、4 文字の文字種は
         * 頭だけ大文字、2 文字の地域は大文字。`ja_jp` → `ja-JP`）。読めない（空・ASCII の英数字でない・区切りが続く・
         * 長すぎる・`und`）なら `null`。表は `schema/samples/locale/tags.json`。
         */
        public fun parse(tag: String): JsonUILocale? = normalize(tag)?.let(::JsonUILocale)

        /**
         * 端末の言語（JVM の既定のロケール。Android ではアプリごとの言語の設定も含む）。読めなければ `en`。
         * Compose で言語の切り替えに合わせて読み直すときは、`LocalConfiguration.current.locales[0]` から [parse] で作ってください。
         */
        public fun device(): JsonUILocale = parse(Locale.getDefault().toLanguageTag()) ?: FALLBACK

        /** 言語タグの形をそろえる（読めなければ `null`）。ASCII だけを見るので、端末のロケールによらない。 */
        internal fun normalize(input: String): String? {
            // 長さはコードポイントで数える（Swift の unicodeScalars と同じ）。ASCII 以外はどのみち断る。
            if (input.isEmpty() || input.codePointCount(0, input.length) > MAX_LENGTH) return null
            val subtags = input.split('-', '_')
            if (subtags.any { s -> s.length !in 1..8 || !s.all { it.isAsciiLetter() || it in '0'..'9' } }) return null
            // 1 つ目は言語（2〜8 文字の英字）。`und`（決まっていない）は言語として使えないので断る。
            val first = subtags[0]
            if (first.length < 2 || !first.all { it.isAsciiLetter() }) return null
            val language = first.asciiLower()
            if (language == "und") return null
            val out = mutableListOf(language)
            var inExtension = false
            for (subtag in subtags.drop(1)) {
                if (subtag.length == 1) inExtension = true
                out +=
                    when {
                        inExtension -> subtag.asciiLower()
                        subtag.length == 4 && subtag.all { it.isAsciiLetter() } ->
                            subtag.take(1).asciiUpper() + subtag.drop(1).asciiLower()
                        subtag.length == 2 && subtag.all { it.isAsciiLetter() } -> subtag.asciiUpper()
                        else -> subtag.asciiLower()
                    }
            }
            return out.joinToString("-")
        }

        private fun Char.isAsciiLetter(): Boolean = this in 'a'..'z' || this in 'A'..'Z'

        private fun String.asciiLower(): String = map { if (it in 'A'..'Z') it + 32 else it }.joinToString("")

        private fun String.asciiUpper(): String = map { if (it in 'a'..'z') it - 32 else it }.joinToString("")
    }
}
