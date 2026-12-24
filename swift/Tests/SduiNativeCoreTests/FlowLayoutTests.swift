import XCTest
@testable import SduiNativeCore

/// `schema/samples/layout/flow.json` の表（`row` の `wrap` の置き方）と、Lean の模型（`formal/layout`）が決めた
/// `flow-model-random.json`。Kotlin 側（`FlowLayoutTest`）と同じ表・同じ判定。
final class FlowLayoutTests: XCTestCase {
    func testTable() throws {
        for file in ["flow.json", "flow-model-random.json"] {
            try check(Samples.load(Samples.root.appendingPathComponent("layout/\(file)")), file: file)
        }
    }

    private func check(_ table: JsonValue, file: String) throws {
        XCTAssertEqual(table["tolerance"]?.numberValue, SduiFlowLayout.tolerance)
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 19)
        for c in cases {
            let name = "\(file): \(c["name"]?.stringValue ?? "?")"
            let sizes = try XCTUnwrap(c["sizes"]?.arrayValue, name).map { pair -> SduiFlowLayout.Size in
                let n = pair.arrayValue?.compactMap(\.numberValue) ?? []
                return SduiFlowLayout.Size(width: n.first ?? 0, height: n.last ?? 0)
            }
            let alignment = try XCTUnwrap(c["alignment"]?.stringValue.flatMap(SduiAlignment.init(rawValue:)), name)
            let placement = SduiFlowLayout.place(
                sizes: sizes,
                width: c["width"]?.numberValue,
                spacing: c["spacing"]?.numberValue ?? 0,
                lineSpacing: c["lineSpacing"]?.numberValue ?? 0,
                alignment: alignment,
                lineAlignment: c["lineAlignment"]?.stringValue.flatMap(SduiAlignment.init(rawValue:)) ?? .start,
                columns: columns(c["columns"])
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

    private func columns(_ value: JsonValue?) -> SduiFlowLayout.Columns? {
        guard let count = value?["count"]?.numberValue, let width = value?["width"]?.numberValue else { return nil }
        return .init(count: Int(count), width: width)
    }

    /// 幅から列の数と幅を決める表（`minColumnWidth`。`row` の折り返しと `grid` で同じ）。
    func testColumnTable() throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("layout/flow.json"))
        XCTAssertEqual(table["columnTolerance"]?.numberValue, SduiFlowLayout.columnTolerance)
        let cases = try XCTUnwrap(table["columnCases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 16)
        for c in cases {
            let actual = SduiFlowLayout.columns(
                width: c["width"]?.numberValue, spacing: c["spacing"]?.numberValue ?? 0, minColumnWidth: c["minColumnWidth"]?.numberValue ?? 0,
                limit: c["limit"]?.numberValue.map { Int($0) }
            )
            XCTAssertEqual(actual, columns(c["expect"]), c["name"]?.stringValue ?? "?")
        }
        XCTAssertNil(SduiFlowLayout.columns(width: .infinity, spacing: 0, minColumnWidth: 160))
        XCTAssertNil(SduiFlowLayout.columns(width: 320, spacing: 0, minColumnWidth: .nan))
        XCTAssertEqual(SduiFlowLayout.columns(width: 1e9, spacing: .nan, minColumnWidth: 1)?.count, 10000)
        // 手で作った 0 個の列でも止まらない。
        XCTAssertEqual(
            SduiFlowLayout.place(
                sizes: [.init(width: 10, height: 10), .init(width: 10, height: 10)], width: 100, spacing: 0, lineSpacing: 0, alignment: .start,
                lineAlignment: .start, columns: .init(count: 0, width: .nan)
            ).lines, [[0], [1]]
        )
    }

    /// 表に書けない値（無限・NaN）でも落ちず、0 として扱う。無限の幅は決まらない幅（1 行）。
    func testValuesTheTableCannotHold() {
        let sizes = [SduiFlowLayout.Size(width: .nan, height: .infinity), .init(width: 100, height: 20)]
        let placement = SduiFlowLayout.place(sizes: sizes, width: .infinity, spacing: .nan, lineSpacing: .infinity, alignment: .center)
        XCTAssertEqual(placement.lines, [[0, 1]])
        XCTAssertEqual(placement.positions, [.init(x: 0, y: 10), .init(x: 0, y: 0)])
        XCTAssertEqual(placement.size, .init(width: 100, height: 20))
        XCTAssertEqual(SduiFlowLayout.place(sizes: [.init(width: 10, height: 10)], width: .nan, spacing: 0, lineSpacing: 0, alignment: .start).size,
                       .init(width: 10, height: 10))
    }
}
