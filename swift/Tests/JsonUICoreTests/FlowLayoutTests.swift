import XCTest
@testable import JsonUICore

/// `schema/samples/layout/flow.json` の表（`row` の `wrap` の置き方）と、Lean の模型（`formal/layout`）が決めた
/// `flow-model-random.json`。Kotlin 側（`FlowLayoutTest`）と同じ表・同じ判定。
final class FlowLayoutTests: XCTestCase {
    func testTable() throws {
        for file in ["flow.json", "flow-model-random.json"] {
            try check(Samples.load(Samples.root.appendingPathComponent("layout/\(file)")), file: file)
        }
    }

    private func check(_ table: JsonValue, file: String) throws {
        XCTAssertEqual(table["tolerance"]?.numberValue, JsonUIFlowLayout.tolerance)
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 19)
        for c in cases {
            let name = "\(file): \(c["name"]?.stringValue ?? "?")"
            let sizes = try XCTUnwrap(c["sizes"]?.arrayValue, name).map { pair -> JsonUIFlowLayout.Size in
                let n = pair.arrayValue?.compactMap(\.numberValue) ?? []
                return JsonUIFlowLayout.Size(width: n.first ?? 0, height: n.last ?? 0)
            }
            let alignment = try XCTUnwrap(c["alignment"]?.stringValue.flatMap(JsonUIAlignment.init(rawValue:)), name)
            let placement = JsonUIFlowLayout.place(
                sizes: sizes,
                width: c["width"]?.numberValue,
                spacing: c["spacing"]?.numberValue ?? 0,
                lineSpacing: c["lineSpacing"]?.numberValue ?? 0,
                alignment: alignment
            )
            let expect = try XCTUnwrap(c["expect"], name)
            let lines = expect["lines"]?.arrayValue?.map { $0.arrayValue?.compactMap(\.numberValue).map { Int($0) } ?? [] }
            XCTAssertEqual(placement.lines, lines, name)
            let positions = expect["positions"]?.arrayValue?.map { $0.arrayValue?.compactMap(\.numberValue) ?? [] } ?? []
            XCTAssertEqual(placement.positions.count, positions.count, name)
            for (actual, expected) in zip(placement.positions, positions) {
                XCTAssertEqual([actual.x, actual.y], expected, name)
            }
            XCTAssertEqual([placement.size.width, placement.size.height], expect["size"]?.arrayValue?.compactMap(\.numberValue), name)
        }
    }

    /// 表に書けない値（無限・NaN）でも落ちず、0 として扱う。無限の幅は決まらない幅（1 行）。
    func testValuesTheTableCannotHold() {
        let sizes = [JsonUIFlowLayout.Size(width: .nan, height: .infinity), .init(width: 100, height: 20)]
        let placement = JsonUIFlowLayout.place(sizes: sizes, width: .infinity, spacing: .nan, lineSpacing: .infinity, alignment: .center)
        XCTAssertEqual(placement.lines, [[0, 1]])
        XCTAssertEqual(placement.positions, [.init(x: 0, y: 10), .init(x: 0, y: 0)])
        XCTAssertEqual(placement.size, .init(width: 100, height: 20))
        XCTAssertEqual(JsonUIFlowLayout.place(sizes: [.init(width: 10, height: 10)], width: .nan, spacing: 0, lineSpacing: 0, alignment: .start).size,
                       .init(width: 10, height: 10))
    }
}
