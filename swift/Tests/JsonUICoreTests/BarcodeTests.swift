import Foundation
import XCTest
@testable import JsonUICore

/// 共有の表 `schema/samples/barcode/code128.json`。Kotlin 側（`BarcodeTest`）と同じ表・同じ判定。
final class BarcodeTests: XCTestCase {
    private func table() throws -> JsonValue {
        try Samples.load(Samples.root.appendingPathComponent("barcode/code128.json"))
    }

    func testLinesMatchTheSharedTable() throws {
        let cases = try XCTUnwrap(try table()["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let value = try XCTUnwrap(c["value"]?.stringValue, "\(name): value is missing")
            let code = try XCTUnwrap(JsonUIBarcode.encode(value, format: .code128), "\(name): not encoded")
            XCTAssertEqual(code.symbols.map { Optional($0) }, c["symbols"]?.arrayValue?.map { $0.numberValue.map { Int($0) } }, "\(name): symbols")
            XCTAssertEqual(String((0..<code.size).map { code.isDark(x: $0) ? "1" : "0" }), c["modules"]?.stringValue, "\(name): modules")
            XCTAssertFalse(code.isDark(x: -1) || code.isDark(x: code.size), "\(name): outside is white")
        }
    }

    func testRejectedValuesAreNotEncoded() throws {
        let rows = try XCTUnwrap(try table()["rejected"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(rows.count, 5)
        for c in rows {
            let value = try XCTUnwrap(c["value"]?.stringValue)
            XCTAssertNil(JsonUIBarcode.encode(value, format: .code128), c["name"]?.stringValue ?? "?")
        }
    }

    func testLayoutMatchesTheSharedTable() throws {
        let rows = try XCTUnwrap(try table()["layout"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(rows.count, 6)
        for c in rows {
            let name = c["name"]?.stringValue ?? "?"
            func num(_ key: String) throws -> Double { try XCTUnwrap(c[key]?.numberValue, "\(name): \(key) is missing") }
            XCTAssertEqual(
                JsonUIBarcode.layout(width: try num("width"), modules: Int(try num("modules"))),
                JsonUIBarcode.Layout(module: try num("module"), x: try num("x")), name
            )
        }
    }
}
