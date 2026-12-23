import XCTest
@testable import SduiNativeCore

/// `schema/samples/layout/aspect-fit.json` の表（`aspectRatio` の枠の大きさ）。Kotlin 側（`AspectRatioFitTest`）と同じ表・同じ判定。
final class AspectRatioFitTests: XCTestCase {
    func testTable() throws {
        let file = Samples.root.appendingPathComponent("layout/aspect-fit.json")
        let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 14)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let ratio = try XCTUnwrap(c["ratio"]?.numberValue, name)
            let limit = c["limit"]?.numberValue ?? SduiAspectRatioFit.limit
            let size = SduiAspectRatioFit.size(ratio: ratio, width: c["width"]?.numberValue, height: c["height"]?.numberValue, limit: limit)
            let expect = try XCTUnwrap(c["expect"]?.arrayValue, name).compactMap(\.numberValue)
            XCTAssertEqual(expect.count, 2, name)
            for (actual, expected) in zip([size.width, size.height], expect) {
                XCTAssertEqual(actual, expected, accuracy: max(abs(expected) * 1e-9, 1e-300), name)
            }
        }
    }

    /// 表に書けない値（無限・NaN・比が 0 以下）でも落ちず、有限の大きさを返す。
    func testValuesTheTableCannotHold() {
        XCTAssertEqual(SduiAspectRatioFit.size(ratio: 1, width: .infinity, height: .infinity), .init(width: 10_000, height: 10_000))
        XCTAssertEqual(SduiAspectRatioFit.size(ratio: 1, width: .nan, height: 100), .init(width: 0, height: 0))
        XCTAssertEqual(SduiAspectRatioFit.size(ratio: 0, width: 320, height: nil), .init(width: 320, height: 10_000))
        XCTAssertEqual(SduiAspectRatioFit.size(ratio: .nan, width: 320, height: 480), .init(width: 320, height: 480))
        XCTAssertEqual(SduiAspectRatioFit.size(ratio: .infinity, width: 320, height: 480), .init(width: 320, height: 480))
        XCTAssertEqual(SduiAspectRatioFit.size(ratio: 2, width: -5, height: 480), .init(width: 0, height: 0))
        let tiny = SduiAspectRatioFit.size(ratio: .leastNonzeroMagnitude, width: 320, height: nil)
        XCTAssertEqual(tiny.height, 10_000)
        XCTAssertTrue(tiny.width.isFinite)
    }
}
