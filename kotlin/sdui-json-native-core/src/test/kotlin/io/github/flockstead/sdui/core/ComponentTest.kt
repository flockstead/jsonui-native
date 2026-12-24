package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.component.SduiAlignment
import io.github.flockstead.sdui.core.component.SduiAsyncPhase
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiConfettiOrigin
import io.github.flockstead.sdui.core.component.SduiImageFrame
import io.github.flockstead.sdui.core.component.SduiImageZoom
import io.github.flockstead.sdui.core.component.SduiListEntry
import io.github.flockstead.sdui.core.component.SduiMarkdownBlock
import io.github.flockstead.sdui.core.component.SduiMarqueeDirection
import io.github.flockstead.sdui.core.component.SduiTableCell
import io.github.flockstead.sdui.core.component.SduiTextSpan
import io.github.flockstead.sdui.core.component.autocorrects
import io.github.flockstead.sdui.core.component.capitalization
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiFontFamily
import io.github.flockstead.sdui.core.style.SduiStyle
import io.github.flockstead.sdui.core.style.SduiTextDecoration
import io.github.flockstead.sdui.core.style.SduiTextStyle
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/components/` の表。Swift 側（`ComponentTests`）と同じ表・同じ判定。 */
class ComponentTest {
    @Test
    fun componentTables() {
        val files = Samples.files("components")
        assertTrue(files.isNotEmpty(), "component tables are missing")
        var total = 0
        for (file in files) {
            val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("${file.name}: cases are missing")
            assertTrue(cases.isNotEmpty(), "${file.name}: no cases")
            for (c in cases) {
                total += 1
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val type = c["type"]?.stringValue ?: fail("$name: type is missing")
                var props = c["props"]?.objectValue ?: fail("$name: props is missing")
                c["itemCount"]?.numberValue?.let { n -> props = props + ("items" to JsonValue.Array((0 until n.toInt()).map { JsonValue.Number(it.toDouble()) })) }
                c["pointCount"]?.numberValue?.let { n ->
                    props = props + ("items" to JsonValue.Array(List(n.toInt()) { JsonValue.Object(mapOf("v" to JsonValue.Number(1.0))) }))
                }
                c["rowCount"]?.numberValue?.let { n ->
                    props = props + ("rows" to JsonValue.Array(List(n.toInt()) { JsonValue.Array(listOf(JsonValue.Str("x"))) }))
                }
                c["textRepeat"]?.arrayValue?.let { spec ->
                    val unit = spec.getOrNull(0)?.stringValue.orEmpty()
                    val count = spec.getOrNull(1)?.numberValue?.toInt() ?: 0
                    props = props + ("text" to JsonValue.Str(unit.repeat(count) + spec.getOrNull(2)?.stringValue.orEmpty()))
                }
                c["spanCount"]?.numberValue?.let { n ->
                    val repeated = List(n.toInt()) { JsonValue.Object(mapOf("text" to JsonValue.Str("あ"))) }
                    props = props + ("spans" to JsonValue.Array(repeated + props["spans"]?.arrayValue.orEmpty()))
                }
                val theme = StyleTest.theme(c, name)
                val issues = mutableListOf<SduiIssue>()
                c["state"]?.let { state ->
                    // 評価前の props をノードとして読み、state を入れて描くときの props にする（text の format: markdown）。
                    val parseIssues = mutableListOf<SduiIssue>()
                    val node = SduiNode.parse(
                        JsonValue.Object(mapOf("type" to JsonValue.Str(type), "props" to JsonValue.Object(props))),
                        "body",
                        parseIssues,
                    ) ?: fail("$name: node is not read")
                    assertTrue(parseIssues.isEmpty(), "$name: $parseIssues")
                    props = node.resolvedProps(SduiScope(mapOf("state" to state)), "props", theme) { issues += it }
                }
                val component = SduiComponent.resolve(type, props, "props", theme) { issues += it }
                var actual = describe(component)
                val entries = actual["entries"]?.arrayValue
                if (c["itemCount"] != null && entries != null) {
                    // 多い項目は数と、キーが i:<添字> であることだけを比べる。
                    assertTrue(entries.withIndex().all { (i, e) -> e["key"] == JsonValue.Str("i:$i") }, name)
                    actual = JsonValue.Object(actual.objectValue.orEmpty() - "entries" + ("entryCount" to JsonValue.Number(entries.size.toDouble())))
                }
                if (c["rowCount"] != null) {
                    // 多い行は、読んだ行の数だけを比べる。
                    val table = component as? SduiComponent.Table ?: fail("$name: rowCount needs a table")
                    assertTrue(table.rows.all { it == listOf(SduiTableCell("x")) }, name)
                    actual = JsonValue.Object(mapOf("rowCount" to JsonValue.Number(table.rows.size.toDouble())))
                }
                if (c["pointCount"] != null) {
                    // 多い項目は、読んだ項目の数だけを比べる。
                    val chart = component as? SduiComponent.Chart ?: fail("$name: pointCount needs a chart")
                    assertTrue(chart.series.all { s -> s.values.all { it == 1.0 } }, name)
                    actual = JsonValue.Object(mapOf("pointCount" to JsonValue.Number(chart.labels.size.toDouble())))
                }
                if (c["textRepeat"] != null) {
                    // 長い文字は、読んだ部分の文字数（コードポイント）と報告だけを比べる。
                    val markdown = component as? SduiComponent.Markdown
                    val spans = when (component) {
                        is SduiComponent.Text -> component.spans.orEmpty()
                        is SduiComponent.Markdown -> (component.blocks.firstOrNull() as? SduiMarkdownBlock.Paragraph)?.spans.orEmpty()
                        else -> fail("$name: textRepeat needs a text or a markdown")
                    }
                    val length = spans.sumOf { it.text.codePointCount(0, it.text.length) }
                    val fields = mutableMapOf<String, JsonValue>(
                        "length" to JsonValue.Number(length.toDouble()),
                        "spanCount" to JsonValue.Number(spans.size.toDouble()),
                    )
                    if (c["expect"]?.get("lastSpan") != null) {
                        fields["lastSpan"] = spans.lastOrNull()?.let { if (markdown != null) compactSpan(it, markdown.codeBackground) else describeSpan(it) }
                            ?: JsonValue.Null
                    }
                    actual = JsonValue.Object(fields)
                }
                val spans = actual["spans"]?.arrayValue
                if (c["spanCount"] != null && spans != null) {
                    // 多い部分は数と、どれも「あ」だけの部分であることだけを比べる。
                    val plain = describeSpan(SduiTextSpan("あ"))
                    assertTrue(spans.all { it.strictlyEquals(plain) }, name)
                    actual = JsonValue.Object(actual.objectValue.orEmpty() - "spans" + ("spanCount" to JsonValue.Number(spans.size.toDouble())))
                }
                c["resolved"]?.arrayValue?.let { resolved ->
                    // 部分ごとに描く文字の見た目（ノードの文字の見た目に、部分の指定を重ねたもの）。
                    val text = component as? SduiComponent.Text ?: fail("$name: resolved needs a text")
                    val base = SduiTextStyle.resolve(props, "props", theme, null)
                    val styles = text.spans.orEmpty().map { describeStyle(it.style(base, text.linkColor)) }
                    assertEquals(resolved.size, styles.size, name)
                    resolved.zip(styles).forEach { (e, a) -> assertTrue(a.strictlyEquals(e), "$name: $a, expected $e") }
                }
                val expected = c["expect"] ?: fail("$name: expect is missing")
                assertTrue(actual.strictlyEquals(expected), "$name: $actual, expected $expected")
                assertEquals(
                    c["issues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }.sorted(),
                    issues.map { "${it.code.rawValue}@${it.location}" }.sorted(),
                    name,
                )
            }
        }
        assertTrue(total > 40)
    }

    /** 解釈の結果を、表の expect と同じ形の JSON にする。 */
    private fun describe(component: SduiComponent): JsonValue {
        fun str(s: String?): JsonValue = s?.let { JsonValue.Str(it) } ?: JsonValue.Null
        fun path(p: JsonPath?): JsonValue = p?.let { JsonValue.Array(it.segments.map { s -> JsonValue.Str(s) }) } ?: JsonValue.Null
        fun entries(list: List<SduiListEntry>): JsonValue =
            JsonValue.Array(list.map { JsonValue.Object(mapOf("index" to JsonValue.Number(it.index.toDouble()), "key" to JsonValue.Str(it.key))) })
        fun repeated(list: List<SduiListEntry>) = if (list.isEmpty()) emptyArray() else arrayOf("entries" to entries(list))
        fun num(n: Double?): JsonValue = n?.let { JsonValue.Number(it) } ?: JsonValue.Null
        fun obj(kind: String, vararg pairs: Pair<String, JsonValue>) =
            JsonValue.Object(mapOf("component" to JsonValue.Str(kind)) + pairs)
        return when (component) {
            is SduiComponent.Text -> component.spans?.let { spans ->
                obj("text", "text" to str(component.text), "spans" to JsonValue.Array(spans.map(::describeSpan)), "linkColor" to str(component.linkColor?.toString()))
            } ?: obj("text", "text" to str(component.text))
            is SduiComponent.Markdown -> obj(
                "markdown",
                "blocks" to JsonValue.Array(component.blocks.map { describeBlock(it, component.codeBackground) }),
                "spacing" to num(component.spacing),
                "codeBackground" to str(component.codeBackground.toString()),
                "linkColor" to str(component.linkColor.toString()),
            )
            is SduiComponent.Video -> obj(
                "video",
                "url" to str(component.url),
                "poster" to str(component.poster),
                "autoplay" to JsonValue.Bool(component.autoplay),
                "loop" to JsonValue.Bool(component.loop),
                "muted" to JsonValue.Bool(component.muted),
                "controls" to JsonValue.Bool(component.controls),
                "contentMode" to str(component.contentMode.rawValue),
                "alt" to str(component.alt),
            )
            is SduiComponent.Map -> obj(
                "map",
                "latitude" to JsonValue.Number(component.center.latitude),
                "longitude" to JsonValue.Number(component.center.longitude),
                "zoom" to JsonValue.Number(component.zoom),
                "pins" to JsonValue.Array(
                    component.pins.map {
                        JsonValue.Object(
                            mapOf(
                                "index" to JsonValue.Number(it.index.toDouble()),
                                "latitude" to JsonValue.Number(it.coordinate.latitude),
                                "longitude" to JsonValue.Number(it.coordinate.longitude),
                                "title" to JsonValue.Str(it.title),
                                "tint" to JsonValue.Str(it.tint.toString()),
                                "item" to it.item,
                            ),
                        )
                    },
                ),
                "interactive" to JsonValue.Bool(component.interactive),
                "alt" to JsonValue.Str(component.alt),
            )
            is SduiComponent.Image -> obj(
                "image",
                "url" to str(component.url),
                "contentMode" to str(component.contentMode.rawValue),
                "alt" to str(component.alt),
                "zoomable" to JsonValue.Bool(component.zoomable),
            )
            is SduiComponent.Icon -> obj(
                "icon",
                "name" to str(component.name),
                "size" to num(component.size),
                "color" to str(component.color?.toString()),
                "alt" to str(component.alt),
                // グラデーションのときだけ、その色の並び（#RRGGBBAA）を足す。
                *component.colorGradient?.let { g -> arrayOf("gradient" to JsonValue.Array(g.stops.map { str(it.color.toString()) })) }.orEmpty(),
            )
            is SduiComponent.Button -> obj("button", "title" to str(component.title), "disabled" to JsonValue.Bool(component.disabled))
            is SduiComponent.Column -> obj(
                "column",
                "spacing" to num(component.spacing),
                "alignment" to str(component.alignment.rawValue),
                *repeated(component.entries),
            )
            is SduiComponent.Row -> obj(
                "row",
                "spacing" to num(component.spacing),
                "alignment" to str(component.alignment.rawValue),
                "wrap" to JsonValue.Bool(component.wrap),
                "lineSpacing" to num(component.lineSpacing),
                // 書いたときだけ足す（前からの行をそのまま読むため）。
                *component.minColumnWidth?.let { arrayOf("minColumnWidth" to num(it)) }.orEmpty(),
                *(if (component.lineAlignment == SduiAlignment.START) emptyArray() else arrayOf("lineAlignment" to str(component.lineAlignment.rawValue))),
                *repeated(component.entries),
            )
            is SduiComponent.Stack -> obj("stack", "alignment" to str(component.alignment.rawValue))
            is SduiComponent.FirstFit -> obj("firstFit", "axis" to str(component.axis.rawValue))
            is SduiComponent.Spacer -> obj("spacer", "minLength" to JsonValue.Number(component.minLength))
            is SduiComponent.Scroll -> obj("scroll", "axis" to str(component.axis.rawValue), "showsIndicators" to JsonValue.Bool(component.showsIndicators), "alignment" to str(component.alignment.rawValue), "stickyInset" to JsonValue.Number(component.stickyInset))
            is SduiComponent.Divider -> obj("divider", "thickness" to num(component.thickness), "color" to str(component.color?.toString()))
            is SduiComponent.Progress -> obj(
                "progress",
                "value" to (component.value?.let { JsonValue.Number(it) } ?: JsonValue.Null),
                "shape" to str(component.shape.rawValue),
                "color" to str(component.color?.toString()),
                "trackColor" to str(component.trackColor?.toString()),
            )
            is SduiComponent.Marquee -> obj(
                "marquee",
                "speed" to num(component.speed),
                "direction" to str(component.direction.rawValue),
                "spacing" to num(component.spacing),
                "alignment" to str(component.alignment.rawValue),
            )
            is SduiComponent.QRCode -> obj(
                "qrCode",
                "value" to str(component.value),
                "errorCorrection" to str(component.errorCorrection.rawValue),
                "color" to str(component.color?.toString()),
                "version" to num(component.code?.version?.toDouble()),
            )
            is SduiComponent.Chart -> obj(
                "chart",
                "variant" to str(component.variant.rawValue),
                "labels" to JsonValue.Array(component.labels.map { JsonValue.Str(it) }),
                "series" to JsonValue.Array(
                    component.series.map {
                        JsonValue.Object(
                            mapOf(
                                "name" to str(it.name),
                                "values" to JsonValue.Array(it.values.map(::num)),
                                "color" to str(it.color?.toString()),
                                "variant" to str(it.variant?.rawValue),
                            ),
                        )
                    },
                ),
                "stacked" to JsonValue.Bool(component.stacked),
                "min" to num(component.min),
                "max" to num(component.max),
                "showLegend" to JsonValue.Bool(component.showLegend),
                "showGrid" to JsonValue.Bool(component.showGrid),
                "valuePrefix" to str(component.valuePrefix),
                "valueSuffix" to str(component.valueSuffix),
                "alt" to str(component.alt),
                "gradient" to JsonValue.Bool(component.gradient),
                "curve" to str(component.curve.rawValue),
                "tooltip" to JsonValue.Bool(component.tooltip),
                "animate" to JsonValue.Bool(component.animate),
            )
            is SduiComponent.Barcode -> obj(
                "barcode",
                "value" to str(component.value),
                "format" to str(component.format.rawValue),
                "color" to str(component.color?.toString()),
                "modules" to num(component.code?.size?.toDouble()),
            )
            is SduiComponent.Table -> obj(
                "table",
                "columns" to JsonValue.Array(
                    component.columns.map {
                        // sortable は並べ替えられる列だけ書く（ほかの表の期待値を変えない）。
                        val sortable = if (it.sortable) mapOf("sortable" to JsonValue.Bool(true)) else emptyMap()
                        JsonValue.Object(mapOf("title" to str(it.title), "align" to str(it.align.rawValue), "width" to num(it.width)) + sortable)
                    },
                ),
                "rows" to JsonValue.Array(component.rows.map { row -> JsonValue.Array(row.map(::describeCell)) }),
                "header" to JsonValue.Bool(component.header),
                "striped" to JsonValue.Bool(component.striped),
                "gridLines" to str(component.gridLines.rawValue),
                "headerBackground" to str(component.headerBackground.toString()),
                "stripeColor" to str(component.stripeColor.toString()),
                "dividerColor" to str(component.dividerColor?.toString()),
                "cellPadding" to component.cellPadding.let {
                    JsonValue.Object(mapOf("top" to num(it.top), "start" to num(it.start), "bottom" to num(it.bottom), "end" to num(it.end)))
                },
                "frozenColumns" to num(component.frozenColumns.toDouble()),
                "frozenBackground" to str(component.frozenBackground?.toString()),
                // 行の出どころ（onRowTap の item は JSON に書いた行のまま、index は rows の中の番号）。
                "rowSources" to JsonValue.Array(
                    component.rowSources.map {
                        JsonValue.Object(
                            mapOf("item" to it.item, "index" to JsonValue.Number(it.index.toDouble()), "values" to JsonValue.Array(it.values)),
                        )
                    },
                ),
                // bind は書いた表だけ（state. を含むパス）。
                *component.bind?.let { arrayOf("bind" to str(it.toString())) }.orEmpty(),
            )
            is SduiComponent.Confetti -> obj(
                "confetti",
                "count" to num(component.count.toDouble()),
                "colors" to JsonValue.Array(component.colors.map { JsonValue.Str(it.toString()) }),
                "origin" to str(component.origin.rawValue),
                "duration" to num(component.duration),
                "delay" to num(component.delay),
                "seed" to num(component.seed.toDouble()),
                "trigger" to component.trigger,
            )
            is SduiComponent.Skeleton -> obj(
                "skeleton",
                "shape" to str(component.shape.rawValue),
                "lines" to num(component.lines.toDouble()),
                "color" to str(component.color?.toString()),
            )
            is SduiComponent.List -> obj("list", "axis" to str(component.axis.rawValue), "anchor" to str(component.anchor.rawValue), "spacing" to num(component.spacing), "entries" to entries(component.entries))
            is SduiComponent.Grid -> obj(
                "grid",
                "columns" to num(component.columns.toDouble()),
                "spacing" to num(component.spacing),
                "entries" to entries(component.entries),
                *component.minColumnWidth?.let { arrayOf("minColumnWidth" to num(it)) }.orEmpty(),
            )
            is SduiComponent.Pager -> obj(
                "pager",
                "entries" to entries(component.entries),
                "bind" to path(component.bind),
                "showsIndicator" to JsonValue.Bool(component.showsIndicator),
                "indicatorColor" to str(component.indicatorColor.toString()),
                "indicatorActiveColor" to str(component.indicatorActiveColor.toString()),
            )
            is SduiComponent.SwipeCards -> obj(
                "swipeCards",
                "entries" to entries(component.entries),
                "bind" to path(component.bind),
                "visibleCount" to num(component.visibleCount.toDouble()),
                "threshold" to num(component.threshold),
                "leftLabel" to str(component.leftLabel),
                "rightLabel" to str(component.rightLabel),
            )
            SduiComponent.Async -> obj("async")
            is SduiComponent.TextField -> obj(
                "textField",
                "bind" to path(component.bind),
                "placeholder" to str(component.placeholder),
                "keyboard" to str(component.keyboard.rawValue),
                "contentType" to str(component.contentType?.rawValue),
                "secure" to JsonValue.Bool(component.secure),
                "maxLength" to num(component.maxLength?.toDouble()),
                "disabled" to JsonValue.Bool(component.disabled),
                "minRows" to num(component.minRows.toDouble()),
                "maxRows" to num(component.maxRows.toDouble()),
                "isMultiline" to JsonValue.Bool(component.isMultiline),
                "returnInsertsNewline" to JsonValue.Bool(component.returnInsertsNewline),
                "submitLabel" to str(component.submitLabel?.rawValue),
                "autocorrect" to (component.autocorrect?.let { JsonValue.Bool(it) } ?: JsonValue.Null),
                "autocapitalize" to str(component.autocapitalize?.rawValue),
                "autocorrects" to JsonValue.Bool(component.autocorrects),
                "capitalization" to str(component.capitalization.rawValue),
            )
            is SduiComponent.Panel -> obj("panel", "bind" to path(component.bind), "edge" to JsonValue.Str(component.edge.rawValue))
            is SduiComponent.Toggle -> obj(
                "toggle",
                "bind" to path(component.bind),
                "label" to str(component.label),
                "disabled" to JsonValue.Bool(component.disabled),
                "tint" to str(component.tint?.toString()),
                "variant" to str(component.variant.rawValue),
            )
            is SduiComponent.Slider -> obj(
                "slider",
                "bind" to path(component.bind),
                "min" to num(component.min),
                "max" to num(component.max),
                "step" to num(component.step),
                "range" to JsonValue.Bool(component.isRange),
                "disabled" to JsonValue.Bool(component.disabled),
                "tint" to str(component.tint?.toString()),
            )
            is SduiComponent.Calendar -> obj(
                "calendar",
                "bind" to path(component.bind),
                "range" to JsonValue.Bool(component.isRange),
                "min" to str(component.min?.toString()),
                "max" to str(component.max?.toString()),
                "disabledDates" to JsonValue.Array(component.disabledDates.sorted().map { JsonValue.Str(it.toString()) }),
                "labels" to JsonValue.Object(component.labels.entries.associate { it.key.toString() to JsonValue.Str(it.value) }),
                "weekStart" to str(component.weekStart.rawValue),
                "locale" to str(component.language.rawValue),
                "today" to str(component.today?.toString()),
                "disabled" to JsonValue.Bool(component.disabled),
                "tint" to str(component.tint?.toString()),
            )
            is SduiComponent.DatePicker -> obj(
                "datePicker",
                "bind" to path(component.bind),
                "placeholder" to str(component.placeholder),
                "min" to str(component.min?.toString()),
                "max" to str(component.max?.toString()),
                "disabled" to JsonValue.Bool(component.disabled),
                "format" to str(component.format?.pattern),
                "locale" to str(component.format?.language?.rawValue),
            )
            is SduiComponent.Picker -> obj(
                "picker",
                "bind" to path(component.bind),
                "options" to JsonValue.Array(component.options.map { JsonValue.Object(mapOf("value" to it.value, "label" to str(it.label))) }),
                "placeholder" to str(component.placeholder),
                "disabled" to JsonValue.Bool(component.disabled),
            )
            is SduiComponent.Unknown -> obj("unknown", "type" to str(component.type))
        }
    }

    /** markdown のかたまりを、表の短い形にする。 */

    // 文字だけのセルは文字、見た目付きのセルは書いたキーだけのオブジェクト（見た目は table/cells.json が比べる）。
    private fun describeCell(cell: SduiTableCell): JsonValue {
        if (cell == SduiTableCell(cell.text)) return JsonValue.Str(cell.text)
        val fields = linkedMapOf<String, JsonValue>("text" to JsonValue.Str(cell.text))
        cell.icon?.let { fields["icon"] = JsonValue.Str(it) }
        cell.color?.let { fields["color"] = JsonValue.Str(it.toString()) }
        cell.background?.let { fields["background"] = JsonValue.Str(it.toString()) }
        cell.fontWeight?.let { fields["fontWeight"] = JsonValue.Number(it.toDouble()) }
        cell.textDecoration?.let { fields["textDecoration"] = JsonValue.Str(it.rawValue) }
        cell.alt?.let { fields["alt"] = JsonValue.Str(it) }
        return JsonValue.Object(fields)
    }

    /** 上限の長さの壊れた HTML・長い箇条書きでも、長さに比例する時間で読み終える。 */
    @Test
    fun longHtmlIsReadInLinearTime() {
        for (unit in listOf("<li>a", "<p>b", "<b><i>", "&", "</", "<a href='", "<svg>", "<table><td>", "</p>")) {
            val props = mapOf("text" to JsonValue.Str("<ul><li>a" + unit.repeat(50_000 / unit.length)))
            val start = System.nanoTime()
            SduiComponent.resolve("html", props, "props", null, null)
            assertTrue(System.nanoTime() - start < 5_000_000_000, unit)
        }
    }

    private fun describeBlock(block: SduiMarkdownBlock, codeBackground: SduiColor): JsonValue {
        fun spans(list: List<SduiTextSpan>) = JsonValue.Array(list.map { compactSpan(it, codeBackground) })
        fun obj(vararg pairs: Pair<String, JsonValue>) = JsonValue.Object(mapOf(*pairs))
        return when (block) {
            is SduiMarkdownBlock.Paragraph -> obj("type" to JsonValue.Str("paragraph"), "spans" to spans(block.spans))
            is SduiMarkdownBlock.Heading -> obj("type" to JsonValue.Str("heading"), "level" to JsonValue.Number(block.level.toDouble()), "spans" to spans(block.spans))
            is SduiMarkdownBlock.ListBlock -> obj(
                "type" to JsonValue.Str("list"),
                "ordered" to JsonValue.Bool(block.ordered),
                "start" to JsonValue.Number(block.start.toDouble()),
                "items" to JsonValue.Array(block.items.map { spans(it) }),
            )
            is SduiMarkdownBlock.Code -> obj(
                "type" to JsonValue.Str("code"),
                "text" to JsonValue.Str(block.text),
                "language" to (block.language?.let { JsonValue.Str(it) } ?: JsonValue.Null),
            )
            SduiMarkdownBlock.Divider -> obj("type" to JsonValue.Str("divider"))
            is SduiMarkdownBlock.Image -> obj(
                "type" to JsonValue.Str("image"),
                "url" to JsonValue.Str(block.url),
                "alt" to (block.alt?.let { JsonValue.Str(it) } ?: JsonValue.Null),
                "width" to (block.width?.let { JsonValue.Number(it.toDouble()) } ?: JsonValue.Null),
                "height" to (block.height?.let { JsonValue.Number(it.toDouble()) } ?: JsonValue.Null),
                "aspectRatio" to JsonValue.Number(block.aspectRatio),
                "link" to (block.link?.let { JsonValue.Str(it) } ?: JsonValue.Null),
            )
            is SduiMarkdownBlock.Table -> obj(
                "type" to JsonValue.Str("table"),
                "columnCount" to JsonValue.Number(block.columnCount.toDouble()),
                "rowCount" to JsonValue.Number(block.rowCount.toDouble()),
                "cells" to JsonValue.Array(
                    block.cells.map {
                        obj(
                            "row" to JsonValue.Number(it.row.toDouble()),
                            "column" to JsonValue.Number(it.column.toDouble()),
                            "rowSpan" to JsonValue.Number(it.rowSpan.toDouble()),
                            "columnSpan" to JsonValue.Number(it.columnSpan.toDouble()),
                            "header" to JsonValue.Bool(it.header),
                            "align" to (it.align?.let { align -> JsonValue.Str(align.rawValue) } ?: JsonValue.Null),
                            "spans" to spans(it.spans),
                        )
                    },
                ),
            )
            is SduiMarkdownBlock.Indented -> {
                val inner = describeBlock(block.block, codeBackground) as JsonValue.Object
                JsonValue.Object(inner.fields + ("indent" to JsonValue.Number(block.level.toDouble())))
            }
        }
    }

    /** 部分を、表の短い形（指定のあるものだけ）にする。リンクの部分の色が既定なら書かない。 */
    private fun compactSpan(span: SduiTextSpan, codeBackground: SduiColor): JsonValue {
        val out = linkedMapOf<String, JsonValue>("text" to JsonValue.Str(span.text))
        when (val weight = span.fontWeight) {
            null -> Unit
            700 -> out["bold"] = JsonValue.Bool(true)
            else -> out["fontWeight"] = JsonValue.Number(weight.toDouble())
        }
        span.italic?.let { out["italic"] = JsonValue.Bool(it) }
        span.textDecoration?.let { if (it == SduiTextDecoration.STRIKETHROUGH) out["strike"] = JsonValue.Bool(true) else out["textDecoration"] = JsonValue.Str(it.rawValue) }
        if (span.fontFamily == SduiFontFamily.Monospace && span.backgroundColor == codeBackground) {
            out["code"] = JsonValue.Bool(true)
        } else {
            span.fontFamily?.let { out["fontFamily"] = JsonValue.Str(it.rawValue) }
            span.backgroundColor?.let { out["backgroundColor"] = JsonValue.Str(it.toString()) }
        }
        span.link?.let { out["link"] = it }
        val color = span.color
        if (color != null && !(span.link != null && color == SduiComponent.Markdown.DEFAULT_LINK_COLOR)) out["color"] = JsonValue.Str(color.toString())
        if (span.link != null && color == null) out["color"] = JsonValue.Null
        return JsonValue.Object(out)
    }

    /** 部分の見た目は、ノードの見た目に部分の指定を重ねる。リンクの部分は linkColor（無ければノードの色）。 */
    @Test
    fun spanStyleOverlaysTheNodeStyle() {
        val red = SduiColor(255, 0, 0, 255)
        val blue = SduiColor(0, 0, 255, 255)
        val green = SduiColor(0, 255, 0, 255)
        val base = SduiTextStyle(fontSize = 15.0, fontWeight = 400, color = red, italic = true, textDecoration = SduiTextDecoration.UNDERLINE, maxLines = 2)
        val plain = SduiTextSpan("が❤️").style(base, blue)
        assertEquals(base, plain)
        val bold = SduiTextSpan("太字", fontWeight = 700, italic = false, textDecoration = SduiTextDecoration.NONE, color = green).style(base, blue)
        assertEquals(base.copy(fontWeight = 700, italic = false, textDecoration = SduiTextDecoration.NONE, color = green), bold)
        assertEquals(blue, SduiTextSpan("リンク", color = green, link = JsonValue.Str("a")).style(base, blue).color)
        assertEquals(red, SduiTextSpan("リンク", color = green, link = JsonValue.Str("a")).style(base, null).color)
    }

    /** `spans` の 1 つを、表の expect と同じ形（全部のキー。指定が無ければ `null`）の JSON にする。 */
    private fun describeSpan(span: SduiTextSpan): JsonValue {
        fun str(s: String?): JsonValue = s?.let { JsonValue.Str(it) } ?: JsonValue.Null
        return JsonValue.Object(
            mapOf(
                "text" to JsonValue.Str(span.text),
                "fontSize" to (span.fontSize?.let { JsonValue.Number(it) } ?: JsonValue.Null),
                "fontWeight" to (span.fontWeight?.let { JsonValue.Number(it.toDouble()) } ?: JsonValue.Null),
                "color" to str(span.color?.toString()),
                "backgroundColor" to str(span.backgroundColor?.toString()),
                "italic" to (span.italic?.let { JsonValue.Bool(it) } ?: JsonValue.Null),
                "fontFamily" to str(span.fontFamily?.rawValue),
                "textDecoration" to str(span.textDecoration?.rawValue),
                "link" to (span.link ?: JsonValue.Null),
                "isLink" to JsonValue.Bool(span.link != null),
            ),
        )
    }

    /** 部分を描く文字の見た目を、表の resolved と同じ形にする。 */
    private fun describeStyle(style: SduiTextStyle): JsonValue {
        fun str(s: String?): JsonValue = s?.let { JsonValue.Str(it) } ?: JsonValue.Null
        return JsonValue.Object(
            mapOf(
                "fontSize" to (style.fontSize?.let { JsonValue.Number(it) } ?: JsonValue.Null),
                "fontWeight" to (style.fontWeight?.let { JsonValue.Number(it.toDouble()) } ?: JsonValue.Null),
                "color" to str(style.color?.toString()),
                "italic" to (style.italic?.let { JsonValue.Bool(it) } ?: JsonValue.Null),
                "fontFamily" to str(style.fontFamily?.rawValue),
                "textDecoration" to str(style.textDecoration?.rawValue),
                // ノードのグラデーションで塗る部分だけ、gradient: true を足す。
            ) + (if (style.colorGradient != null) mapOf("gradient" to JsonValue.Bool(true)) else emptyMap()),
        )
    }

    /** `schema/samples/async/` の表。 */
    @Test
    fun asyncTables() {
        val files = Samples.files("async")
        assertTrue(files.isNotEmpty(), "async tables are missing")
        for (file in files) {
            val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("${file.name}: cases are missing")
            assertTrue(cases.isNotEmpty(), "${file.name}: no cases")
            for (c in cases) {
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val published = c["published"]?.takeIf { !it.isNull }
                assertEquals(c["expect"]?.stringValue, SduiAsyncPhase.of(published).rawValue, name)
            }
        }
    }

    /** 共有の表 `schema/samples/marquee/offset.json`（流れる中身の位置）。Swift の `MarqueeTableTests` と同じ。 */
    @Test
    fun marqueeOffsetTable() {
        val file = Samples.files("marquee").first { it.name == "offset.json" }
        val rows = Samples.load(file)["rows"]?.arrayValue ?: fail("rows")
        assertTrue(rows.isNotEmpty(), "rows")

        // 数か、"Infinity" / "-Infinity" / "NaN" と書いた数。
        fun number(value: JsonValue?): Double = when (value) {
            is JsonValue.Number -> value.value
            JsonValue.Str("Infinity") -> Double.POSITIVE_INFINITY
            JsonValue.Str("-Infinity") -> Double.NEGATIVE_INFINITY
            JsonValue.Str("NaN") -> Double.NaN
            else -> fail("not a number: $value")
        }
        for (row in rows) {
            val direction = SduiMarqueeDirection.entries.firstOrNull { it.rawValue == row["direction"]?.stringValue } ?: fail("direction")
            val marquee = SduiComponent.Marquee(speed = number(row["speed"]), direction = direction)
            val actual = marquee.offset(
                number(row["seconds"]),
                number(row["contentWidth"]),
                number(row["frameWidth"]),
                row["paused"]?.boolValue ?: fail("paused"),
            )
            assertEquals(number(row["offset"]), actual, 1e-9, "$row")
        }
    }

    /** 共有の表 `schema/samples/confetti/frames.json`（紙吹雪の片の位置・向き・色）。Swift の `ConfettiTableTests` と同じ。 */
    @Test
    fun confettiFramesTable() {
        val file = Samples.files("confetti").first { it.name == "frames.json" }
        val rows = Samples.load(file)["rows"]?.arrayValue ?: fail("rows")
        assertTrue(rows.isNotEmpty(), "rows")

        fun number(value: JsonValue?): Double = when (value) {
            is JsonValue.Number -> value.value
            JsonValue.Str("Infinity") -> Double.POSITIVE_INFINITY
            JsonValue.Str("-Infinity") -> Double.NEGATIVE_INFINITY
            JsonValue.Str("NaN") -> Double.NaN
            else -> fail("not a number: $value")
        }
        var compared = 0
        for (row in rows) {
            val colors = (row["colors"]?.arrayValue ?: fail("colors")).mapNotNull { it.stringValue?.let(SduiColor::parse) }
            val origin = SduiConfettiOrigin.entries.firstOrNull { it.rawValue == row["origin"]?.stringValue } ?: fail("origin")
            val confetti = SduiComponent.Confetti(
                count = number(row["count"]).toInt(),
                colors = colors,
                origin = origin,
                duration = number(row["duration"]),
                seed = number(row["seed"]).toLong(),
            )
            val actual = confetti.pieces(number(row["ms"]), number(row["width"]), number(row["height"]))
            val expected = row["pieces"]?.arrayValue ?: fail("pieces")
            assertEquals(expected.map { number(it["index"]).toInt() }, actual.map { it.index }, "${row["ms"]}")
            for ((a, e) in actual.zip(expected)) {
                assertEquals(e["shape"]?.stringValue, a.shape.rawValue)
                for ((key, value) in listOf("x" to a.x, "y" to a.y, "width" to a.width, "height" to a.height, "rotation" to a.rotation, "squash" to a.squash)) {
                    assertEquals(number(e[key]), value, 1e-5, "$key of piece ${a.index} at ${row["ms"]}")
                }
                // 色は丸めの境目で 1 違いまで許す（sin・cos・exp の最後の桁は OS で違いうる）。
                val c = e["color"]?.stringValue?.let(SduiColor::parse) ?: fail("color")
                for ((x, y) in listOf(a.color.red to c.red, a.color.green to c.green, a.color.blue to c.blue, a.color.alpha to c.alpha)) {
                    assertTrue(kotlin.math.abs(x - y) <= 1, "color of piece ${a.index}: ${a.color} vs $c")
                }
                compared += 1
            }
        }
        assertTrue(compared > 50, "compared $compared pieces")
    }

    /** 共有の表 `schema/samples/skeleton/pulse.json`（明滅の不透明度と、文字の行の高さ・幅）。 */
    @Test
    fun skeletonPulseTable() {
        val file = Samples.files("skeleton").first { it.name == "pulse.json" }
        val table = Samples.load(file)
        val pulse = table["pulse"]?.arrayValue ?: fail("pulse")
        assertTrue(pulse.isNotEmpty(), "pulse")
        for (row in pulse) {
            val seconds = row["seconds"]?.numberValue ?: fail("seconds")
            val reduce = row["reduceMotion"]?.boolValue ?: fail("reduceMotion")
            val expected = row["opacity"]?.numberValue ?: fail("opacity")
            val actual = SduiComponent.Skeleton.pulseOpacity(seconds, reduce)
            assertEquals(expected, actual, 1e-9, "pulse at $seconds (reduceMotion=$reduce)")
        }
        val lines = table["lines"]?.arrayValue ?: fail("lines")
        assertTrue(lines.isNotEmpty(), "lines")
        for (row in lines) {
            val skeleton = SduiComponent.Skeleton(lines = row["lines"]?.numberValue?.toInt() ?: fail("lines"))
            assertEquals(row["height"]?.numberValue ?: fail("height"), skeleton.textHeight, 0.0)
            val widths = (row["widths"]?.arrayValue ?: fail("widths")).map { it.numberValue ?: fail("width") }
            assertEquals(widths, (0 until skeleton.lines).map { skeleton.lineWidthFraction(it) })
        }
    }

    /** 共有の表 `schema/samples/image/zoom.json`（`zoomable` の `image` の拡大）。Swift の `testImageZoomTable` と同じ。 */
    @Test
    fun imageZoomTable() {
        val file = Samples.files("image").first { it.name == "zoom.json" }
        val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("cases")
        assertTrue(cases.isNotEmpty(), "cases")
        for (row in cases) {
            val name = row["name"]?.stringValue ?: fail("name")
            fun number(value: JsonValue?, key: String): Double = value?.get(key)?.numberValue ?: fail("$name: $key")
            val size = (row["size"]?.arrayValue ?: fail("$name: size")).map { it.numberValue ?: fail("$name: size") }
            val (w, h) = size[0] to size[1]
            val from = row["from"]
            val start = SduiImageZoom.of(number(from, "scale"), number(from, "offsetX"), number(from, "offsetY"), w, h)
            val zoom = when (row["op"]?.stringValue) {
                "make" -> start
                "settle" -> start.settled()
                "pinch" -> start.pinched(number(row, "factor"), w, h)
                "pan" -> start.panned(number(row, "dx"), number(row, "dy"), w, h)
                "doubleTap" -> start.doubleTapped(number(row, "x"), number(row, "y"), w, h)
                else -> fail("$name: unknown op")
            }
            val expect = row["expect"]
            assertEquals(number(expect, "scale"), zoom.scale, 1e-9, name)
            assertEquals(number(expect, "offsetX"), zoom.offsetX, 1e-9, name)
            assertEquals(number(expect, "offsetY"), zoom.offsetY, 1e-9, name)
        }
    }

    /** JSON では書けない値（NaN・無限）は、元の大きさ・変えないとして扱う。Swift の `testNonFiniteValues` と同じ。 */
    @Test
    fun imageZoomNonFiniteValues() {
        assertEquals(SduiImageZoom.IDENTITY, SduiImageZoom.of(Double.NaN, 10.0, 10.0, 100.0, 100.0))
        assertEquals(1.0, SduiImageZoom.of(Double.POSITIVE_INFINITY, 0.0, 0.0).scale)
        val zoomed = SduiImageZoom.of(2.0, 10.0, -10.0, 100.0, 100.0)
        assertEquals(10.0, zoomed.offsetX)
        assertEquals(0.0, SduiImageZoom.of(2.0, Double.NaN, Double.POSITIVE_INFINITY, 100.0, 100.0).offsetX)
        assertEquals(zoomed, zoomed.pinched(Double.NaN, 100.0, 100.0))
        assertEquals(zoomed, zoomed.pinched(Double.POSITIVE_INFINITY, 100.0, 100.0))
        assertEquals(zoomed, zoomed.panned(Double.NaN, 0.0, 100.0, 100.0))
        // 掛けてあふれたら上限。-0.0 は 0.0 にそろえ、元の大きさと等しい。
        assertEquals(SduiImageZoom.MAX_SCALE, zoomed.pinched(1e308, 100.0, 100.0).scale)
        assertEquals(SduiImageZoom.IDENTITY, SduiImageZoom.of(1.0, -5.0, 0.0, 100.0, 100.0))
        // 枠の大きさが分からない（無限）ときは、拡大していればずらしをそのまま持つ。
        assertEquals(500.0, SduiImageZoom.of(2.0, 500.0, 0.0).offsetX)
        val tapped = SduiImageZoom.IDENTITY.doubleTapped(Double.NaN, 10.0, 100.0, 100.0)
        assertEquals(SduiImageZoom.DOUBLE_TAP_SCALE, tapped.scale)
        assertEquals(0.0, tapped.offsetX)
    }

    /** `image` の決まらない向きは 0 にして報告する（仕様 13 節。Swift 側の `testImageFrameZeroesUnsizedAxes` と同じ）。 */
    @Test
    fun imageFrameZeroesUnsizedAxes() {
        fun frame(props: Map<String, JsonValue>): Pair<SduiImageFrame, List<String>> {
            val issues = mutableListOf<String>()
            val style = SduiStyle.resolve(props, "p", null, null)
            val frame = SduiImageFrame.resolve(style, "p") { issues += it.key }
            return frame to issues.sorted()
        }
        val sized = mapOf("width" to JsonValue.Number(100.0), "height" to JsonValue.Number(60.0))
        assertEquals(SduiImageFrame(zeroWidth = false, zeroHeight = false) to emptyList(), frame(sized))
        assertEquals(emptyList(), frame(mapOf("width" to JsonValue.Str("fill"), "aspectRatio" to JsonValue.Number(2.0))).second)
        assertEquals(SduiImageFrame(zeroWidth = false, zeroHeight = false), frame(mapOf("aspectRatio" to JsonValue.Number(1.0))).first)
        assertEquals(
            SduiImageFrame(zeroWidth = false, zeroHeight = true) to listOf("invalidProp@p.height"),
            frame(mapOf("width" to JsonValue.Str("fill"))),
        )
        assertEquals(
            SduiImageFrame(zeroWidth = true, zeroHeight = true) to listOf("invalidProp@p.height", "invalidProp@p.width"),
            frame(emptyMap()),
        )
        // 読めない大きさは書かなかったものとする。
        assertEquals(SduiImageFrame(zeroWidth = true, zeroHeight = true), frame(mapOf("height" to JsonValue.Str("高い"))).first)
    }
}
