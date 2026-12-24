package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.expression.SduiTemplate
import io.github.flockstead.sdui.core.style.PropReader
import io.github.flockstead.sdui.core.style.SduiColor

/** 文字として読む。無い・`null` は空文字。数値・bool は `${}` の埋め込みと同じ形。配列・オブジェクトは報告して空文字。 */
internal fun PropReader.text(key: String): String =
    read(key, "a string, number or bool") { v -> if (v is JsonValue.Array || v is JsonValue.Object) null else SduiTemplate.embed(v) } ?: ""

internal fun PropReader.bool(key: String): Boolean? = read(key, "true or false") { it.boolValue }

/** 決まった名前のどれか。 */
internal fun <T : Any> PropReader.choice(key: String, cases: List<T>, name: (T) -> String): T? =
    read(key, cases.joinToString(", ") { name(it) }) { v -> v.stringValue?.let { s -> cases.firstOrNull { name(it) == s } } }

/** `progress` の `props.value` を読む。無い・`null` は `null`（終わりの見えない形）。0〜1 の外の数値は収めて報告、数値でなければ報告して `null`。 */
internal fun readProgressValue(props: Map<String, JsonValue>, location: String, report: SduiIssueReporter?): Double? {
    val raw = props["value"]?.takeIf { it != JsonValue.Null } ?: return null
    // NaN は数でない値と同じに扱う（報告して終わりの見えない形。0〜1 に収められない。仕様 13 節）。
    val n = (raw as? JsonValue.Number)?.value?.takeUnless { it.isNaN() }
    if (n == null) {
        report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, "$location.value", "expected a number from 0 to 1 or null"))
        return null
    }
    val clamped = n.coerceIn(0.0, 1.0)
    if (clamped != n) {
        report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, "$location.value", "expected a number from 0 to 1 or null"))
    }
    return if (clamped == 0.0) 0.0 else clamped
}

/** `image` の `props`。`url` が無ければ報告する（描くときはプレースホルダ）。 */
internal fun PropReader.image(): SduiComponent.Image {
    val url = read("url", "a non-empty string") { v -> v.stringValue?.takeIf { it.isNotEmpty() } }
    if (!props.containsKey("url")) reportAt("url", "image needs a url")
    return SduiComponent.Image(
        url,
        choice("contentMode", SduiContentMode.entries) { it.rawValue } ?: SduiContentMode.FIT,
        read("alt", "a string") { it.stringValue }?.takeIf { it.isNotEmpty() },
        bool("zoomable") ?: false,
    )
}

/** `markdown` の `props`。`text` は [SduiMarkdown.MAX_LENGTH] 文字（コードポイント）まで読み、超えた分は報告して捨てる。 */
internal fun PropReader.markdown(): SduiComponent.Markdown = blocks(SduiMarkdown.MAX_LENGTH, SduiMarkdown::parse)

/** `html` の `props`（仕様 13.7.1 節）。`markdown` と同じ形で、`text` を HTML として [SduiHtml.MAX_LENGTH] 文字まで読む。 */
internal fun PropReader.html(): SduiComponent.Markdown = blocks(SduiHtml.MAX_LENGTH, SduiHtml::parse)

private fun PropReader.blocks(
    maxLength: Int,
    parse: (String, SduiColor?, SduiColor?, () -> Unit) -> List<SduiMarkdownBlock>,
): SduiComponent.Markdown {
    var source = text("text")
    if (source.codePointCount(0, source.length) > maxLength) {
        reportAt("text", "expected at most $maxLength characters")
        source = source.substring(0, source.offsetByCodePoints(0, maxLength))
    }
    val codeBackground = color("codeBackground") ?: SduiComponent.Markdown.DEFAULT_CODE_BACKGROUND
    val linkColor = color("linkColor") ?: SduiComponent.Markdown.DEFAULT_LINK_COLOR
    var capped = false
    return SduiComponent.Markdown(
        parse(source, linkColor, codeBackground) {
            if (!capped) reportAt("text", "expected at most ${SduiTextSpan.MAX_SPANS} styled parts in a block")
            capped = true
        },
        length("spacing") ?: SduiComponent.Markdown.DEFAULT_SPACING,
        codeBackground,
        linkColor,
    )
}

