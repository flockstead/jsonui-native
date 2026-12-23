import Foundation
import XCTest
@testable import JsonUICore

/// 共有の表 `schema/samples/qr/codes.json`。Kotlin 側（`QRCodeTest`）と同じ表・同じ判定。
final class QRCodeTests: XCTestCase {
    private func table() throws -> JsonValue {
        try Samples.load(Samples.root.appendingPathComponent("qr/codes.json"))
    }

    private func level(_ raw: String?) throws -> JsonUIQRCode.ErrorCorrection {
        try XCTUnwrap(raw.flatMap(JsonUIQRCode.ErrorCorrection.init(rawValue:)), "unknown errorCorrection \(raw ?? "nil")")
    }

    private func rows(_ code: JsonUIQRCode) -> [String] {
        (0..<code.size).map { y in String((0..<code.size).map { x in code.isDark(x: x, y: y) ? "1" : "0" }) }
    }

    private func check(_ cases: [JsonValue], _ label: String) throws {
        for c in cases {
            let name = "\(label): \(c["name"]?.stringValue ?? c["value"]?.stringValue ?? "?")"
            let value = try XCTUnwrap(c["value"]?.stringValue, "\(name): value is missing")
            let code = try XCTUnwrap(JsonUIQRCode.encode(value, errorCorrection: try level(c["errorCorrection"]?.stringValue)), "\(name): not encoded")
            XCTAssertEqual(c["version"]?.numberValue.map { Int($0) }, code.version, "\(name): version")
            XCTAssertEqual(c["mask"]?.numberValue.map { Int($0) }, code.mask, "\(name): mask")
            XCTAssertEqual(c["modules"]?.arrayValue?.compactMap(\.stringValue), rows(code), "\(name): modules")
        }
    }

    func testMatricesMatchTheSharedTable() throws {
        let cases = try XCTUnwrap(try table()["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 8)
        try check(cases, "qr/codes.json")
    }

    func testCapacityMatchesTheSharedTable() throws {
        let rows = try XCTUnwrap(try table()["capacity"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(rows.count, 8)
        for c in rows {
            let name = c["name"]?.stringValue ?? "?"
            let bytes = try XCTUnwrap(c["bytes"]?.numberValue.map { Int($0) }, "\(name): bytes is missing")
            let ecl = try level(c["errorCorrection"]?.stringValue)
            let expected = c["version"]?.numberValue.map { Int($0) }
            XCTAssertEqual(JsonUIQRCode.version(byteCount: bytes, errorCorrection: ecl), expected, name)
            // 実際に符号化しても同じ（入らなければ nil）。
            XCTAssertEqual(JsonUIQRCode.encode(String(repeating: "a", count: bytes), errorCorrection: ecl)?.version, expected, name)
        }
    }

    /// 型番ごとの容量（その数は入り、1 つ多いと次の型番。型番 40 の次は入らない）。表の写し間違いをここで見つける。
    func testCapacityByVersionMatchesTheSharedTable() throws {
        let byLevel = try XCTUnwrap(try table()["capacityByVersion"]?.objectValue)
        XCTAssertEqual(byLevel.count, 4)
        for (raw, list) in byLevel {
            let ecl = try level(raw)
            let caps = try XCTUnwrap(list.arrayValue).map { try XCTUnwrap($0.numberValue.map { Int($0) }, raw) }
            XCTAssertEqual(caps.count, 40, raw)
            for (i, cap) in caps.enumerated() {
                let version = i + 1
                XCTAssertEqual(JsonUIQRCode.version(byteCount: cap, errorCorrection: ecl), version, "\(raw) v\(version): \(cap) bytes")
                XCTAssertEqual(
                    JsonUIQRCode.version(byteCount: cap + 1, errorCorrection: ecl), version == 40 ? nil : version + 1,
                    "\(raw) v\(version): \(cap + 1) bytes"
                )
            }
            XCTAssertEqual(JsonUIQRCode.maxBytes(ecl), caps.last, "\(raw): maxBytes")
        }
    }

    func testLayoutMatchesTheSharedTable() throws {
        let rows = try XCTUnwrap(try table()["layout"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(rows.count, 8)
        for c in rows {
            let name = c["name"]?.stringValue ?? "?"
            func num(_ key: String) throws -> Double { try XCTUnwrap(c[key]?.numberValue, "\(name): \(key) is missing") }
            let actual = JsonUIQRCode.layout(width: try num("width"), height: try num("height"), modules: Int(try num("modules")))
            XCTAssertEqual(actual, JsonUIQRCode.Layout(module: try num("module"), x: try num("x"), y: try num("y")), name)
        }
    }

    /// 覚える数の境界（cap-1・cap・cap+1）と、使ったものは残ること。
    func testCacheKeepsTheRecentlyUsedUpToTheLimit() {
        let cache = QRCodeCache(limit: 3)
        XCTAssertNil(cache.code("", .medium))
        XCTAssertEqual(cache.count, 0)
        _ = cache.code("a", .medium)
        _ = cache.code("b", .medium)
        XCTAssertEqual(cache.count, 2)
        _ = cache.code("c", .medium)
        XCTAssertEqual(cache.count, 3)
        // a を使うと、いちばん前に使ったのは b になる。
        XCTAssertEqual(cache.code("a", .medium), JsonUIQRCode.encode("a", errorCorrection: .medium))
        _ = cache.code("d", .medium)
        XCTAssertEqual(cache.count, 3)
        XCTAssertTrue(cache.contains("a", .medium) && cache.contains("c", .medium) && cache.contains("d", .medium))
        XCTAssertFalse(cache.contains("b", .medium))
        // 段階が違えば別のもの。
        _ = cache.code("a", .high)
        XCTAssertFalse(cache.contains("c", .medium))
    }
}
