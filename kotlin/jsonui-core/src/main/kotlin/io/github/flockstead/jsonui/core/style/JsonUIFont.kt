package io.github.flockstead.jsonui.core.style

import io.github.flockstead.jsonui.core.JsonValue

/** 文字の書体（仕様 12 節の `fontFamily`）。 */
public sealed interface JsonUIFontFamily {
    /** JSON での書き方（`serif`、`@font/brand`）。 */
    public val rawValue: String

    /** プラットフォームの標準の書体（iOS は San Francisco、Android は Roboto など）。 */
    public data object System : JsonUIFontFamily {
        override val rawValue: String get() = "system"
    }

    /** 明朝・セリフ体（iOS は New York、Android は Noto Serif など）。 */
    public data object Serif : JsonUIFontFamily {
        override val rawValue: String get() = "serif"
    }

    /** 等幅（iOS は SF Mono、Android は Droid Sans Mono など）。 */
    public data object Monospace : JsonUIFontFamily {
        override val rawValue: String get() = "monospace"
    }

    /** 丸ゴシック（iOS は SF Pro Rounded。Android には標準が無く [System] で描く）。 */
    public data object Rounded : JsonUIFontFamily {
        override val rawValue: String get() = "rounded"
    }

    /** アプリが登録した書体（`@font/<名前>`）。登録が無ければ [System] で描き、報告しない（アプリの登録の誤りのため）。名前は正規化せず、コードポイントの並びで引く。 */
    public data class Custom(val name: String) : JsonUIFontFamily {
        override val rawValue: String get() = "@font/$name"
    }

    public companion object {
        /** `system`・`serif`・`monospace`・`rounded`・`@font/<空でない名前>` を読みます（大文字小文字を区別する）。 */
        public fun parse(text: String): JsonUIFontFamily? {
            listOf(System, Serif, Monospace, Rounded).firstOrNull { it.rawValue == text }?.let { return it }
            val prefix = "@font/"
            return if (text.startsWith(prefix) && text.length > prefix.length) Custom(text.substring(prefix.length)) else null
        }
    }
}

/** 文字の線（仕様 12 節の `textDecoration`）。 */
public enum class JsonUITextDecoration(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 線なし（名前付きのスタイルの線を消すとき）。 */
    NONE("none"),

    /** 下線。 */
    UNDERLINE("underline"),

    /** 取り消し線。 */
    STRIKETHROUGH("strikethrough"),
}

/** 行の高さの上限（pt / sp）。 */
internal const val MAX_LINE_HEIGHT: Double = 1_000.0

/** 文字の間隔の絶対値の上限（pt / sp）。 */
internal const val MAX_LETTER_SPACING: Double = 100.0

/** 書体・斜体・行の高さ・文字の間隔・線を読んで [style] に足す。 */
internal fun readFontDetails(style: JsonUITextStyle, reader: PropReader): JsonUITextStyle = style.copy(
    fontFamily = reader.fontFamily(),
    italic = reader.italic(),
    lineHeight = reader.number("lineHeight", "a number greater than 0 and up to 1000") { it > 0 && it <= MAX_LINE_HEIGHT },
    letterSpacing = reader.number("letterSpacing", "a number from -100 to 100") { kotlin.math.abs(it) <= MAX_LETTER_SPACING },
    textDecoration = reader.textDecoration(),
)

/** `fontFamily` を読む（`text` の `spans` の要素も同じ読み方）。 */
internal fun PropReader.fontFamily(): JsonUIFontFamily? =
    read("fontFamily", "system, serif, monospace, rounded or @font/<name>") { v -> v.stringValue?.let { JsonUIFontFamily.parse(it) } }

/** `italic` を読む。 */
internal fun PropReader.italic(): Boolean? = read("italic", "a boolean") { v -> (v as? JsonValue.Bool)?.value }

/** `textDecoration` を読む。 */
internal fun PropReader.textDecoration(): JsonUITextDecoration? =
    read("textDecoration", "none, underline or strikethrough") { v -> JsonUITextDecoration.entries.firstOrNull { it.rawValue == v.stringValue } }
