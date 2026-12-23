import XCTest
@testable import JsonUICore

/// `schema/samples/accessibility/` の表。Kotlin 側（`AccessibilityTest`）と同じ表・同じ判定。
final class AccessibilityTests: XCTestCase {
    func testAccessibilityTables() throws {
        let files = try Samples.files("accessibility").filter { $0.lastPathComponent != "applied.json" }
        XCTAssertFalse(files.isEmpty, "accessibility tables are missing")
        var total = 0
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent)
            for c in cases {
                total += 1
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                let props = try XCTUnwrap(c["props"]?.objectValue, "\(name): props is missing")
                let collector = IssueCollector()
                let actual = Self.describe(JsonUIAccessibility.resolve(props, location: "props", report: collector.report))
                let expected = c["expect"] ?? .object([:])
                XCTAssertTrue(actual.strictlyEquals(expected), "\(name): \(actual), expected \(expected)")
                XCTAssertEqual(
                    collector.issues.map(\.key).sorted(),
                    (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue).sorted(),
                    name
                )
            }
        }
        XCTAssertGreaterThan(total, 5)
    }

    /// `schema/samples/accessibility/applied.json`: type のノードに実際に掛けるもの。
    func testAppliedTable() throws {
        let file = try XCTUnwrap(Samples.files("accessibility").first { $0.lastPathComponent == "applied.json" })
        let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 5)
        for c in cases {
            let name = "applied.json: \(c["name"]?.stringValue ?? "?")"
            let props = try XCTUnwrap(c["props"]?.objectValue, name)
            let type = try XCTUnwrap(c["type"]?.stringValue, name)
            let collector = IssueCollector()
            let actual = Self.describe(JsonUIAccessibility.resolve(props, location: "props", report: collector.report).applied(toType: type))
            XCTAssertEqual(collector.issues.map(\.key), [], name)
            XCTAssertTrue(actual.strictlyEquals(c["expect"] ?? .object([:])), "\(name): \(actual)")
        }
    }

    /// 報告先が無くても読める（読めない値は指定なし）。
    func testResolvesWithoutAReporter() {
        let a = JsonUIAccessibility.resolve(["accessibilityLabel": "", "accessibilityHeading": true], location: "props", report: nil)
        XCTAssertEqual(a, JsonUIAccessibility(heading: true))
        XCTAssertFalse(a.isEmpty)
        XCTAssertTrue(JsonUIAccessibility().isEmpty)
        XCTAssertFalse(JsonUIAccessibility(selected: true).isEmpty)
        XCTAssertFalse(JsonUIAccessibility(selected: false).isEmpty)
        XCTAssertTrue(JsonUIAccessibility(selected: nil).isEmpty)
    }

    static func describe(_ a: JsonUIAccessibility) -> JsonValue {
        var out: [String: JsonValue] = [:]
        if let v = a.label { out["label"] = .string(v) }
        if let v = a.hint { out["hint"] = .string(v) }
        if let v = a.hidden { out["hidden"] = .bool(v) }
        if let v = a.heading { out["heading"] = .bool(v) }
        if let v = a.selected { out["selected"] = .bool(v) }
        return .object(out)
    }
}
