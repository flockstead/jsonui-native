import XCTest
@testable import JsonUICore

/// 共有の表 `schema/samples/scroll-effect/transform.json`（`scrollEffect` の見た目の変化）。Kotlin の `ScrollEffectTest` と同じ。
final class ScrollEffectTests: XCTestCase {
    func testTransformTable() throws {
        let file = try XCTUnwrap(Samples.files("scroll-effect").first { $0.lastPathComponent == "transform.json" })
        let rows = try XCTUnwrap(try Samples.load(file)["rows"]?.arrayValue)
        XCTAssertFalse(rows.isEmpty)
        /// 数か、"Infinity" / "-Infinity" / "NaN" と書いた数。
        func number(_ value: JsonValue?) throws -> Double {
            switch value {
            case let .number(n): return n
            case .string("Infinity"): return .infinity
            case .string("-Infinity"): return -.infinity
            case .string("NaN"): return .nan
            default: throw NSError(domain: "ScrollEffectTests", code: 1, userInfo: [NSLocalizedDescriptionKey: "not a number: \(String(describing: value))"])
            }
        }
        for row in rows {
            let e = try XCTUnwrap(row["effect"])
            let effect = JsonUIScrollEffect(
                stretch: e["stretch"]?.boolValue ?? false, parallax: try e["parallax"].map(number) ?? 0, fade: e["fade"]?.boolValue ?? false
            )
            let actual = effect.transform(
                scrolled: try number(row["scrolled"]), pulled: try number(row["pulled"]), height: try number(row["height"]),
                reduceMotion: try XCTUnwrap(row["reduceMotion"]?.boolValue)
            )
            XCTAssertEqual(actual.scale, try number(row["scale"]), accuracy: 1e-9, "\(row)")
            XCTAssertEqual(actual.translateY, try number(row["translateY"]), accuracy: 1e-9, "\(row)")
            XCTAssertEqual(actual.opacity, try number(row["opacity"]), accuracy: 1e-9, "\(row)")
        }
    }

    /// 共有の表 `schema/samples/scroll-effect/stretch.json`（引き伸ばす子の決め方）。
    func testStretchIndexTable() throws {
        let file = try XCTUnwrap(Samples.files("scroll-effect").first { $0.lastPathComponent == "stretch.json" })
        let rows = try XCTUnwrap(try Samples.load(file)["rows"]?.arrayValue)
        XCTAssertFalse(rows.isEmpty)
        for row in rows {
            let document = try JsonUIDocument.parse(try XCTUnwrap(row["document"]))
            let shown = try XCTUnwrap(row["shown"]?.arrayValue).map { $0.boolValue ?? false }
            let refreshes = JsonUIRefreshRule.of(events: document.body.events, axis: .vertical) == .enabled
            let actual = JsonUIScrollEffect.stretchIndex(children: document.body.children, shown: { shown[$0] }, refreshes: refreshes)
            let expected: Int? = row["stretchIndex"]?.numberValue.map { Int($0) }
            XCTAssertEqual(actual, expected, "\(row["name"]?.stringValue ?? "")")
        }
    }
}
