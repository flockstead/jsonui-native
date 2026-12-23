package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.style.PropReader
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiFontFamily
import io.github.flockstead.sdui.core.style.SduiTextDecoration
import io.github.flockstead.sdui.core.style.SduiTextStyle
import io.github.flockstead.sdui.core.style.fontFamily
import io.github.flockstead.sdui.core.style.italic
import io.github.flockstead.sdui.core.style.textDecoration

/**
 * `text` の `spans` の 1 つ（部分ごとに装飾した文字。仕様 13 節）。Swift の `SduiTextSpan` と同じ。
 *
 * どの見た目も `null` は「指定なし」で、ノードの `props` の文字の見た目（[SduiTextStyle]）をそのまま使う。
 */
public data class SduiTextSpan(
    /** この部分の文字。数値・bool は `${}` の埋め込みと同じ形で文字にする。 */
    val text: String,
    /** 文字の大きさ（pt / sp）。 */
    val fontSize: Double? = null,
    /** 文字の太さ。100〜900（100 刻み）。 */
    val fontWeight: Int? = null,
    /** 文字の色。リンクの部分の色は [SduiComponent.Text.linkColor] にそろえる。 */
    val color: SduiColor? = null,
    /** 文字の後ろの塗り（文の中のコード・メンションの目印など）。 */
    val backgroundColor: SduiColor? = null,
    /** 斜体にするか。 */
    val italic: Boolean? = null,
    /** 書体。 */
    val fontFamily: SduiFontFamily? = null,
    /** 文字の線。`none` はノードの線を、この部分だけ消す。 */
    val textDecoration: SduiTextDecoration? = null,
    /**
     * リンクの値（`null` 以外ならどんな値でもよい）。押すとノードの `onLink` を、一時スコープ `link` にこの値を入れて実行する。
     * ライブラリは URL として開かない。
     */
    val link: JsonValue? = null,
) {
    /**
     * この部分を描く文字の見た目。ノードの文字の見た目 [base] に、この部分の指定を重ねる（指定の無いものは [base] のまま）。
     * リンクの部分の色は [linkColor]（[SduiComponent.Text.linkColor]）で、`null` なら [base] の色。
     * 揃え・行数・行の高さ・文字の間隔は、ノードの段落全体のものなので [base] のまま。
     */
    public fun style(base: SduiTextStyle, linkColor: SduiColor?): SduiTextStyle = overlay(base, if (link != null) linkColor ?: base.color else color)

    // 部分が自分の色を持つときと、リンクの部分（SwiftUI はリンクを 1 色でしか塗れない）は、ノードのグラデーションをやめて 1 色で塗る。
    private fun overlay(base: SduiTextStyle, own: SduiColor?): SduiTextStyle = base.copy(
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
 * 読み飛ばす。[SduiTextSpan.MAX_SPANS] を超えた分は報告して捨てる。
 */
internal fun PropReader.spans(): List<SduiTextSpan>? {
    val items = read("spans", "an array of span objects") { it.arrayValue } ?: return null
    if (items.size > SduiTextSpan.MAX_SPANS) reportIssue("$propsLocation.spans", "expected at most ${SduiTextSpan.MAX_SPANS} spans")
    return items.take(SduiTextSpan.MAX_SPANS).withIndex().mapNotNull { (i, item) ->
        val at = "$propsLocation.spans.$i"
        val fields = readAt(item, at, "a span object") { it.objectValue } ?: return@mapNotNull null
        val r = nested(fields, at)
        SduiTextSpan(
            text = r.text("text"),
            fontSize = SduiTextStyle.fontSize(r),
            fontWeight = SduiTextStyle.fontWeight(r),
            color = r.color("color"),
            backgroundColor = r.color("backgroundColor"),
            italic = r.italic(),
            fontFamily = r.fontFamily(),
            textDecoration = r.textDecoration(),
            link = fields["link"]?.takeIf { !it.isNull },
        )
    }
}
