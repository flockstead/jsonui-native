import XCTest
@testable import SduiNativeCore

/// `schema/samples/components/` の表。Kotlin 側（`ComponentTest`）と同じ表・同じ判定。
final class ComponentTests: XCTestCase {
    func testComponentTables() throws {
        let files = try Samples.files("components")
        XCTAssertFalse(files.isEmpty, "component tables are missing")
        var total = 0
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent)
            XCTAssertFalse(cases.isEmpty, file.lastPathComponent)
            for c in cases {
                total += 1
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                let type = try XCTUnwrap(c["type"]?.stringValue, "\(name): type is missing")
                var props = try XCTUnwrap(c["props"]?.objectValue, "\(name): props is missing")
                if let count = c["itemCount"]?.numberValue {
                    props["items"] = .array((0..<Int(count)).map { .number(Double($0)) })
                }
                if let count = c["pointCount"]?.numberValue {
                    props["items"] = .array([JsonValue](repeating: ["v": 1], count: Int(count)))
                }
                if let count = c["rowCount"]?.numberValue {
                    props["rows"] = .array([JsonValue](repeating: ["x"], count: Int(count)))
                }
                if let repeatSpec = c["textRepeat"]?.arrayValue, repeatSpec.count >= 2 {
                    let suffix = repeatSpec.count > 2 ? repeatSpec[2].stringValue ?? "" : ""
                    props["text"] = .string(String(repeating: repeatSpec[0].stringValue ?? "", count: Int(repeatSpec[1].numberValue ?? 0)) + suffix)
                }
                if let count = c["spanCount"]?.numberValue {
                    let repeated = [JsonValue](repeating: ["text": "あ"], count: Int(count))
                    props["spans"] = .array(repeated + (props["spans"]?.arrayValue ?? []))
                }
                let theme = try StyleTests.theme(c, name)
                let collector = IssueCollector()
                if let state = c["state"] {
                    // 評価前の props をノードとして読み、state を入れて描くときの props にする（text の format: markdown）。
                    var parseIssues: [SduiIssue] = []
                    let node = try XCTUnwrap(
                        SduiNode.parse(["type": .string(type), "props": .object(props)], location: "body", issues: &parseIssues), name
                    )
                    XCTAssertTrue(parseIssues.isEmpty, "\(name): \(parseIssues)")
                    props = node.resolvedProps(in: SduiScope(values: ["state": state]), location: "props", theme: theme, report: collector.report)
                }
                let component = SduiComponent.resolve(type: type, props: props, location: "props", theme: theme, report: collector.report)
                var actual = Self.describe(component)
                if c["itemCount"] != nil, case let .object(fields) = actual, let entries = fields["entries"]?.arrayValue {
                    // 多い項目は数と、キーが i:<添字> であることだけを比べる。
                    XCTAssertTrue(entries.enumerated().allSatisfy { $0.element["key"] == .string("i:\($0.offset)") }, name)
                    var counted = fields
                    counted["entries"] = nil
                    counted["entryCount"] = .number(Double(entries.count))
                    actual = .object(counted)
                }
                if c["rowCount"] != nil {
                    // 多い行は、読んだ行の数だけを比べる。
                    guard case let .table(table) = component else { return XCTFail("\(name): rowCount needs a table") }
                    XCTAssertTrue(table.rows.allSatisfy { $0 == ["x"] }, name)
                    actual = ["rowCount": .number(Double(table.rows.count))]
                }
                if c["pointCount"] != nil {
                    // 多い項目は、読んだ項目の数だけを比べる。
                    guard case let .chart(chart) = component else { return XCTFail("\(name): pointCount needs a chart") }
                    XCTAssertTrue(chart.series.allSatisfy { $0.values.allSatisfy { $0 == 1 } }, name)
                    actual = ["pointCount": .number(Double(chart.labels.count))]
                }
                if c["textRepeat"] != nil {
                    // 長い文字は、読んだ部分の文字数（コードポイント）と報告だけを比べる。
                    var spans: [SduiTextSpan] = []
                    var describeLast: (SduiTextSpan) -> JsonValue = Self.describe
                    if case let .text(text) = component {
                        spans = text.spans ?? []
                    } else if case let .markdown(markdown) = component {
                        if case let .paragraph(first)? = markdown.blocks.first { spans = first }
                        describeLast = { Self.compact($0, codeBackground: markdown.codeBackground) }
                    } else {
                        return XCTFail("\(name): textRepeat needs a text or a markdown")
                    }
                    let length = spans.reduce(0) { $0 + $1.text.unicodeScalars.count }
                    var fields: [String: JsonValue] = ["length": .number(Double(length)), "spanCount": .number(Double(spans.count))]
                    if c["expect"]?["lastSpan"] != nil {
                        fields["lastSpan"] = spans.last.map(describeLast) ?? .null
                    }
                    actual = .object(fields)
                }
                if c["spanCount"] != nil, case let .object(fields) = actual, let spans = fields["spans"]?.arrayValue {
                    // 多い部分は数と、どれも「あ」だけの部分であることだけを比べる。
                    let plain = Self.describe(SduiTextSpan(text: "あ"))
                    XCTAssertTrue(spans.allSatisfy { $0.strictlyEquals(plain) }, name)
                    var counted = fields
                    counted["spans"] = nil
                    counted["spanCount"] = .number(Double(spans.count))
                    actual = .object(counted)
                }
                if let resolved = c["resolved"]?.arrayValue {
                    // 部分ごとに描く文字の見た目（ノードの文字の見た目に、部分の指定を重ねたもの）。
                    guard case let .text(text) = component else { return XCTFail("\(name): resolved needs a text") }
                    let base = SduiTextStyle.resolve(props, location: "props", theme: theme, report: nil)
                    let styles = (text.spans ?? []).map { Self.describe($0.style(base: base, linkColor: text.linkColor)) }
                    XCTAssertEqual(resolved.count, styles.count, name)
                    for (e, a) in zip(resolved, styles) { XCTAssertTrue(a.strictlyEquals(e), "\(name): \(a), expected \(e)") }
                }
                let expected = try XCTUnwrap(c["expect"], name)
                XCTAssertTrue(actual.strictlyEquals(expected), "\(name): \(actual), expected \(expected)")
                XCTAssertEqual(
                    collector.issues.map(\.key).sorted(),
                    (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue).sorted(),
                    name
                )
            }
        }
        XCTAssertGreaterThan(total, 40)
    }

    /// 部分の見た目は、ノードの見た目に部分の指定を重ねる。リンクの部分は linkColor（無ければノードの色）。
    func testSpanStyleOverlaysTheNodeStyle() {
        let red = SduiColor(red: 255, green: 0, blue: 0, alpha: 255)
        let blue = SduiColor(red: 0, green: 0, blue: 255, alpha: 255)
        let green = SduiColor(red: 0, green: 255, blue: 0, alpha: 255)
        var base = SduiTextStyle()
        base.fontSize = 15
        base.fontWeight = 400
        base.color = red
        base.italic = true
        base.textDecoration = .underline
        base.maxLines = 2
        XCTAssertEqual(SduiTextSpan(text: "が❤️").style(base: base, linkColor: blue), base)
        var expected = base
        expected.fontWeight = 700
        expected.italic = false
        expected.textDecoration = SduiTextDecoration.none
        expected.color = green
        let bold = SduiTextSpan(text: "太字", fontWeight: 700, color: green, italic: false, textDecoration: SduiTextDecoration.none)
        XCTAssertEqual(bold.style(base: base, linkColor: blue), expected)
        XCTAssertEqual(SduiTextSpan(text: "リンク", color: green, link: "a").style(base: base, linkColor: blue).color, blue)
        XCTAssertEqual(SduiTextSpan(text: "リンク", color: green, link: "a").style(base: base, linkColor: nil).color, red)
    }

    /// 文字だけのセルは文字、見た目付きのセルは書いたキーだけのオブジェクト（見た目は `table/cells.json` が比べる）。
    static func describeCell(_ cell: SduiTableCell) -> JsonValue {
        if cell == SduiTableCell(text: cell.text) { return .string(cell.text) }
        var fields: [String: JsonValue] = ["text": .string(cell.text)]
        if let icon = cell.icon { fields["icon"] = .string(icon) }
        if let color = cell.color { fields["color"] = .string(color.description) }
        if let background = cell.background { fields["background"] = .string(background.description) }
        if let weight = cell.fontWeight { fields["fontWeight"] = .number(Double(weight)) }
        if let decoration = cell.textDecoration { fields["textDecoration"] = .string(decoration.rawValue) }
        if let alt = cell.alt { fields["alt"] = .string(alt) }
        return .object(fields)
    }

    /// `spans` の 1 つを、表の expect と同じ形（全部のキー。指定が無ければ `null`）の JSON にする。
    static func describe(_ span: SduiTextSpan) -> JsonValue {
        func opt(_ s: String?) -> JsonValue { s.map(JsonValue.string) ?? .null }
        return [
            "text": .string(span.text), "fontSize": span.fontSize.map(JsonValue.number) ?? .null,
            "fontWeight": span.fontWeight.map { .number(Double($0)) } ?? .null, "color": opt(span.color?.description),
            "backgroundColor": opt(span.backgroundColor?.description), "italic": span.italic.map(JsonValue.bool) ?? .null,
            "fontFamily": opt(span.fontFamily?.rawValue), "textDecoration": opt(span.textDecoration?.rawValue), "link": span.link ?? .null,
            "isLink": .bool(span.link != nil),
        ]
    }

    /// 部分を描く文字の見た目を、表の resolved と同じ形にする。
    static func describe(_ style: SduiTextStyle) -> JsonValue {
        func opt(_ s: String?) -> JsonValue { s.map(JsonValue.string) ?? .null }
        var fields: [String: JsonValue] = [
            "fontSize": style.fontSize.map(JsonValue.number) ?? .null, "fontWeight": style.fontWeight.map { .number(Double($0)) } ?? .null,
            "color": opt(style.color?.description), "italic": style.italic.map(JsonValue.bool) ?? .null,
            "fontFamily": opt(style.fontFamily?.rawValue), "textDecoration": opt(style.textDecoration?.rawValue),
        ]
        // ノードのグラデーションで塗る部分だけ、gradient: true を足す。
        if style.colorGradient != nil { fields["gradient"] = true }
        return .object(fields)
    }

    /// 上限の長さの壊れた HTML・長い箇条書きでも、長さに比例する時間で読み終える（項目を足すたびに全部を写すと、ここで数十秒かかる）。
    func testLongHTMLIsReadInLinearTime() {
        for unit in ["<li>a", "<p>b", "<b><i>", "&", "</", "<a href='", "<svg>", "<table><td>", "</p>"] {
            let text = "<ul><li>a" + String(repeating: unit, count: SduiHtml.maxLength / unit.unicodeScalars.count)
            let start = ContinuousClock.now
            _ = SduiHtml.parse(text, linkColor: nil, codeBackground: nil)
            XCTAssertLessThan(ContinuousClock.now - start, .seconds(5), unit)
        }
    }

    /// markdown のかたまりを、表の短い形にする。
    static func describe(_ block: SduiMarkdownBlock, codeBackground: SduiColor) -> JsonValue {
        func spans(_ list: [SduiTextSpan]) -> JsonValue { .array(list.map { compact($0, codeBackground: codeBackground) }) }
        switch block {
        case let .paragraph(s): return ["type": "paragraph", "spans": spans(s)]
        case let .heading(level, s): return ["type": "heading", "level": .number(Double(level)), "spans": spans(s)]
        case let .listBlock(ordered, start, items):
            return ["type": "list", "ordered": .bool(ordered), "start": .number(Double(start)), "items": .array(items.map(spans))]
        case let .code(text, language): return ["type": "code", "text": .string(text), "language": language.map(JsonValue.string) ?? .null]
        case .divider: return ["type": "divider"]
        case let .image(image):
            return [
                "type": "image", "url": .string(image.url), "alt": image.alt.map(JsonValue.string) ?? .null,
                "width": image.width.map { .number(Double($0)) } ?? .null, "height": image.height.map { .number(Double($0)) } ?? .null,
                "aspectRatio": .number(image.aspectRatio), "link": image.link.map(JsonValue.string) ?? .null
            ]
        case let .table(table):
            return [
                "type": "table", "columnCount": .number(Double(table.columnCount)), "rowCount": .number(Double(table.rowCount)),
                "cells": .array(table.cells.map { cell in
                    [
                        "row": .number(Double(cell.row)), "column": .number(Double(cell.column)), "rowSpan": .number(Double(cell.rowSpan)),
                        "columnSpan": .number(Double(cell.columnSpan)), "header": .bool(cell.header),
                        "align": cell.align.map { .string($0.rawValue) } ?? .null, "spans": spans(cell.spans)
                    ]
                })
            ]
        case let .indented(level, inner):
            guard case var .object(fields) = describe(inner, codeBackground: codeBackground) else { return .null }
            fields["indent"] = .number(Double(level))
            return .object(fields)
        }
    }

    /// 部分を、表の短い形（指定のあるものだけ）にする。リンクの部分の色が既定なら書かない。
    static func compact(_ span: SduiTextSpan, codeBackground: SduiColor) -> JsonValue {
        var out: [String: JsonValue] = ["text": .string(span.text)]
        if let weight = span.fontWeight {
            if weight == 700 { out["bold"] = true } else { out["fontWeight"] = .number(Double(weight)) }
        }
        if let italic = span.italic { out["italic"] = .bool(italic) }
        if let decoration = span.textDecoration {
            if decoration == .strikethrough { out["strike"] = true } else { out["textDecoration"] = .string(decoration.rawValue) }
        }
        if span.fontFamily == .monospace, span.backgroundColor == codeBackground {
            out["code"] = true
        } else {
            if let family = span.fontFamily { out["fontFamily"] = .string(family.rawValue) }
            if let background = span.backgroundColor { out["backgroundColor"] = .string(background.description) }
        }
        if let link = span.link { out["link"] = link }
        if let color = span.color, !(span.link != nil && color == SduiComponent.Markdown.defaultLinkColor) {
            out["color"] = .string(color.description)
        }
        if span.link != nil, span.color == nil { out["color"] = .null }
        return .object(out)
    }

    /// 解釈の結果を、表の expect と同じ形の JSON にする。
    static func describe(_ component: SduiComponent) -> JsonValue {
        func opt(_ s: String?) -> JsonValue { s.map(JsonValue.string) ?? .null }
        func path(_ p: JsonPath?) -> JsonValue { p.map { .array($0.segments.map(JsonValue.string)) } ?? .null }
        func entries(_ list: [SduiListEntry]) -> JsonValue {
            .array(list.map { ["index": .number(Double($0.index)), "key": .string($0.key)] })
        }
        switch component {
        case let .text(t):
            guard let spans = t.spans else { return ["component": "text", "text": .string(t.text)] }
            return ["component": "text", "text": .string(t.text), "spans": .array(spans.map(describe)), "linkColor": opt(t.linkColor?.description)]
        case let .markdown(m):
            return [
                "component": "markdown", "blocks": .array(m.blocks.map { describe($0, codeBackground: m.codeBackground) }),
                "spacing": .number(m.spacing), "codeBackground": .string(m.codeBackground.description),
                "linkColor": .string(m.linkColor.description),
            ]
        case let .image(i):
            return [
                "component": "image", "url": opt(i.url), "contentMode": .string(i.contentMode.rawValue), "alt": opt(i.alt),
                "zoomable": .bool(i.zoomable),
            ]
        case let .video(v):
            return [
                "component": "video", "url": opt(v.url), "poster": opt(v.poster), "autoplay": .bool(v.autoplay), "loop": .bool(v.loop),
                "muted": .bool(v.muted), "controls": .bool(v.controls), "contentMode": .string(v.contentMode.rawValue), "alt": opt(v.alt),
            ]
        case let .map(m):
            let pins: [JsonValue] = m.pins.map { pin -> JsonValue in
                [
                    "index": .number(Double(pin.index)), "latitude": .number(pin.coordinate.latitude),
                    "longitude": .number(pin.coordinate.longitude), "title": .string(pin.title), "tint": .string(pin.tint.description),
                    "item": pin.item,
                ]
            }
            return [
                "component": "map", "latitude": .number(m.center.latitude), "longitude": .number(m.center.longitude), "zoom": .number(m.zoom),
                "pins": .array(pins), "interactive": .bool(m.interactive), "alt": .string(m.alt),
            ]
        case let .icon(i):
            var fields: [String: JsonValue] = [
                "component": "icon", "name": opt(i.name), "size": .number(i.size), "color": opt(i.color?.description), "alt": opt(i.alt),
            ]
            // グラデーションのときだけ、その色の並び（#RRGGBBAA）を足す。
            if let g = i.colorGradient { fields["gradient"] = .array(g.stops.map { .string($0.color.description) }) }
            return .object(fields)
        case let .button(b): return ["component": "button", "title": .string(b.title), "disabled": .bool(b.disabled)]
        case let .column(c):
            var fields: [String: JsonValue] = ["component": "column", "spacing": .number(c.spacing), "alignment": .string(c.alignment.rawValue)]
            if !c.entries.isEmpty { fields["entries"] = entries(c.entries) }
            return .object(fields)
        case let .row(r):
            var fields: [String: JsonValue] = [
                "component": "row", "spacing": .number(r.spacing), "alignment": .string(r.alignment.rawValue),
                "wrap": .bool(r.wrap), "lineSpacing": .number(r.lineSpacing),
            ]
            // 書いたときだけ足す（前からの行をそのまま読むため）。
            if let width = r.minColumnWidth { fields["minColumnWidth"] = .number(width) }
            if r.lineAlignment != .start { fields["lineAlignment"] = .string(r.lineAlignment.rawValue) }
            if !r.entries.isEmpty { fields["entries"] = entries(r.entries) }
            return .object(fields)
        case let .stack(s): return ["component": "stack", "alignment": .string(s.alignment.rawValue)]
        case let .firstFit(f): return ["component": "firstFit", "axis": .string(f.axis.rawValue)]
        case let .spacer(s): return ["component": "spacer", "minLength": .number(s.minLength)]
        case let .scroll(s): return ["component": "scroll", "axis": .string(s.axis.rawValue), "showsIndicators": .bool(s.showsIndicators), "alignment": .string(s.alignment.rawValue), "stickyInset": .number(s.stickyInset)]
        case let .divider(d): return ["component": "divider", "thickness": .number(d.thickness), "color": opt(d.color?.description)]
        case let .progress(p):
            return [
                "component": "progress", "value": p.value.map { .number($0) } ?? .null, "shape": .string(p.shape.rawValue),
                "color": opt(p.color?.description), "trackColor": opt(p.trackColor?.description),
            ]
        case let .skeleton(k):
            return [
                "component": "skeleton", "shape": .string(k.shape.rawValue), "lines": .number(Double(k.lines)),
                "color": opt(k.color?.description),
            ]
        case let .marquee(m):
            return [
                "component": "marquee", "speed": .number(m.speed), "direction": .string(m.direction.rawValue),
                "spacing": .number(m.spacing), "alignment": .string(m.alignment.rawValue),
            ]
        case let .qrCode(q):
            return [
                "component": "qrCode", "value": .string(q.value), "errorCorrection": .string(q.errorCorrection.rawValue),
                "color": opt(q.color?.description), "version": q.code.map { .number(Double($0.version)) } ?? .null,
            ]
        case let .barcode(b):
            return [
                "component": "barcode", "value": .string(b.value), "format": .string(b.format.rawValue),
                "color": opt(b.color?.description), "modules": b.code.map { .number(Double($0.size)) } ?? .null,
            ]
        case let .table(t):
            let columns: [JsonValue] = t.columns.map { c in
                var out: [String: JsonValue] = [
                    "title": .string(c.title), "align": .string(c.align.rawValue), "width": c.width.map { .number($0) } ?? .null,
                ]
                // sortable は並べ替えられる列だけ書く（ほかの表の期待値を変えない）。
                if c.sortable { out["sortable"] = true }
                return .object(out)
            }
            let p = t.cellPadding
            var described: [String: JsonValue] = [
                "component": "table", "columns": .array(columns), "rows": .array(t.rows.map { .array($0.map(Self.describeCell)) }),
                "header": .bool(t.header), "striped": .bool(t.striped), "gridLines": .string(t.gridLines.rawValue),
                "headerBackground": .string(t.headerBackground.description), "stripeColor": .string(t.stripeColor.description),
                "dividerColor": opt(t.dividerColor?.description),
                "cellPadding": ["top": .number(p.top), "start": .number(p.start), "bottom": .number(p.bottom), "end": .number(p.end)],
                "frozenColumns": .number(Double(t.frozenColumns)), "frozenBackground": opt(t.frozenBackground?.description),
                // 行の出どころ（onRowTap の item は JSON に書いた行のまま、index は rows の中の番号）。
                "rowSources": .array(t.rowSources.map { ["item": $0.item, "index": .number(Double($0.index)), "values": .array($0.values)] }),
            ]
            // bind は書いた表だけ（state. を含むパス）。
            if let bind = t.bind { described["bind"] = .string(bind.description) }
            return .object(described)
        case let .chart(c):
            let series: [JsonValue] = c.series.map { s in
                ["name": .string(s.name), "values": .array(s.values.map { $0.map { .number($0) } ?? .null }), "color": opt(s.color?.description),
                 "variant": opt(s.variant?.rawValue)]
            }
            return [
                "component": "chart", "variant": .string(c.variant.rawValue), "labels": .array(c.labels.map(JsonValue.string)),
                "series": .array(series), "stacked": .bool(c.stacked), "min": c.min.map { .number($0) } ?? .null,
                "max": c.max.map { .number($0) } ?? .null, "showLegend": .bool(c.showLegend), "showGrid": .bool(c.showGrid),
                "valuePrefix": .string(c.valuePrefix), "valueSuffix": .string(c.valueSuffix), "alt": opt(c.alt),
                "gradient": .bool(c.gradient), "curve": .string(c.curve.rawValue), "tooltip": .bool(c.tooltip), "animate": .bool(c.animate),
            ]
        case let .confetti(c):
            return [
                "component": "confetti", "count": .number(Double(c.count)), "colors": .array(c.colors.map { .string($0.description) }),
                "origin": .string(c.origin.rawValue), "duration": .number(c.duration), "delay": .number(c.delay), "seed": .number(Double(c.seed)),
                "trigger": c.trigger,
            ]
        case let .list(l):
            return ["component": "list", "axis": .string(l.axis.rawValue), "anchor": .string(l.anchor.rawValue), "spacing": .number(l.spacing), "entries": entries(l.entries)]
        case let .grid(g):
            var fields: [String: JsonValue] = [
                "component": "grid", "columns": .number(Double(g.columns)), "spacing": .number(g.spacing), "entries": entries(g.entries),
            ]
            if let width = g.minColumnWidth { fields["minColumnWidth"] = .number(width) }
            return .object(fields)
        case let .pager(p):
            return [
                "component": "pager", "entries": entries(p.entries), "bind": path(p.bind), "showsIndicator": .bool(p.showsIndicator),
                "indicatorColor": .string(p.indicatorColor.description), "indicatorActiveColor": .string(p.indicatorActiveColor.description),
            ]
        case let .swipeCards(c):
            return [
                "component": "swipeCards", "entries": entries(c.entries), "bind": path(c.bind), "visibleCount": .number(Double(c.visibleCount)),
                "threshold": .number(c.threshold), "leftLabel": .string(c.leftLabel), "rightLabel": .string(c.rightLabel),
            ]
        case .async: return ["component": "async"]
        case let .textField(t):
            return [
                "component": "textField", "bind": path(t.bind), "placeholder": .string(t.placeholder),
                "keyboard": .string(t.keyboard.rawValue), "contentType": opt(t.contentType?.rawValue), "secure": .bool(t.secure),
                "maxLength": t.maxLength.map { .number(Double($0)) } ?? .null, "disabled": .bool(t.disabled),
                "minRows": .number(Double(t.minRows)), "maxRows": .number(Double(t.maxRows)), "submitLabel": opt(t.submitLabel?.rawValue),
                "isMultiline": .bool(t.isMultiline), "returnInsertsNewline": .bool(t.returnInsertsNewline),
                "autocorrect": t.autocorrect.map { .bool($0) } ?? .null, "autocapitalize": opt(t.autocapitalize?.rawValue),
                "autocorrects": .bool(t.autocorrects), "capitalization": .string(t.capitalization.rawValue),
            ]
        case let .panel(p):
            return ["component": "panel", "bind": path(p.bind), "edge": .string(p.edge.rawValue)]
        case let .toggle(t):
            return [
                "component": "toggle", "bind": path(t.bind), "label": .string(t.label), "disabled": .bool(t.disabled),
                "tint": opt(t.tint?.description), "variant": .string(t.variant.rawValue),
            ]
        case let .slider(sl):
            return [
                "component": "slider", "bind": path(sl.bind), "min": .number(sl.min), "max": .number(sl.max),
                "step": sl.step.map { .number($0) } ?? .null, "range": .bool(sl.isRange), "disabled": .bool(sl.disabled),
                "tint": opt(sl.tint?.description),
            ]
        case let .datePicker(d):
            return [
                "component": "datePicker", "bind": path(d.bind), "placeholder": .string(d.placeholder),
                "min": opt(d.min?.description), "max": opt(d.max?.description), "disabled": .bool(d.disabled),
                "format": opt(d.format?.pattern), "locale": opt(d.format?.language.rawValue),
            ]
        case let .calendar(c):
            return [
                "component": "calendar", "bind": path(c.bind), "range": .bool(c.isRange), "min": opt(c.min?.description),
                "max": opt(c.max?.description), "disabledDates": .array(c.disabledDates.sorted().map { .string($0.description) }),
                "labels": .object(Dictionary(uniqueKeysWithValues: c.labels.map { ($0.key.description, JsonValue.string($0.value)) })),
                "weekStart": .string(c.weekStart.rawValue), "locale": .string(c.language.rawValue), "today": opt(c.today?.description),
                "disabled": .bool(c.disabled), "tint": opt(c.tint?.description),
            ]
        case let .picker(p):
            return [
                "component": "picker", "bind": path(p.bind),
                "options": .array(p.options.map { ["value": $0.value, "label": .string($0.label)] }),
                "placeholder": .string(p.placeholder), "disabled": .bool(p.disabled),
            ]
        case let .unknown(type): return ["component": "unknown", "type": .string(type)]
        }
    }

    /// 描画の ID は正規化しない（NFC と NFD の `が` は別の ID）。`String` の `==` では同じになる。
    func testEntryIdentityIsByScalars() {
        let list = SduiComponent.resolve(
            type: "list",
            props: ["items": [["id": "\u{304C}"], ["id": "\u{304B}\u{3099}"]], "key": "id"],
            location: "props", report: nil
        )
        guard case let .list(l) = list else { return XCTFail("not a list") }
        XCTAssertEqual(l.entries.count, 2)
        XCTAssertNotEqual(l.entries[0].id, l.entries[1].id)
        XCTAssertEqual(Set(l.entries.map(\.id)).count, 2)
        XCTAssertEqual(l.entries[1].locals, ["item": ["id": "\u{304B}\u{3099}"], "index": 1])
    }

    /// `schema/samples/async/` の表。
    func testAsyncTables() throws {
        let files = try Samples.files("async")
        XCTAssertFalse(files.isEmpty, "async tables are missing")
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent)
            XCTAssertFalse(cases.isEmpty, file.lastPathComponent)
            for c in cases {
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                let published = c["published"].flatMap { $0.isNull ? nil : $0 }
                XCTAssertEqual(SduiAsyncPhase.of(published).rawValue, c["expect"]?.stringValue, name)
            }
        }
    }
}

