package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.style.PropReader

/**
 * [type] の組み込みコンポーネントを、この読み手の `props` から読む（[JsonUIComponent.resolve] の中身）。
 * 知らない [type] は [JsonUIComponent.Unknown]。[JsonUIComponent] の 1 ファイルを 1,000 行に収めるため分けている。
 */
internal fun PropReader.component(
    type: String,
    props: Map<String, JsonValue>,
    location: String,
    report: JsonUIIssueReporter?,
): JsonUIComponent =
    when (type) {
        "text" -> textComponent()
        "markdown" -> markdown()
        "image" -> image()
        "video" -> video()
        "map" -> map()
        "icon" -> icon()
        "button" -> JsonUIComponent.Button(text("title"), bool("disabled") ?: false)
        "column" -> JsonUIComponent.Column(length("spacing") ?: 0.0, choice("alignment", JsonUIAlignment.entries) { it.rawValue } ?: JsonUIAlignment.START)
        "row" ->
            JsonUIComponent.Row(
                length("spacing") ?: 0.0,
                choice("alignment", JsonUIAlignment.entries) { it.rawValue } ?: JsonUIAlignment.CENTER,
                bool("wrap") ?: false,
                length("lineSpacing") ?: 0.0,
            )
        "stack" -> JsonUIComponent.Stack(choice("alignment", JsonUIStackAlignment.entries) { it.rawValue } ?: JsonUIStackAlignment.TOP_START)
        "spacer" -> JsonUIComponent.Spacer(length("minLength") ?: 0.0)
        "scroll" -> scroll()
        "divider" -> JsonUIComponent.Divider(length("thickness") ?: 1.0, color("color"))
        "list" -> list()
        "grid" -> grid()
        "pager" -> pager()
        "swipeCards" -> swipeCards()
        "async" -> JsonUIComponent.Async
        "textField" -> textField()
        "toggle" -> JsonUIComponent.Toggle(
            bind(),
            text("label"),
            bool("disabled") ?: false,
            color("tint"),
            choice("variant", JsonUIToggleVariant.entries) { it.rawValue } ?: JsonUIToggleVariant.SWITCH,
        )
        "panel" -> JsonUIComponent.Panel(bind(), choice("edge", JsonUIPanelEdge.entries) { it.rawValue } ?: JsonUIPanelEdge.BOTTOM)
        "datePicker" -> {
            val (min, max) = dateRange()
            JsonUIComponent.DatePicker(bind(), text("placeholder"), min, max, bool("disabled") ?: false, dateFormat())
        }
        "calendar" -> calendar()
        "picker" -> JsonUIComponent.Picker(bind(), pickerOptions(), text("placeholder"), bool("disabled") ?: false)
        "slider" -> slider()
        "skeleton" -> skeleton()
        "marquee" -> marquee()
        "confetti" -> confetti()
        "qrCode" -> qrCode()
        "barcode" -> barcode()
        "table" -> table()
        "chart" -> chart()
        "progress" -> JsonUIComponent.Progress(
            value = readProgressValue(props, location, report),
            shape = choice("shape", JsonUIProgressShape.entries) { it.rawValue } ?: JsonUIProgressShape.BAR,
            color = color("color"),
            trackColor = color("trackColor"),
        )
        else -> JsonUIComponent.Unknown(type)
    }
