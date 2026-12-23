import XCTest
@testable import JsonUICore

/// `schema/samples/layout/sizing.json` の表（`column` / `row` の中の大きさの判定。Lean の模型 `formal/layout` が全部の組み合わせで
/// 期待値を決めた）。Kotlin 側（`MainAxisSizingTest`）と同じ表・同じ判定。
final class MainAxisSizingTests: XCTestCase {
    func testTable() throws {
        let cases = try XCTUnwrap(Samples.load(Samples.root.appendingPathComponent("layout/sizing.json"))["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 2000)
        for (i, c) in cases.enumerated() {
            let type = try XCTUnwrap(c["type"]?.stringValue)
            let props = c["props"]?.objectValue ?? [:]
            let axis = try XCTUnwrap(c["axis"]?.stringValue.flatMap(JsonUIAxis.init(rawValue:)))
            let unbounded = c["mainUnbounded"] == .bool(true)
            let emptyFills = c["emptyFills"] == .bool(true)
            let name = "case \(i): \(type) \(JsonValue.object(props)) \(axis) unbounded=\(unbounded) emptyFills=\(emptyFills)"
            let component = JsonUIComponent.resolve(type: type, props: props, location: "props", report: nil)
            let style = JsonUIStyle.resolve(props, location: "props", report: nil)
            let expect = try XCTUnwrap(c["expect"], name)
            XCTAssertEqual(
                component.stretches(style: style, axis: axis, mainUnbounded: unbounded, emptyFills: emptyFills),
                expect["stretches"] == .bool(true), "\(name): stretches"
            )
            XCTAssertEqual(component.hugsCrossAxis(style: style, axis: axis), expect["hugsCrossAxis"] == .bool(true), "\(name): hugsCrossAxis")
            XCTAssertEqual(component.followsCrossAxis(style: style, axis: axis), expect["followsCrossAxis"] == .bool(true), "\(name): followsCrossAxis")
        }
    }
}
