import Foundation
import XCTest
@testable import JsonUICore

/// `schema/samples/lists/bottom-anchor.json`。Kotlin 側（`BottomAnchorTest`）と同じ表・同じ判定。
final class BottomAnchorTests: XCTestCase {
    func testBottomAnchorTable() throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("lists/bottom-anchor.json"))
        let rows = try XCTUnwrap(table["atBottom"]?.arrayValue)
        XCTAssertFalse(rows.isEmpty)
        for row in rows {
            let name = row["name"]?.stringValue ?? "?"
            let expected = try XCTUnwrap(row["expected"], "\(name): expected is missing")
            let actual = JsonUIBottomAnchor.isAtBottom(
                offset: try Self.number(row["offset"], name),
                content: try Self.number(row["content"], name),
                viewport: try Self.number(row["viewport"], name)
            )
            XCTAssertEqual(actual, expected.boolValue, name)
        }
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            var anchor = JsonUIBottomAnchor()
            let steps = c["steps"]?.arrayValue ?? []
            XCTAssertFalse(steps.isEmpty, "\(name): no steps")
            for (i, step) in steps.enumerated() {
                let label = "\(name) step \(i)"
                if let layout = step["layout"] {
                    let count = try XCTUnwrap(layout["count"]?.numberValue, label)
                    let action = anchor.layout(
                        last: layout["last"]?.stringValue,
                        count: Int(count),
                        offset: try Self.number(layout["offset"], label),
                        content: try Self.number(layout["content"], label),
                        viewport: try Self.number(layout["viewport"], label)
                    )
                    XCTAssertEqual(action.rawValue, step["action"]?.stringValue, label)
                } else if let scrolled = step["scrolled"] {
                    anchor.scrolled(
                        offset: try Self.number(scrolled["offset"], label),
                        content: try Self.number(scrolled["content"], label),
                        viewport: try Self.number(scrolled["viewport"], label)
                    )
                } else if let active = step["dragging"]?.boolValue {
                    anchor.dragging(active)
                } else {
                    XCTFail("\(label): unknown step")
                }
                XCTAssertEqual(anchor.atBottom, step["atBottom"]?.boolValue, label)
            }
        }
    }

    /// 数か、"NaN" / "Infinity" / "-Infinity" と書いた数。書き忘れは失敗にする。
    private static func number(_ value: JsonValue?, _ label: String) throws -> Double {
        switch value {
        case let .number(n): return n
        case .string("NaN"): return .nan
        case .string("Infinity"): return .infinity
        case .string("-Infinity"): return -.infinity
        default: throw NSError(domain: "BottomAnchorTests", code: 1, userInfo: [NSLocalizedDescriptionKey: "\(label): not a number"])
        }
    }
}
