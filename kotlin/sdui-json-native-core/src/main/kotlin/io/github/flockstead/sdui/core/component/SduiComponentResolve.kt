package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.style.PropReader

/**
 * [type] の組み込みコンポーネントを、この読み手の `props` から読む（[SduiComponent.resolve] の中身）。
 * 知らない [type] は [SduiComponent.Unknown]。[SduiComponent] の 1 ファイルを 1,000 行に収めるため分けている。
 */
internal fun PropReader.component(
    type: String,
    props: Map<String, JsonValue>,
    location: String,
    report: SduiIssueReporter?,
): SduiComponent =
    when (type) {
        "text" -> textComponent()
        "markdown" -> markdown()
        "html" -> html()
        "image" -> image()
        "video" -> video()
        "map" -> map()
        "icon" -> icon()
        "button" -> SduiComponent.Button(text("title"), bool("disabled") ?: false)
        "column" ->
            SduiComponent.Column(
                length("spacing") ?: 0.0,
                choice("alignment", SduiAlignment.entries) { it.rawValue } ?: SduiAlignment.START,
                repeatedEntries(),
            )
        "row" ->
            SduiComponent.Row(
                length("spacing") ?: 0.0,
                choice("alignment", SduiAlignment.entries) { it.rawValue } ?: SduiAlignment.CENTER,
                bool("wrap") ?: false,
                length("lineSpacing") ?: 0.0,
                repeatedEntries(),
                minColumnWidth(),
                choice("lineAlignment", SduiAlignment.entries) { it.rawValue } ?: SduiAlignment.START,
            )
        "stack" -> SduiComponent.Stack(choice("alignment", SduiStackAlignment.entries) { it.rawValue } ?: SduiStackAlignment.TOP_START)
        "firstFit" -> SduiComponent.FirstFit(choice("axis", SduiAxis.entries) { it.rawValue } ?: SduiAxis.HORIZONTAL)
        "spacer" -> SduiComponent.Spacer(length("minLength") ?: 0.0)
        "scroll" -> scroll()
        "divider" -> SduiComponent.Divider(length("thickness") ?: 1.0, color("color"))
        "list" -> list()
        "grid" -> grid()
        "pager" -> pager()
        "swipeCards" -> swipeCards()
        "async" -> SduiComponent.Async
        "textField" -> textField()
        "toggle" -> SduiComponent.Toggle(
            bind(),
            text("label"),
            bool("disabled") ?: false,
            color("tint"),
            choice("variant", SduiToggleVariant.entries) { it.rawValue } ?: SduiToggleVariant.SWITCH,
        )
        "panel" -> SduiComponent.Panel(bind(), choice("edge", SduiPanelEdge.entries) { it.rawValue } ?: SduiPanelEdge.BOTTOM)
        "datePicker" -> {
            val (min, max) = dateRange()
            SduiComponent.DatePicker(bind(), text("placeholder"), min, max, bool("disabled") ?: false, dateFormat())
        }
        "calendar" -> calendar()
        "picker" -> SduiComponent.Picker(bind(), pickerOptions(), text("placeholder"), bool("disabled") ?: false)
        "slider" -> slider()
        "skeleton" -> skeleton()
        "marquee" -> marquee()
        "confetti" -> confetti()
        "qrCode" -> qrCode()
        "barcode" -> barcode()
        "table" -> table()
        "chart" -> chart()
        "progress" -> SduiComponent.Progress(
            value = readProgressValue(props, location, report),
            shape = choice("shape", SduiProgressShape.entries) { it.rawValue } ?: SduiProgressShape.BAR,
            color = color("color"),
            trackColor = color("trackColor"),
        )
        else -> SduiComponent.Unknown(type)
    }
