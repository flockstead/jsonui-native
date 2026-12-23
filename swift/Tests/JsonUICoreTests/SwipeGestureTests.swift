import XCTest
@testable import JsonUICore

/// 共有の表 `schema/samples/lists/swipe.json`（行を横に払う操作の判定）。Kotlin の `SwipeGestureTest` と同じ。
final class SwipeGestureTests: XCTestCase {
    /// 数か、"Infinity" / "-Infinity" / "NaN" と書いた数。
    private func number(_ value: JsonValue?) throws -> Double {
        switch value {
        case let .number(n): return n
        case .string("Infinity"): return .infinity
        case .string("-Infinity"): return -.infinity
        case .string("NaN"): return .nan
        default: throw NSError(domain: "SwipeGestureTests", code: 1, userInfo: [NSLocalizedDescriptionKey: "not a number: \(String(describing: value))"])
        }
    }

    func testSwipeTable() throws {
        let file = try XCTUnwrap(Samples.files("lists").first { $0.lastPathComponent == "swipe.json" })
        let rows = try XCTUnwrap(try Samples.load(file)["rows"]?.arrayValue)
        XCTAssertFalse(rows.isEmpty)
        for row in rows {
            let name = row["name"]?.stringValue ?? ""
            if row["kind"]?.stringValue == "widths" {
                let actual = JsonUISwipeGesture.buttonWidths(
                    count: Int(try number(row["count"])), revealed: try number(row["revealed"]),
                    fullSwipe: try XCTUnwrap(row["fullSwipe"]?.boolValue, name)
                )
                let expected = try XCTUnwrap(row["expect"]?["widths"]?.arrayValue, name).map { try number($0) }
                XCTAssertEqual(actual.count, expected.count, name)
                for (a, e) in zip(actual, expected) { XCTAssertEqual(a, e, accuracy: 1e-9, name) }
                continue
            }
            let leading = Int(try number(row["leading"]))
            let trailing = Int(try number(row["trailing"]))
            let fullSwipe = try XCTUnwrap(row["fullSwipe"]?.boolValue, name)
            let width = try number(row["width"])
            let offset = try number(row["offset"])
            let expect = try XCTUnwrap(row["expect"], name)
            switch row["kind"]?.stringValue {
            case "drag":
                let actual = JsonUISwipeGesture.dragged(offset, leading: leading, trailing: trailing, fullSwipe: fullSwipe, width: width)
                XCTAssertEqual(actual, try number(expect["offset"]), accuracy: 1e-9, name)
            case "settle":
                let settle = JsonUISwipeGesture.settle(
                    offset, velocity: try number(row["velocity"]), leading: leading, trailing: trailing, fullSwipe: fullSwipe, width: width
                )
                let side = expect["side"]?.stringValue.flatMap(JsonUISwipeSide.init(rawValue:))
                let expected: JsonUISwipeSettle
                switch expect["settle"]?.stringValue {
                case "open": expected = .open(try XCTUnwrap(side, name))
                case "full": expected = .full(try XCTUnwrap(side, name))
                default: expected = .closed
                }
                XCTAssertEqual(settle, expected, name)
                let target = JsonUISwipeGesture.offset(of: settle, leading: leading, trailing: trailing, width: width)
                XCTAssertEqual(target, try number(expect["target"]), accuracy: 1e-9, name)
            default:
                XCTFail("unknown kind: \(name)")
            }
        }
    }
}