/// `schema/samples/icons/lookup.json`。Kotlin 側（`IconLookupTest`）と同じ表・同じ判定。
final class IconLookupTests: XCTestCase {
    func testLookupTable() throws {
        let file = try XCTUnwrap(try Samples.files("icons").first { $0.lastPathComponent == "lookup.json" })
        let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 5)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let names = { (key: String) in Set((c[key]?.arrayValue ?? []).compactMap { $0.stringValue.map { Array($0.unicodeScalars) } }) }
            let app = names("app")
            let builtIn = names("builtIn")
            let icon = SduiComponent.Icon(name: c["icon"]?.stringValue)
            let actual = icon.source(hasApp: { app.contains(Array($0.unicodeScalars)) }, hasBuiltIn: { builtIn.contains(Array($0.unicodeScalars)) })
            XCTAssertEqual(actual.rawValue, c["expect"]?.stringValue, name)
        }
    }
}

/// 共有の表 `schema/samples/marquee/offset.json`（流れる中身の位置）。Kotlin の `marqueeOffsetTable` と同じ。
final class MarqueeTableTests: XCTestCase {
    func testOffsetTable() throws {
        let file = try XCTUnwrap(Samples.files("marquee").first { $0.lastPathComponent == "offset.json" })
        let rows = try XCTUnwrap(try Samples.load(file)["rows"]?.arrayValue)
        XCTAssertFalse(rows.isEmpty)
        /// 数か、"Infinity" / "-Infinity" / "NaN" と書いた数。
        func number(_ value: JsonValue?) throws -> Double {
            switch value {
            case let .number(n): return n
            case .string("Infinity"): return .infinity
            case .string("-Infinity"): return -.infinity
            case .string("NaN"): return .nan
            default: throw NSError(domain: "MarqueeTableTests", code: 1, userInfo: [NSLocalizedDescriptionKey: "not a number: \(String(describing: value))"])
            }
        }
        for row in rows {
            let direction = try XCTUnwrap(row["direction"]?.stringValue.flatMap(SduiMarqueeDirection.init(rawValue:)))
            let marquee = SduiComponent.Marquee(speed: try number(row["speed"]), direction: direction)
            let actual = marquee.offset(
                atSeconds: try number(row["seconds"]), contentWidth: try number(row["contentWidth"]),
                frameWidth: try number(row["frameWidth"]), paused: try XCTUnwrap(row["paused"]?.boolValue)
            )
            XCTAssertEqual(actual, try number(row["offset"]), accuracy: 1e-9, "\(row)")
        }
    }
}

