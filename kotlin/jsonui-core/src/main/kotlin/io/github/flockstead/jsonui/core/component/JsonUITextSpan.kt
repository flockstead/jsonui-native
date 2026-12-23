package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.JsonUIFontFamily
import io.github.flockstead.jsonui.core.style.JsonUITextDecoration
import io.github.flockstead.jsonui.core.style.JsonUITextStyle
import io.github.flockstead.jsonui.core.style.PropReader
import io.github.flockstead.jsonui.core.style.fontFamily
import io.github.flockstead.jsonui.core.style.italic
import io.github.flockstead.jsonui.core.style.textDecoration

/**
 * `text` の `spans` の 1 つ（部分ごとに装飾した文字。仕様 13 節）。Swift の `JsonUITextSpan` と同じ。
 *
 * どの見た目も `null` は「指定なし」で、ノードの `props` の文字の見た目（[JsonUITextStyle]）をそのまま使う。
 */
public data class JsonUITextSpan(
    /** この部分の文字。数値・bool は `${}` の埋め込みと同じ形で文字にする。 */
    val text: String,
    /** 文字の大きさ（pt / sp）。 */
    val fontSize: Double? = null,
    /** 文字の太さ。100〜900（100 刻み）。 */
    val fontWeight: Int? = null,
    /** 文字の色。リンクの部分の色は [JsonUIComponent.Text.linkColor] にそろえる。 */
    val color: JsonUIColor? = null,
    /** 文字の後ろの塗り（文の中のコード・メンションの目印など）。 */
    val backgroundColor: JsonUIColor? = null,
    /** 斜体にするか。 */
    val italic: Boolean? = null,
    /** 書体。 */
    val fontFamily: JsonUIFontFamily? = null,
    /** 文字の線。`none` はノードの線を、この部分だけ消す。 */
    val textDecoration: JsonUITextDecoration? = null,
    /**
     * リンクの値（`null` 以外ならどんな値でもよい）。押すとノードの `onLink` を、一時スコープ `link` にこの値を入れて実行する。
     * ライブラリは URL として開かない。
     */
    val link: JsonValue? = null,
) {
    /**
     * この部分を描く文字の見た目。ノードの文字の見た目 [base] に、この部分の指定を重ねる（指定の無いものは [base] のまま）。
     * リンクの部分の色は [linkColor]（[JsonUIComponent.Text.linkColor]）で、`null` なら [base] の色。
     * 揃え・行数・行の高さ・文字の間隔は、ノードの段落全体のものなので [base] のまま。
     */
    public fun style(base: JsonUITextStyle, linkColor: JsonUIColor?): JsonUITextStyle = overlay(base, if (link != null) linkColor ?: base.color else color)

    // 部分が自分の色を持つときと、リンクの部分（SwiftUI はリンクを 1 色でしか塗れない）は、ノードのグラデーションをやめて 1 色で塗る。
    private fun overlay(base: JsonUITextStyle, own: JsonUIColor?): JsonUITextStyle = base.copy(
        fontSize = fontSize ?: base.fontSize,
        fontWeight = fontWeight ?: base.fontWeight,
        color = own ?: base.color,
        colorGradient = if (own == null && link == null) base.colorGradient else null,
        italic = italic ?: base.italic,
        fontFamily = fontFamily ?: base.fontFamily,
        textDecoration = textDecoration ?: base.textDecoration,
    )

    public companion object {
        /** 1 つの `text` に書ける部分の数の上限。超えた分は描かずに報告する。 */
        public const val MAX_SPANS: Int = 1_000
    }
}

/**
 * `spans` を読む。無い・`null` は `null`（`text` を描く）。配列でなければ報告して `null`。オブジェクトでない要素は報告して
 * 読み飛ばす。[JsonUITextSpan.MAX_SPANS] を超えた分は報告して捨てる。
 */
internal fun PropReader.spans(): List<JsonUITextSpan>? {
    val items = read("spans", "an array of span objects") { it.arrayValue } ?: return null
    if (items.size > JsonUITextSpan.MAX_SPANS) reportIssue("$propsLocation.spans", "expected at most ${JsonUITextSpan.MAX_SPANS} spans")
    return items.take(JsonUITextSpan.MAX_SPANS).withIndex().mapNotNull { (i, item) ->
        val at = "$propsLocation.spans.$i"
        val fields = readAt(item, at, "a span object") { it.objectValue } ?: return@mapNotNull null
        val r = nested(fields, at)
        JsonUITextSpan(
            text = r.text("text"),
            fontSize = JsonUITextStyle.fontSize(r),
            fontWeight = JsonUITextStyle.fontWeight(r),
            color = r.color("color"),
            backgroundColor = r.color("backgroundColor"),
            italic = r.italic(),
            fontFamily = r.fontFamily(),
            textDecoration = r.textDecoration(),
            link = fields["link"]?.takeIf { !it.isNull },
        )
    }
}