/** `icon` の `props`。`name` のキーが無ければ報告する。`color` はグラデーションも書け、そのときの単色は最初の色。 */
internal fun PropReader.icon(): SduiComponent.Icon {
    val name = read("name", "a non-empty string") { v -> v.stringValue?.takeIf { it.isNotEmpty() } }
    if (!props.containsKey("name")) reportAt("name", "icon needs a name")
    val (color, gradient) = colorOrGradient("color", "color")
    return SduiComponent.Icon(
        name = name,
        size = length("size") ?: SduiComponent.Icon.DEFAULT_SIZE,
        color = color ?: gradient?.stops?.firstOrNull()?.color,
        alt = read("alt", "a string") { it.stringValue }?.takeIf { it.isNotEmpty() },
        colorGradient = gradient,
    )
}

/** `scroll` の `props`。 */
internal fun PropReader.scroll(): SduiComponent.Scroll = SduiComponent.Scroll(
    choice("axis", SduiAxis.entries) { it.rawValue } ?: SduiAxis.VERTICAL,
    bool("showsIndicators") ?: true,
    choice("alignment", SduiAlignment.entries) { it.rawValue } ?: SduiAlignment.START,
    scrollStateBinding(),
    length("stickyInset") ?: 0.0,
)

/**
 * `list` の `props`。区切るのは、`section` のパスが読める縦の `list` だけ（読めないときの報告は [entries] が出す。
 * 横では書いても区切らない）。`anchor` も縦だけ（横では読んで報告はするが `TOP` にする）。
 */
internal fun PropReader.list(): SduiComponent.List {
    val entries = entries(readsSection = true)
    val axis = choice("axis", SduiAxis.entries) { it.rawValue } ?: SduiAxis.VERTICAL
    val sectioned = axis == SduiAxis.VERTICAL && props["section"]?.stringValue?.let { JsonPath.parse(it) } != null
    return SduiComponent.List(
        entries,
        axis,
        length("spacing") ?: 0.0,
        if (sectioned) SduiListSection.sections(entries) else emptyList(),
        scrollStateBinding(),
        (choice("anchor", SduiListAnchor.entries) { it.rawValue } ?: SduiListAnchor.TOP).takeIf { axis == SduiAxis.VERTICAL }
            ?: SduiListAnchor.TOP,
        // 横・見出しで区切る並びでは、読んで報告はするが使わない（仕様 14.1 節）。
        reorder().takeIf { axis == SduiAxis.VERTICAL && !sectioned },
    )
}

/** `grid`・`row` の 1 列の最小の幅（[SduiFlowLayout.MINIMUM_COLUMN_WIDTH] 以上の長さ）。 */
internal fun PropReader.minColumnWidth(): Double? =
    read("minColumnWidth", "a length from 1 to 10000 or a @space/ or @radius/ token defined in the theme") { v ->
        lengthOrToken(v)?.takeIf { it >= SduiFlowLayout.MINIMUM_COLUMN_WIDTH }
    }

/** `grid` の `props`。`columns` は 1〜[SduiComponent.Grid.MAX_COLUMNS] の整数（既定は 2）。 */
internal fun PropReader.grid(): SduiComponent.Grid {
    val columns = read("columns", "an integer from 1 to ${SduiComponent.Grid.MAX_COLUMNS}") { v ->
        v.numberValue?.takeIf { it >= 1 && it <= SduiComponent.Grid.MAX_COLUMNS && it == kotlin.math.truncate(it) }?.toInt()
    }
    return SduiComponent.Grid(entries(readsSection = false), columns ?: 2, length("spacing") ?: 0.0, scrollStateBinding(), minColumnWidth())
}

/** `pager` の `props`。 */
internal fun PropReader.pager(): SduiComponent.Pager = SduiComponent.Pager(
    entries = entries(readsSection = false),
    bind = optionalBind(),
    showsIndicator = bool("showsIndicator") ?: true,
    indicatorColor = color("indicatorColor") ?: SduiComponent.Pager.DEFAULT_INDICATOR_COLOR,
    indicatorActiveColor = color("indicatorActiveColor") ?: SduiComponent.Pager.DEFAULT_INDICATOR_ACTIVE_COLOR,
)