/// 共有の表 `schema/samples/confetti/frames.json`（紙吹雪の片の位置・向き・色）。Kotlin の `confettiFramesTable` と同じ。
final class ConfettiTableTests: XCTestCase {
    func testFramesTable() throws {
        let file = try XCTUnwrap(Samples.files("confetti").first { $0.lastPathComponent == "frames.json" })
        let rows = try XCTUnwrap(try Samples.load(file)["rows"]?.arrayValue)
        XCTAssertFalse(rows.isEmpty)
        func number(_ value: JsonValue?) throws -> Double {
            switch value {
            case let .number(n): return n
            case .string("Infinity"): return .infinity
            case .string("-Infinity"): return -.infinity
            case .string("NaN"): return .nan
            default: throw NSError(domain: "ConfettiTableTests", code: 1, userInfo: [NSLocalizedDescriptionKey: "not a number: \(String(describing: value))"])
            }
        }
        var compared = 0
        for row in rows {
            let colors = try XCTUnwrap(row["colors"]?.arrayValue).compactMap { $0.stringValue.flatMap(SduiColor.parse) }
            let confetti = SduiComponent.Confetti(
                count: Int(try number(row["count"])), colors: colors,
                origin: try XCTUnwrap(row["origin"]?.stringValue.flatMap(SduiConfettiOrigin.init(rawValue:))),
                duration: try number(row["duration"]), seed: UInt32(try number(row["seed"]))
            )
            let actual = confetti.pieces(atMilliseconds: try number(row["ms"]), width: try number(row["width"]), height: try number(row["height"]))
            let expected = try XCTUnwrap(row["pieces"]?.arrayValue)
            XCTAssertEqual(actual.map(\.index), try expected.map { Int(try number($0["index"])) }, "\(row["ms"] ?? .null)")
            for (a, e) in zip(actual, expected) {
                XCTAssertEqual(a.shape.rawValue, e["shape"]?.stringValue)
                for (key, value) in [("x", a.x), ("y", a.y), ("width", a.width), ("height", a.height), ("rotation", a.rotation), ("squash", a.squash)] {
                    XCTAssertEqual(value, try number(e[key]), accuracy: 1e-5, "\(key) of piece \(a.index) at \(row["ms"] ?? .null)")
                }
                // 色は丸めの境目で 1 違いまで許す（sin・cos・exp の最後の桁は OS で違いうる）。
                let c = try XCTUnwrap(e["color"]?.stringValue.flatMap(SduiColor.parse))
                for (x, y) in [(a.color.red, c.red), (a.color.green, c.green), (a.color.blue, c.blue), (a.color.alpha, c.alpha)] {
                    XCTAssertLessThanOrEqual(abs(Int(x) - Int(y)), 1, "color of piece \(a.index): \(a.color) vs \(c)")
                }
                compared += 1
            }
        }
        XCTAssertGreaterThan(compared, 50)
    }
}

