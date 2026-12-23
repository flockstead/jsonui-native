import XCTest
@testable import JsonUICore

/// `schema/samples/layout/scroll-spy.json` の表（`scrollState` の `section`）と、Lean の模型が期待値を決めた
/// `scroll-spy-model-random.json`。Kotlin 側（`ScrollSpyTest`）と同じ表・同じ判定。
final class ScrollSpyTests: XCTestCase {
    private let files = ["layout/scroll-spy.json", "layout/scroll-spy-model-random.json"]

    func testTable() throws {
        for file in files { try table(file) }
    }

    private func table(_ path: String) throws {
        let file = Samples.root.appendingPathComponent(path)
        let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 25)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let ids = try XCTUnwrap(c["ids"]?.arrayValue, name).map(\.stringValue)
            let sticky = Set(try XCTUnwrap(c["sticky"]?.arrayValue, name).compactMap { $0.numberValue.map { Int($0) } })
            var frames: [Int: JsonUIScrollSpy.Frame] = [:]
            for (key, frame) in try XCTUnwrap(c["frames"]?.objectValue, name) {
                let index = try XCTUnwrap(Int(key), name)
                frames[index] = JsonUIScrollSpy.Frame(
                    top: try XCTUnwrap(frame["top"]?.numberValue, name), bottom: try XCTUnwrap(frame["bottom"]?.numberValue, name)
                )
            }
            let lazy = try XCTUnwrap(c["lazy"]?.boolValue, name)
            let atEnd = try XCTUnwrap(c["atEnd"]?.boolValue, name)
            let expected = try XCTUnwrap(c["expect"], name)
            // inset（stickyInset）が無い行は、5 つの引数の形で決める（0 と同じになること）。
            let actual = if let inset = c["inset"]?.numberValue {
                JsonUIScrollSpy.section(ids: ids, sticky: sticky, frames: frames, lazy: lazy, atEnd: atEnd, inset: inset)
            } else {
                JsonUIScrollSpy.section(ids: ids, sticky: sticky, frames: frames, lazy: lazy, atEnd: atEnd)
            }
            XCTAssertEqual(actual, expected.stringValue, name)
            if c["inset"] == nil {
                XCTAssertEqual(
                    JsonUIScrollSpy.section(ids: ids, sticky: sticky, frames: frames, lazy: lazy, atEnd: atEnd, inset: 0), actual, name
                )
            }
            if expected.stringValue == nil { XCTAssertTrue(expected.isNull, name) }
        }
    }

    /// 表の `holds`（`scrollTo` で節へ動かしている間の行き先。``JsonUIScrollSpy/hold(_:ids:sticky:offset:now:)``・`resolve`）。
    func testHolds() throws {
        for file in files { try holds(file) }
    }

    private func holds(_ path: String) throws {
        let file = Samples.root.appendingPathComponent(path)
        let cases = try XCTUnwrap(Samples.load(file)["holds"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let key = try XCTUnwrap(c["key"]?.stringValue, name)
            let ids = try XCTUnwrap(c["ids"]?.arrayValue, name).map(\.stringValue)
            let sticky = Set(try XCTUnwrap(c["sticky"]?.arrayValue, name).compactMap { $0.numberValue.map { Int($0) } })
            let from = try XCTUnwrap(c["from"], name).numberValue
            let now = try XCTUnwrap(c["now"]?.numberValue, name)
            var held = JsonUIScrollSpy.hold(key, ids: ids, sticky: sticky, offset: from, now: now)
            XCTAssertEqual(held != nil, try XCTUnwrap(c["held"]?.boolValue, name), name)
            for (i, step) in try XCTUnwrap(c["steps"]?.arrayValue, name).enumerated() {
                let found = try XCTUnwrap(step["found"], name).stringValue
                if let current = held {
                    held = JsonUIScrollSpy.resolve(
                        current, found: found, offset: try XCTUnwrap(step["offset"]?.numberValue, name),
                        atEnd: try XCTUnwrap(step["atEnd"]?.boolValue, name), now: try XCTUnwrap(step["now"]?.numberValue, name)
                    )
                }
                let section = held?.key ?? found
                let expected = try XCTUnwrap(step["expect"]?.stringValue, name)
                XCTAssertTrue(section.map { Array($0.unicodeScalars) == Array(expected.unicodeScalars) } ?? false, "\(name) #\(i)")
            }
        }
    }

    /// `value(section:)` は `section` を足す（無ければ `null`）。
    func testValueWithSection() {
        let value = JsonUIScrollPosition.initial.value(section: "a")
        XCTAssertTrue(value.strictlyEquals(["scrolled": false, "direction": "none", "section": "a"]))
        XCTAssertTrue(JsonUIScrollPosition.initial.value(section: nil).strictlyEquals(["scrolled": false, "direction": "none", "section": .null]))
    }
}
