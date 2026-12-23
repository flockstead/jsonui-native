import XCTest
@testable import JsonUICore

/// 共有の表 `schema/samples/swipe/deck.json`（`swipeCards` の指の動きから決めること）と、Lean の模型が期待値を決めた
/// `deck-model-random.json`（`top`・`current`・`decide` だけ）。Kotlin の `SwipeDeckTest` と同じ表・同じ判定。
final class SwipeDeckTests: XCTestCase {
    private func table() throws -> JsonValue {
        let file = try XCTUnwrap(Samples.files("swipe").first { $0.lastPathComponent == "deck.json" })
        return try Samples.load(file)
    }

    /// `section` の行（手で書いた表と模型の表を合わせたもの）。
    private func rows(_ section: String) throws -> [JsonValue] {
        let model = try XCTUnwrap(Samples.files("swipe").first { $0.lastPathComponent == "deck-model-random.json" })
        let hand = try XCTUnwrap(try table()[section]?.arrayValue)
        let generated = try Samples.load(model)[section]?.arrayValue ?? []
        return hand + generated
    }

    /// 表の数。`"Infinity"`・`"NaN"` は文字列で書いてある。
    private func number(_ value: JsonValue?, _ name: String) throws -> Double {
        switch value {
        case let .number(n)?: return n
        case .string("Infinity")?: return .infinity
        case .string("-Infinity")?: return -.infinity
        case .string("NaN")?: return .nan
        default: return try XCTUnwrap(nil as Double?, "\(name): not a number")
        }
    }

    func testTop() throws {
        let rows = try self.rows("top")
        XCTAssertGreaterThan(rows.count, 10)
        for row in rows {
            let name = row["name"]?.stringValue ?? "?"
            let collector = IssueCollector()
            let top = JsonUISwipeDeck.top(
                of: row["value"] ?? .null, count: Int(try number(row["count"], name)), location: "props.bind", report: collector.report
            )
            XCTAssertEqual(top, Int(try number(row["expect"], name)), name)
            XCTAssertEqual(collector.issues.map(\.key), row["reported"]?.boolValue == true ? ["invalidProp@props.bind"] : [], name)
        }
    }

    func testCurrent() throws {
        let rows = try self.rows("current")
        XCTAssertGreaterThan(rows.count, 5)
        for row in rows {
            let name = row["name"]?.stringValue ?? "?"
            func optional(_ key: String) throws -> Int? { row[key] == .null ? nil : Int(try number(row[key], name)) }
            let current = JsonUISwipeDeck.current(
                bound: try optional("bound"), local: Int(try number(row["local"], name)), pending: try optional("pending"),
                count: Int(try number(row["count"], name))
            )
            XCTAssertEqual(current, Int(try number(row["expect"], name)), name)
        }
    }

    func testDecide() throws {
        let rows = try self.rows("decide")
        XCTAssertGreaterThan(rows.count, 10)
        for row in rows {
            let name = row["name"]?.stringValue ?? "?"
            let direction = JsonUISwipeDeck.decide(
                offset: try number(row["offset"], name), velocity: try number(row["velocity"], name),
                width: try number(row["width"], name), threshold: try number(row["threshold"], name)
            )
            XCTAssertEqual(direction?.rawValue, row["expect"]?.stringValue, name)
        }
    }

    func testShape() throws {
        let rows = try XCTUnwrap(try table()["shape"]?.arrayValue)
        XCTAssertGreaterThan(rows.count, 5)
        for row in rows {
            let name = row["name"]?.stringValue ?? "?"
            let (o, w, t) = (try number(row["offset"], name), try number(row["width"], name), try number(row["threshold"], name))
            XCTAssertEqual(JsonUISwipeDeck.progress(offset: o, width: w, threshold: t), try number(row["progress"], name), accuracy: 1e-9, name)
            XCTAssertEqual(JsonUISwipeDeck.rotation(offset: o, width: w), try number(row["rotation"], name), accuracy: 1e-9, name)
            XCTAssertEqual(
                JsonUISwipeDeck.overlayOpacity(.left, offset: o, width: w, threshold: t), try number(row["leftOpacity"], name),
                accuracy: 1e-9, name
            )
            XCTAssertEqual(
                JsonUISwipeDeck.overlayOpacity(.right, offset: o, width: w, threshold: t), try number(row["rightOpacity"], name),
                accuracy: 1e-9, name
            )
        }
    }

    func testStackAndExit() throws {
        let stack = try XCTUnwrap(try table()["stack"]?.arrayValue)
        XCTAssertGreaterThan(stack.count, 5)
        for row in stack {
            let name = row["name"]?.stringValue ?? "?"
            let depth = Int(try number(row["depth"], name))
            let progress = try number(row["progress"], name)
            XCTAssertEqual(JsonUISwipeDeck.stackScale(depth: depth, progress: progress), try number(row["scale"], name), accuracy: 1e-9, name)
            XCTAssertEqual(JsonUISwipeDeck.stackOffset(depth: depth, progress: progress), try number(row["offset"], name), accuracy: 1e-9, name)
        }
        let exits = try XCTUnwrap(try table()["exit"]?.arrayValue)
        XCTAssertFalse(exits.isEmpty)
        for row in exits {
            let name = row["name"]?.stringValue ?? "?"
            let direction = try XCTUnwrap(row["direction"]?.stringValue.flatMap(JsonUISwipeDirection.init(rawValue:)), name)
            XCTAssertEqual(JsonUISwipeDeck.exitOffset(direction, width: try number(row["width"], name)), try number(row["expect"], name), accuracy: 1e-9, name)
        }
    }
}