/// 共有の表 `schema/samples/skeleton/pulse.json`（明滅の不透明度と、文字の行の高さ・幅）。Kotlin の `skeletonPulseTable` と同じ。
final class SkeletonTableTests: XCTestCase {
    func testPulseTable() throws {
        let file = try XCTUnwrap(Samples.files("skeleton").first { $0.lastPathComponent == "pulse.json" })
        let table = try Samples.load(file)
        let pulse = try XCTUnwrap(table["pulse"]?.arrayValue)
        XCTAssertFalse(pulse.isEmpty)
        for row in pulse {
            let seconds = try XCTUnwrap(row["seconds"]?.numberValue)
            let reduce = try XCTUnwrap(row["reduceMotion"]?.boolValue)
            let expected = try XCTUnwrap(row["opacity"]?.numberValue)
            let actual = SduiComponent.Skeleton.pulseOpacity(atSeconds: seconds, reduceMotion: reduce)
            XCTAssertEqual(actual, expected, accuracy: 1e-9, "pulse at \(seconds) (reduceMotion=\(reduce))")
        }
        let lines = try XCTUnwrap(table["lines"]?.arrayValue)
        XCTAssertFalse(lines.isEmpty)
        for row in lines {
            let skeleton = SduiComponent.Skeleton(lines: Int(try XCTUnwrap(row["lines"]?.numberValue)))
            XCTAssertEqual(skeleton.textHeight, try XCTUnwrap(row["height"]?.numberValue))
            let widths = try XCTUnwrap(row["widths"]?.arrayValue).map { try XCTUnwrap($0.numberValue) }
            XCTAssertEqual((0..<skeleton.lines).map(skeleton.lineWidthFraction), widths)
        }
    }
    /// `image` の決まらない向きは 0 にして報告する（仕様 13 節。Kotlin 側の `imageFrameZeroesUnsizedAxes` と同じ）。
    func testImageFrameZeroesUnsizedAxes() {
        func frame(_ props: [String: JsonValue]) -> (SduiImageFrame, [String]) {
            let collector = IssueCollector()
            let style = SduiStyle.resolve(props, location: "p", report: nil)
            let frame = SduiImageFrame.resolve(style, location: "p", report: collector.report)
            return (frame, collector.issues.map(\.key).sorted())
        }
        XCTAssertEqual(frame(["width": .number(100), "height": .number(60)]).0, SduiImageFrame(zeroWidth: false, zeroHeight: false))
        XCTAssertEqual(frame(["width": .number(100), "height": .number(60)]).1, [])
        XCTAssertEqual(frame(["width": .string("fill"), "aspectRatio": .number(2)]).1, [])
        XCTAssertEqual(frame(["aspectRatio": .number(1)]).0, SduiImageFrame(zeroWidth: false, zeroHeight: false))
        XCTAssertEqual(frame(["width": .string("fill")]).0, SduiImageFrame(zeroWidth: false, zeroHeight: true))
        XCTAssertEqual(frame(["width": .string("fill")]).1, ["invalidProp@p.height"])
        XCTAssertEqual(frame([:]).0, SduiImageFrame(zeroWidth: true, zeroHeight: true))
        XCTAssertEqual(frame([:]).1, ["invalidProp@p.height", "invalidProp@p.width"])
        // 読めない大きさは書かなかったものとする（報告は大きさの読みと、0 にしたことの 2 つ）。
        XCTAssertEqual(frame(["height": .string("高い")]).0, SduiImageFrame(zeroWidth: true, zeroHeight: true))
    }
}

