package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.expression.JsonUITemplate
import io.github.flockstead.jsonui.core.style.PropReader

/** 文字として読む。無い・`null` は空文字。数値・bool は `${}` の埋め込みと同じ形。配列・オブジェクトは報告して空文字。 */
internal fun PropReader.text(key: String): String =
    read(key, "a string, number or bool") { v -> if (v is JsonValue.Array || v is JsonValue.Object) null else JsonUITemplate.embed(v) } ?: ""

internal fun PropReader.bool(key: String): Boolean? = read(key, "true or false") { it.boolValue }

/** 決まった名前のどれか。 */
internal fun <T : Any> PropReader.choice(key: String, cases: List<T>, name: (T) -> String): T? =
    read(key, cases.joinToString(", ") { name(it) }) { v -> v.stringValue?.let { s -> cases.firstOrNull { name(it) == s } } }

/** `progress` の `props.value` を読む。無い・`null` は `null`（終わりの見えない形）。0〜1 の外の数値は収めて報告、数値でなければ報告して `null`。 */
internal fun readProgressValue(props: Map<String, JsonValue>, location: String, report: JsonUIIssueReporter?): Double? {
    val raw = props["value"]?.takeIf { it != JsonValue.Null } ?: return null
    // NaN は数でない値と同じに扱う（報告して終わりの見えない形。0〜1 に収められない。仕様 13 節、#552）。
    val n = (raw as? JsonValue.Number)?.value?.takeUnless { it.isNaN() }
    if (n == null) {
        report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, "$location.value", "expected a number from 0 to 1 or null"))
        return null
    }
    val clamped = n.coerceIn(0.0, 1.0)
    if (clamped != n) {
        report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, "$location.value", "expected a number from 0 to 1 or null"))
    }
    return if (clamped == 0.0) 0.0 else clamped
}

/** `image` の `props`。`url` が無ければ報告する（描くときはプレースホルダ）。 */
internal fun PropReader.image(): JsonUIComponent.Image {
    val url = read("url", "a non-empty string") { v -> v.stringValue?.takeIf { it.isNotEmpty() } }
    if (!props.containsKey("url")) reportAt("url", "image needs a url")
    return JsonUIComponent.Image(
        url,
        choice("contentMode", JsonUIContentMode.entries) { it.rawValue } ?: JsonUIContentMode.FIT,
        read("alt", "a string") { it.stringValue }?.takeIf { it.isNotEmpty() },
        bool("zoomable") ?: false,
    )
}

/** `markdown` の `props`。`text` は [JsonUIMarkdown.MAX_LENGTH] 文字（コードポイント）まで読み、超えた分は報告して捨てる。 */
internal fun PropReader.markdown(): JsonUIComponent.Markdown {
    var source = text("text")
    if (source.codePointCount(0, source.length) > JsonUIMarkdown.MAX_LENGTH) {
        reportAt("text", "expected at most ${JsonUIMarkdown.MAX_LENGTH} characters")
        source = source.substring(0, source.offsetByCodePoints(0, JsonUIMarkdown.MAX_LENGTH))
    }
    val codeBackground = color("codeBackground") ?: JsonUIComponent.Markdown.DEFAULT_CODE_BACKGROUND
    val linkColor = color("linkColor") ?: JsonUIComponent.Markdown.DEFAULT_LINK_COLOR
    var capped = false
    return JsonUIComponent.Markdown(
        JsonUIMarkdown.parse(source, linkColor, codeBackground) {
            if (!capped) reportAt("text", "expected at most ${JsonUITextSpan.MAX_SPANS} styled parts in a block")
            capped = true
        },
        length("spacing") ?: JsonUIComponent.Markdown.DEFAULT_SPACING,
        codeBackground,
        linkColor,
    )
}

/** `icon` の `props`。`name` のキーが無ければ報告する。`color` はグラデーションも書け、そのときの単色は最初の色。 */
internal fun PropReader.icon(): JsonUIComponent.Icon {
    val name = read("name", "a non-empty string") { v -> v.stringValue?.takeIf { it.isNotEmpty() } }
    if (!props.containsKey("name")) reportAt("name", "icon needs a name")
    val (color, gradient) = colorOrGradient("color", "color")
    return JsonUIComponent.Icon(
        name = name,
        size = length("size") ?: JsonUIComponent.Icon.DEFAULT_SIZE,
        color = color ?: gradient?.stops?.firstOrNull()?.color,
        alt = read("alt", "a string") { it.stringValue }?.takeIf { it.isNotEmpty() },
        colorGradient = gradient,
    )
}

/** `scroll` の `props`。 */
internal fun PropReader.scroll(): JsonUIComponent.Scroll = JsonUIComponent.Scroll(
    choice("axis", JsonUIAxis.entries) { it.rawValue } ?: JsonUIAxis.VERTICAL,
    bool("showsIndicators") ?: true,
    choice("alignment", JsonUIAlignment.entries) { it.rawValue } ?: JsonUIAlignment.START,
    scrollStateBinding(),
    length("stickyInset") ?: 0.0,
)

/**
 * `list` の `props`。区切るのは、`section` のパスが読める縦の `list` だけ（読めないときの報告は [entries] が出す。
 * 横では書いても区切らない）。`anchor` も縦だけ（横では読んで報告はするが `TOP` にする）。
 */
internal fun PropReader.list(): JsonUIComponent.List {
    val entries = entries(readsSection = true)
    val axis = choice("axis", JsonUIAxis.entries) { it.rawValue } ?: JsonUIAxis.VERTICAL
    val sectioned = axis == JsonUIAxis.VERTICAL && props["section"]?.stringValue?.let { JsonPath.parse(it) } != null
    return JsonUIComponent.List(
        entries,
        axis,
        length("spacing") ?: 0.0,
        if (sectioned) JsonUIListSection.sections(entries) else emptyList(),
        scrollStateBinding(),
        (choice("anchor", JsonUIListAnchor.entries) { it.rawValue } ?: JsonUIListAnchor.TOP).takeIf { axis == JsonUIAxis.VERTICAL }
            ?: JsonUIListAnchor.TOP,
    )
}

/** `grid` の `props`。`columns` は 1〜[JsonUIComponent.Grid.MAX_COLUMNS] の整数（既定は 2）。 */
internal fun PropReader.grid(): JsonUIComponent.Grid {
    val columns = read("columns", "an integer from 1 to ${JsonUIComponent.Grid.MAX_COLUMNS}") { v ->
        v.numberValue?.takeIf { it >= 1 && it <= JsonUIComponent.Grid.MAX_COLUMNS && it == kotlin.math.truncate(it) }?.toInt()
    }
    return JsonUIComponent.Grid(entries(readsSection = false), columns ?: 2, length("spacing") ?: 0.0, scrollStateBinding())
}

/** `pager` の `props`。 */
internal fun PropReader.pager(): JsonUIComponent.Pager = JsonUIComponent.Pager(
    entries = entries(readsSection = false),
    bind = optionalBind(),
    showsIndicator = bool("showsIndicator") ?: true,
    indicatorColor = color("indicatorColor") ?: JsonUIComponent.Pager.DEFAULT_INDICATOR_COLOR,
    indicatorActiveColor = color("indicatorActiveColor") ?: JsonUIComponent.Pager.DEFAULT_INDICATOR_ACTIVE_COLOR,
)
