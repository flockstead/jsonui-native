import XCTest
@testable import SduiNativeCore

/// `schema/samples/screen/now.json`。Kotlin 側（`NowClockTest`）と同じ表・同じ判定。
final class NowClockTests: XCTestCase {
    private func table() throws -> JsonValue {
        let file = try XCTUnwrap(Samples.files("screen").first { $0.lastPathComponent == "now.json" }, "now.json is missing")
        return try Samples.load(file)
    }

    func testReads() throws {
        let cases = try XCTUnwrap(table()["reads"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 15)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let document = c["document"] ?? .null
            let expect = c["expect"] == .bool(true)
            XCTAssertEqual(SduiNowClock.reads(document), expect, name)
            XCTAssertEqual(try SduiDocument.parse(document).readsNow, expect, "\(name): document")
        }
    }

    func testNodes() throws {
        let cases = try XCTUnwrap(table()["nodes"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 10)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let body = try SduiDocument.parse(c["document"] ?? .null).body
            var found: [String] = []
            func walk(_ node: SduiNode, _ location: String) {
                if node.readsNow { found.append(location) }
                for (i, child) in node.children.enumerated() { walk(child, "\(location).children.\(i)") }
                for key in node.slots.keys.sorted() { if let slot = node.slots[key] { walk(slot, "\(location).\(key)") } }
            }
            walk(body, "body")
            let expect = try XCTUnwrap(c["expect"]?.arrayValue).map { try XCTUnwrap($0.stringValue, "\(name): expect must be strings") }
            XCTAssertEqual(found, expect, name)
        }
    }

    func testChanges() throws {
        let cases = try XCTUnwrap(table()["changes"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 8)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let expect = c["expect"] == .bool(true)
            XCTAssertEqual(SduiNowClock.onlyNowChanged(from: c["old"] ?? .null, to: c["new"] ?? .null), expect, name)
        }
    }

    func testEnv() throws {
        let cases = try XCTUnwrap(table()["env"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 5)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let readsNow = c["readsNow"] == .bool(true)
            let env = c["env"] ?? .null
            let now = try XCTUnwrap(c["now"]?.numberValue, name)
            XCTAssertTrue(SduiNowClock.env(env, readsNow: readsNow, now: now).strictlyEquals(c["expect"] ?? .null), name)
            XCTAssertEqual(SduiNowClock.ticks(readsNow: readsNow, appEnv: env), c["ticks"] == .bool(true), "\(name): ticks")
        }
    }

    func testDelay() throws {
        let cases = try XCTUnwrap(table()["delay"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 5)
        for c in cases {
            let now = try XCTUnwrap(c["now"]?.numberValue)
            XCTAssertEqual(SduiNowClock.delay(after: now), c["expect"]?.numberValue, "now \(now)")
        }
        XCTAssertEqual(SduiNowClock.delay(after: .nan), 1000)
    }

    func testTick() throws {
        let cases = try XCTUnwrap(table()["tick"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 5)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let now = try XCTUnwrap(c["now"]?.numberValue, name)
            XCTAssertEqual(SduiNowClock.tick(previous: c["previous"] ?? .null, now: now), c["expect"]?.numberValue, name)
        }
        XCTAssertEqual(SduiNowClock.tick(previous: .number(42), now: .nan), 42)
        XCTAssertEqual(SduiNowClock.tick(previous: .number(.infinity), now: 2500), 2000)
        XCTAssertTrue(SduiNowClock.tick(previous: .null, now: .nan).isNaN)
    }

    /// 押したときの `env.now` に 10 秒足した締め切りまでの残り秒（切り捨て）が、起きる遅れがばらついても 1 秒ずつ減る（10 → 08 と飛ばない）。
    func testCountdownDoesNotSkipWithJitter() throws {
        let jitters: [Double] = [3, 41, 7, 95, 12, 0, 60, 1, 88, 30, 5]
        let start = 1_700_000_000_000.0
        for pressedAt in [start + 2, start + 520, start + 999] {
            var envNow = try XCTUnwrap(SduiNowClock.env(.object([:]), readsNow: true, now: pressedAt)["now"]?.numberValue)
            let deadline = envNow + 10_000
            var shown = ((deadline - envNow) / 1000).rounded(.down)
            XCTAssertEqual(shown, 10)
            for (k, jitter) in jitters.enumerated() {
                let wake = start + Double(k + 1) * 1000 + jitter
                envNow = SduiNowClock.tick(previous: .number(envNow), now: wake)
                let next = max(0, ((deadline - envNow) / 1000).rounded(.down))
                XCTAssertEqual(next, max(0, shown - 1), "pressed at +\(pressedAt - start), tick \(k)")
                shown = next
            }
        }
    }

    func testWatched() throws {
        let cases = try XCTUnwrap(table()["watched"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 4)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let path = try XCTUnwrap(c["path"]?.stringValue.flatMap(JsonPath.init(parsing:)), name)
            XCTAssertTrue(SduiNowClock.watched(c["value"] ?? .null, at: path).strictlyEquals(c["expect"] ?? .null), name)
        }
    }
}