/// 共有の表 `schema/samples/image/zoom.json`（`zoomable` の `image` の拡大）。Kotlin の `imageZoomTable` と同じ。
final class ImageZoomTableTests: XCTestCase {
    func testImageZoomTable() throws {
        let file = try XCTUnwrap(Samples.files("image").first { $0.lastPathComponent == "zoom.json" })
        let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
        XCTAssertFalse(cases.isEmpty)
        for row in cases {
            let name = try XCTUnwrap(row["name"]?.stringValue)
            let size = try XCTUnwrap(row["size"]?.arrayValue).map { try XCTUnwrap($0.numberValue) }
            let (w, h) = (size[0], size[1])
            let from = try XCTUnwrap(row["from"])
            func number(_ value: JsonValue?, _ key: String) throws -> Double { try XCTUnwrap(value?[key]?.numberValue, "\(name): \(key)") }
            let start = SduiImageZoom(
                scale: try number(from, "scale"), offsetX: try number(from, "offsetX"), offsetY: try number(from, "offsetY"), width: w, height: h
            )
            let zoom: SduiImageZoom
            switch row["op"]?.stringValue {
            case "make": zoom = start
            case "settle": zoom = start.settled()
            case "pinch": zoom = start.pinched(by: try number(row, "factor"), width: w, height: h)
            case "pan": zoom = start.panned(dx: try number(row, "dx"), dy: try number(row, "dy"), width: w, height: h)
            case "doubleTap": zoom = start.doubleTapped(x: try number(row, "x"), y: try number(row, "y"), width: w, height: h)
            default: return XCTFail("\(name): unknown op")
            }
            let expect = try XCTUnwrap(row["expect"])
            XCTAssertEqual(zoom.scale, try number(expect, "scale"), accuracy: 1e-9, name)
            XCTAssertEqual(zoom.offsetX, try number(expect, "offsetX"), accuracy: 1e-9, name)
            XCTAssertEqual(zoom.offsetY, try number(expect, "offsetY"), accuracy: 1e-9, name)
        }
    }

