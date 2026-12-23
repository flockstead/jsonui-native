import Foundation
import XCTest
@testable import JsonUICore

/// 共有の表 `schema/samples/appear/visibility.json`（`appear` の見えたかの判定と動き始めの見た目）。Kotlin の `AppearTest` と同じ。
final class AppearTests: XCTestCase {
    func testReachedTable() throws {
        let table = try Self.table()
        let cases = try XCTUnwrap(table["reached"]?.arrayValue)
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let reached = JsonUIAppear.reached(frame: try Self.rect(c["frame"], name), window: try Self.rect(c["window"], name))
            XCTAssertEqual(reached, try XCTUnwrap(c["expect"]?.boolValue, name), name)
        }
    }

    func testStartTable() throws {
        let table = try Self.table()
        let cases = try XCTUnwrap(table["starts"]?.arrayValue)
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let kind = try XCTUnwrap(c["type"]?.stringValue.flatMap(JsonUITransitionKind.init(rawValue:)), name)
            let edge = try XCTUnwrap(c["edge"]?.stringValue.flatMap(JsonUIEdge.init(rawValue:)), name)
            let pose = JsonUIAppear.start(of: JsonUITransition(kind: kind, edge: edge))
            let expect = try XCTUnwrap(c["expect"], name)
            XCTAssertEqual(pose.opacity, try Self.number(expect["opacity"]), accuracy: 1e-9, "\(name) opacity")
            XCTAssertEqual(pose.offsetX, try Self.number(expect["offsetX"]), accuracy: 1e-9, "\(name) offsetX")
            XCTAssertEqual(pose.offsetY, try Self.number(expect["offsetY"]), accuracy: 1e-9, "\(name) offsetY")
            XCTAssertEqual(pose.scale, try Self.number(expect["scale"]), accuracy: 1e-9, "\(name) scale")
        }
    }

    func testViewportTable() throws {
        let table = try Self.table()
        let cases = try XCTUnwrap(table["viewports"]?.arrayValue)
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let visible: JsonUIAppear.Rect? = c["visible"] == .null ? nil : try Self.rect(c["visible"], name)
            let got = JsonUIAppear.viewport(frame: try Self.rect(c["frame"], name), visible: visible, window: try Self.rect(c["window"], name))
            let expect = try Self.rect(c["expect"], name)
            XCTAssertEqual(got.x, expect.x, accuracy: 1e-9, "\(name) x")
            XCTAssertEqual(got.y, expect.y, accuracy: 1e-9, "\(name) y")
            XCTAssertEqual(got.width, expect.width, accuracy: 1e-9, "\(name) width")
            XCTAssertEqual(got.height, expect.height, accuracy: 1e-9, "\(name) height")
        }
    }

    private static func table() throws -> JsonValue {
        let file = try XCTUnwrap(Samples.files("appear").first { $0.lastPathComponent == "visibility.json" })
        return try Samples.load(file)
    }

    private static func rect(_ value: JsonValue?, _ label: String) throws -> JsonUIAppear.Rect {
        let n = try XCTUnwrap(value?.arrayValue, label)
        XCTAssertEqual(n.count, 4, label)
        return JsonUIAppear.Rect(x: try number(n[0]), y: try number(n[1]), width: try number(n[2]), height: try number(n[3]))
    }

    /// 数か、"Infinity" / "-Infinity" / "NaN" と書いた数。書き忘れは失敗にする。
    private static func number(_ value: JsonValue?) throws -> Double {
        switch value {
        case let .number(n): return n
        case .string("Infinity"): return .infinity
        case .string("-Infinity"): return -.infinity
        case .string("NaN"): return .nan
        default: throw NSError(domain: "AppearTests", code: 1, userInfo: [NSLocalizedDescriptionKey: "not a number: \(String(describing: value))"])
        }
    }
}
