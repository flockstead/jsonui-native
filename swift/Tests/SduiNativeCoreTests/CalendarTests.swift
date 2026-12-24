import XCTest
@testable import SduiNativeCore

/// 共有の表 `schema/samples/calendar/behavior.json`（月のカレンダーの振る舞い）と、模型が決めた `model-random.json`。Kotlin の `CalendarTest` と同じ。
final class CalendarTests: XCTestCase {
    func testBehaviorTable() throws {
        // 手で書いた表と、Lean の模型（formal/calendar）が期待値を決めた表。
        let files = try Samples.files("calendar").filter { ["behavior.json", "model-random.json"].contains($0.lastPathComponent) }
        XCTAssertEqual(files.count, 2, "calendar tables")
        var cases: [JsonValue] = []
        for file in files {
            let more = try XCTUnwrap(try Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent)
            cases += more
        }
        XCTAssertGreaterThan(cases.count, 50)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            var props = c["props"]?.objectValue ?? [:]
            props["bind"] = "d"
            guard case let .calendar(calendar) = SduiComponent.resolve(type: "calendar", props: props, location: "props", report: nil) else {
                XCTFail("\(name): not a calendar")
                continue
            }
            func day(_ key: String) throws -> SduiDate { try XCTUnwrap(c[key]?.stringValue.flatMap(SduiDate.init(parsing:)), "\(name): \(key)") }
            func month(_ key: String) throws -> SduiCalendarMonth {
                try XCTUnwrap(c[key]?.stringValue.flatMap(SduiCalendarMonth.init(parsing:)), "\(name): \(key)")
            }
            func selection(_ s: SduiCalendarSelection?) -> JsonValue {
                guard let s else { return .null }
                let end: JsonValue = s.end.map { JsonValue.string($0.description) } ?? .null
                return ["start": .string(s.start.description), "end": end]
            }
            let collector = IssueCollector()
            let actual: JsonValue
            switch c["fn"]?.stringValue {
            case "selection":
                actual = selection(calendar.selection(of: c["value"] ?? .null, location: "bind", report: collector.report))
            case "selectable":
                actual = .bool(calendar.isSelectable(try day("day")))
            case "select":
                actual = calendar.select(try day("day"), current: c["current"] ?? .null) ?? .null
            case "mark":
                let s = c["selection"].flatMap(\.objectValue).flatMap { o -> SduiCalendarSelection? in
                    guard let start = o["start"]?.stringValue.flatMap(SduiDate.init(parsing:)) else { return nil }
                    return SduiCalendarSelection(start: start, end: o["end"]?.stringValue.flatMap(SduiDate.init(parsing:)))
                }
                actual = .string(calendar.mark(try day("day"), selection: s).rawValue)
            case "weeks":
                let weeks = calendar.weeks(of: try month("month"))
                actual = .array(weeks.map { week -> JsonValue in
                    .array(week.map { day -> JsonValue in day.map { JsonValue.number(Double($0.day)) } ?? .null })
                })
            case "opening":
                let s = calendar.selection(of: c["value"] ?? .null, location: "bind", report: nil)
                let today = c["deviceToday"]?.stringValue.flatMap(SduiDate.init(parsing:))
                actual = .string(calendar.openingMonth(selection: s, deviceToday: today).description)
            case "move":
                let delta = try XCTUnwrap(c["delta"]?.numberValue.flatMap { Int(exactly: $0) }, name)
                actual = calendar.month(try month("month"), movedBy: delta).map { JsonValue.string($0.description) } ?? .null
            case "names":
                actual = [
                    "weekdays": .array(calendar.weekdayNames.map(JsonValue.string)), "title": .string(calendar.title(of: try month("month"))),
                    "spoken": .string(calendar.accessibilityLabel(of: try day("day"))),
                    "previous": .string(calendar.previousMonthLabel), "next": .string(calendar.nextMonthLabel),
                ]
            default:
                XCTFail("\(name): unknown fn")
                continue
            }
            XCTAssertEqual(actual, c["expect"] ?? .null, name)
            XCTAssertEqual(collector.issues.map(\.key), (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue), name)
        }
    }

    /// 月の足し算は、Int の端でも落ちない。
    func testMonthAddingDoesNotOverflow() throws {
        let month = try XCTUnwrap(SduiCalendarMonth(year: 2026, month: 12))
        XCTAssertNil(month.adding(months: .max))
        XCTAssertNil(month.adding(months: .min))
    }
}