    /// JSON では書けない値（NaN・無限）は、元の大きさ・変えないとして扱う。Kotlin の `imageZoomNonFiniteValues` と同じ。
    func testNonFiniteValues() {
        XCTAssertEqual(SduiImageZoom(scale: .nan, offsetX: 10, offsetY: 10, width: 100, height: 100), .identity)
        XCTAssertEqual(SduiImageZoom(scale: .infinity, offsetX: 0, offsetY: 0).scale, 1)
        let zoomed = SduiImageZoom(scale: 2, offsetX: 10, offsetY: -10, width: 100, height: 100)
        XCTAssertEqual(zoomed.offsetX, 10)
        XCTAssertEqual(SduiImageZoom(scale: 2, offsetX: .nan, offsetY: .infinity, width: 100, height: 100).offsetX, 0)
        XCTAssertEqual(zoomed.pinched(by: .nan, width: 100, height: 100), zoomed)
        XCTAssertEqual(zoomed.pinched(by: .infinity, width: 100, height: 100), zoomed)
        XCTAssertEqual(zoomed.panned(dx: .nan, dy: 0, width: 100, height: 100), zoomed)
        // 掛けてあふれたら上限。-0 は 0 にそろえ、元の大きさと等しい。
        XCTAssertEqual(zoomed.pinched(by: 1e308, width: 100, height: 100).scale, SduiImageZoom.maxScale)
        XCTAssertEqual(SduiImageZoom(scale: 1, offsetX: -5, offsetY: 0, width: 100, height: 100), .identity)
        // 枠の大きさが分からない（無限）ときは、拡大していればずらしをそのまま持つ。
        XCTAssertEqual(SduiImageZoom(scale: 2, offsetX: 500, offsetY: 0, width: .infinity, height: .infinity).offsetX, 500)
        let tapped = SduiImageZoom.identity.doubleTapped(x: .nan, y: 10, width: 100, height: 100)
        XCTAssertEqual(tapped.scale, SduiImageZoom.doubleTapScale)
        XCTAssertEqual(tapped.offsetX, 0)
    }
}

