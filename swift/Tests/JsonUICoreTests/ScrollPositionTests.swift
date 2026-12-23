import XCTest
@testable import JsonUICore

/// `schema/samples/layout/scroll-state.json` の表（`scroll` の `scrollState` で書くスクロールの様子）。Kotlin 側（`ScrollPositionTest`）と同じ表・同じ判定。
final class ScrollPositionTests: XCTestCase {
    private func table() throws -> JsonValue {
        try Samples.load(Samples.root.appendingPathComponent("layout/scroll-state.json"))
    }

    func testStepsTable() throws {
        let cases = try XCTUnwrap(table()["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 15)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let threshold = try XCTUnwrap(c["threshold"]?.numberValue, name)
            let offsets = try XCTUnwrap(c["offsets"]?.arrayValue, name)
            let expected = try XCTUnwrap(c["expect"]?.arrayValue, name)
            XCTAssertEqual(offsets.count, expected.count, name)
            var position = JsonUIScrollPosition.initial
            XCTAssertTrue(position.value.strictlyEquals(["scrolled": false, "direction": "none"]), name)
            for (i, offset) in offsets.enumerated() {
                position = position.next(offset: try XCTUnwrap(offset.numberValue, name), threshold: threshold)
                XCTAssertTrue(position.value.strictlyEquals(expected[i]), "\(name) [\(i)]: \(position.value), expected \(expected[i])")
            }
        }
    }

    func testParseTable() throws {
        let cases = try XCTUnwrap(table()["parse"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let props = try XCTUnwrap(c["props"]?.objectValue, name)
            let collector = IssueCollector()
            guard case let .scroll(scroll) = JsonUIComponent.resolve(type: "scroll", props: props, location: "body.props", report: collector.report)
            else { return XCTFail(name) }
            let actual: JsonValue = scroll.scrollState.map { ["path": .string($0.path.description), "threshold": .number($0.threshold)] } ?? .null
            XCTAssertTrue(actual.strictlyEquals(c["expect"] ?? .null), "\(name): \(actual)")
            XCTAssertEqual(collector.issues.map(\.key), c["issues"]?.arrayValue?.compactMap(\.stringValue), name)
        }
    }

    /// `list`・`grid` も同じキーを読む。
    func testListAndGridReadTheSameKeys() {
        let props: [String: JsonValue] = ["items": [], "scrollState": "s", "scrollThreshold": 10]
        let expected = JsonUIScrollStateBinding(path: JsonPath(["state", "s"]), threshold: 10)
        guard case let .list(list) = JsonUIComponent.resolve(type: "list", props: props, location: "p", report: nil),
              case let .grid(grid) = JsonUIComponent.resolve(type: "grid", props: props, location: "p", report: nil)
        else { return XCTFail() }
        XCTAssertEqual(list.scrollState, expected)
        XCTAssertEqual(grid.scrollState, expected)
    }

    /// 数でない位置は前の様子のまま。
    func testNonFiniteOffsetIsIgnored() {
        let down = JsonUIScrollPosition.initial.next(offset: 0).next(offset: 20)
        XCTAssertEqual(down.direction, .down)
        XCTAssertEqual(down.next(offset: .infinity), down)
        XCTAssertEqual(down.next(offset: .nan), down)
    }
}
