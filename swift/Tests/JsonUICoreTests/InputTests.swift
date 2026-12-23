import XCTest
@testable import JsonUICore

/// `schema/samples/inputs/` の表。Kotlin 側（`InputTest`）と同じ表・同じ判定。
final class InputTests: XCTestCase {
    func testInputValueTables() throws {
        let files = try Samples.files("inputs")
        XCTAssertFalse(files.isEmpty, "input tables are missing")
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent)
            XCTAssertFalse(cases.isEmpty, file.lastPathComponent)
            for c in cases {
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                let collector = IssueCollector()
                let actual: JsonValue
                switch c["fn"]?.stringValue {
                case "text":
                    actual = .string(JsonUIComponent.TextField.text(of: c["value"] ?? .null, location: "props.bind", report: collector.report))
                case "isOn":
                    actual = .bool(JsonUIComponent.Toggle.isOn(of: c["value"] ?? .null, location: "props.bind", report: collector.report))
                case "selected":
                    let options = try XCTUnwrap(c["options"]?.arrayValue, name).map { JsonUIComponent.Picker.Option(value: $0, label: "") }
                    actual = JsonUIComponent.Picker.selectedIndex(of: c["value"] ?? .null, options: options, location: "props.bind", report: collector.report)
                        .map { .number(Double($0)) } ?? .null
                case "select":
                    let options = try XCTUnwrap(c["options"]?.arrayValue, name).map { JsonUIComponent.Picker.Option(value: $0, label: "") }
                    let index = try XCTUnwrap(c["index"]?.numberValue.flatMap { Int(exactly: $0) }, name)
                    let written = JsonUIComponent.Picker(bind: nil, options: options).select(index, current: c["value"] ?? .null)
                    // 書かない（nil）と null を書く（.some(.null)）を分けて見る。
                    if c["written"]?.boolValue == false {
                        XCTAssertNil(written, "\(name): must not write")
                        continue
                    }
                    actual = try XCTUnwrap(written, "\(name): must write")
                case "date":
                    actual = JsonUIComponent.DatePicker.date(of: c["value"] ?? .null, location: "props.bind", report: collector.report)
                        .map { .string($0.description) } ?? .null
                case "pickDate":
                    let picked = try XCTUnwrap(c["picked"]?.stringValue.flatMap(JsonUIDate.init(parsing:)), name)
                    let picker = JsonUIComponent.DatePicker(
                        bind: nil,
                        min: try Self.day(c["min"], name),
                        max: try Self.day(c["max"], name)
                    )
                    actual = picker.select(picked, current: c["value"] ?? .null).map(JsonValue.string) ?? .null
                case "display":
                    // props から読む（format・locale の報告の場所も確かめる）。
                    var props: [String: JsonValue] = ["bind": "d"]
                    if let format = c["format"], !format.isNull { props["format"] = format }
                    if let locale = c["locale"], !locale.isNull { props["locale"] = locale }
                    guard case let .datePicker(picker) = JsonUIComponent.resolve(
                        type: "datePicker", props: props, location: "props", report: collector.report
                    ) else {
                        XCTFail("\(name): not a date picker")
                        continue
                    }
                    actual = .string(picker.display(try XCTUnwrap(try Self.day(c["value"], name), name)))
                case "opening":
                    func day(_ key: String) throws -> JsonUIDate? { try Self.day(c[key], name) }
                    let picker = JsonUIComponent.DatePicker(bind: nil, min: try day("min"), max: try day("max"))
                    let range = picker.pickableRange
                    actual = [
                        "day": .string(picker.openingDay(value: try day("value"), today: try day("today")).description),
                        "lower": .string(range.lowerBound.description), "upper": .string(range.upperBound.description),
                    ]
                case "page":
                    let count = try XCTUnwrap(c["count"]?.numberValue.map { Int($0) }, name)
                    let page = JsonUIComponent.Pager.page(of: c["value"] ?? .null, count: count, location: "props.bind", report: collector.report)
                    actual = .number(Double(page))
                case "accept":
                    let field = JsonUIComponent.TextField(bind: nil, maxLength: c["maxLength"]?.numberValue.map { Int($0) })
                    let composing = try XCTUnwrap(c["composing"]?.boolValue, name)
                    let input = try XCTUnwrap(c["input"]?.stringValue, name)
                    let result = field.accept(input, current: try XCTUnwrap(c["current"]?.stringValue, name), composing: composing)
                    actual = .object([
                        "write": result.write.map(JsonValue.string) ?? .null,
                        "revert": result.revert.map(JsonValue.string) ?? .null,
                    ])
                case "syncsDisplay":
                    actual = .bool(JsonUIComponent.TextField.syncsDisplay(
                        shown: try XCTUnwrap(c["shown"]?.stringValue, name), value: try XCTUnwrap(c["value"]?.stringValue, name),
                        composing: try XCTUnwrap(c["composing"]?.boolValue, name), outside: try XCTUnwrap(c["outside"]?.boolValue, name)
                    ))
                case "settle":
                    let count = try XCTUnwrap(c["count"]?.numberValue.map { Int($0) }, name)
                    let settled = try XCTUnwrap(c["settled"]?.numberValue.map { Int($0) }, name)
                    let bound = try XCTUnwrap(c["bound"]?.boolValue, name)
                    actual = JsonUIComponent.Pager.settle(settled, value: c["value"] ?? .null, count: count, bound: bound)
                        .map { .number(Double($0)) } ?? .null
                case "sliderValue", "sliderBounds", "slide", "slideThumb", "nudge":
                    let slider = try Self.slider(c, name, report: collector.report)
                    let current = c["value"] ?? .null
                    switch c["fn"]?.stringValue {
                    case "sliderValue":
                        actual = .number(slider.value(of: current, location: "props.bind", report: collector.report))
                    case "sliderBounds":
                        let bounds = slider.bounds(of: current, location: "props.bind", report: collector.report)
                        actual = [.number(bounds.lowerBound), .number(bounds.upperBound)]
                    case "slide":
                        actual = slider.slide(to: try XCTUnwrap(c["raw"]?.numberValue, name), current: current) ?? .null
                    case "slideThumb":
                        let thumb = try XCTUnwrap(c["thumb"]?.stringValue.flatMap(JsonUISliderThumb.init(rawValue:)), name)
                        actual = slider.slide(thumb, to: try XCTUnwrap(c["raw"]?.numberValue, name), current: current) ?? .null
                    default:
                        let thumb = try c["thumb"].flatMap { $0.isNull ? nil : try XCTUnwrap($0.stringValue.flatMap(JsonUISliderThumb.init(rawValue:)), name) }
                        actual = slider.nudge(thumb, up: try XCTUnwrap(c["up"]?.boolValue, name), current: current) ?? .null
                    }
                    // 0 は符号も比べる（-0 を書かない・出さない）。
                    if case let .number(n) = actual, n == 0 { XCTAssertFalse(n.sign == .minus, "\(name): -0") }
                    if case let .array(items) = actual {
                        for case let .number(n) in items where n == 0 { XCTAssertFalse(n.sign == .minus, "\(name): -0") }
                    }
                case "nearestThumb":
                    func n(_ key: String) throws -> Double { try XCTUnwrap(c[key]?.numberValue, name) }
                    actual = JsonUIComponent.Slider.nearestThumb(at: try n("x"), lower: try n("lower"), upper: try n("upper"))
                        .map { .string($0.rawValue) } ?? .null
                case "thumbMovingBy":
                    actual = JsonUIComponent.Slider.thumb(
                        movingBy: try XCTUnwrap(c["dx"]?.numberValue, name), rightToLeft: try XCTUnwrap(c["rightToLeft"]?.boolValue, name)
                    ).map { .string($0.rawValue) } ?? .null
                case "release":
                    actual = .bool(JsonUIComponent.Slider.shouldRunOnChange(atStart: c["start"] ?? .null, atEnd: c["end"] ?? .null))
                case "edit":
                    let field = JsonUIComponent.TextField(bind: nil, maxLength: c["maxLength"]?.numberValue.map { Int($0) })
                    let input = try XCTUnwrap(c["input"]?.stringValue, name)
                    actual = field.edit(input, current: try XCTUnwrap(c["current"]?.stringValue, name)).map(JsonValue.string) ?? .null
                case "panelOpen":
                    actual = .bool(JsonUIComponent.Panel.isOpen(of: try XCTUnwrap(c["value"], name), location: "props.bind", report: collector.report))
                case "panelDismiss":
                    actual = .bool(JsonUIComponent.Panel.dismisses(value: try XCTUnwrap(c["value"], name), bound: try XCTUnwrap(c["bound"]?.boolValue, name)))
                case "drawerWidth":
                    actual = .number(JsonUIComponent.Panel.drawerWidth(windowWidth: try Self.number(c["windowWidth"], name)))
                default:
                    XCTFail("\(name): unknown fn")
                    continue
                }
                let expected = c["expected"] ?? .null
                // 文字列はコードポイントの並びで比べる（String の == は正規等価で比べるため）。
                if case let .string(a) = actual, case let .string(e) = expected {
                    XCTAssertEqual(Array(a.unicodeScalars), Array(e.unicodeScalars), name)
                } else {
                    XCTAssertTrue(actual.strictlyEquals(expected), "\(name): \(actual), expected \(expected)")
                }
                XCTAssertEqual(collector.issues.map(\.key).sorted(), (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue).sorted(), name)
            }
        }
    }

    /// 表の `props` から `slider` を読む（`bind` は足す。props の読み方の報告も `report` に流す）。
    private static func slider(_ c: JsonValue, _ name: String, report: @escaping JsonUIIssueReporter) throws -> JsonUIComponent.Slider {
        var props = try XCTUnwrap(c["props"]?.objectValue, name)
        props["bind"] = "v"
        if case let .slider(slider) = JsonUIComponent.resolve(type: "slider", props: props, location: "props", report: report) { return slider }
        return try XCTUnwrap(JsonUIComponent.Slider?.none, "\(name): not a slider")
    }

    /// 表の日付（`null` は指定なし）。読めない文字列は表の誤りとして失敗にする（黙って指定なしにしない）。
    private static func day(_ value: JsonValue?, _ name: String) throws -> JsonUIDate? {
        guard let value, !value.isNull else { return nil }
        return try XCTUnwrap(value.stringValue.flatMap(JsonUIDate.init(parsing:)), "\(name): bad date in the table")
    }

    /// 数か、"Infinity" / "-Infinity" / "NaN" と書いた数。書き忘れは失敗にする。
    private static func number(_ value: JsonValue?, _ label: String) throws -> Double {
        switch value {
        case let .number(n): return n
        case .string("Infinity"): return .infinity
        case .string("-Infinity"): return -.infinity
        case .string("NaN"): return .nan
        default: throw NSError(domain: "InputTests", code: 1, userInfo: [NSLocalizedDescriptionKey: "\(label): not a number"])
        }
    }
}
