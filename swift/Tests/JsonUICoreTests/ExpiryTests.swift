import Foundation
import XCTest
@testable import JsonUICore

/// `schema/samples/events/expire.json`（と模型の表 `expire-model-random.json`）。Kotlin 側（`ExpiryTest`）と同じ表・同じ判定。
final class ExpiryTests: XCTestCase {
    private func table() throws -> JsonValue {
        try Samples.load(Samples.root.appendingPathComponent("events/expire.json"))
    }

    func testDecide() throws {
        let cases = try XCTUnwrap(table()["decide"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 20)
        // expire-model-random.json は Lean の模型（formal/events の Expiry.lean）が期待値を決めた表（decide と同じ形）。
        let model = try XCTUnwrap(Samples.load(Samples.root.appendingPathComponent("events/expire-model-random.json"))["decide"]?.arrayValue)
        XCTAssertGreaterThan(model.count, 100)
        for c in cases + model {
            let name = c["name"]?.stringValue ?? "?"
            var mark: JsonUIExpiry.Mark?
            for (i, step) in try XCTUnwrap(c["steps"]?.arrayValue, name).enumerated() {
                let issues = ExpiryIssueBox()
                let decision = JsonUIExpiry.decide(
                    expiresAt: step["expiresAt"] ?? .null, now: step["now"] ?? .null, mark: mark,
                    location: "body.expiresAt", report: { issues.append($0) }
                )
                XCTAssertEqual(decision.fires, step["fires"] == .bool(true), "\(name) step \(i)")
                let reported = issues.all
                XCTAssertEqual(reported.count, Int(step["issues"]?.numberValue ?? 0), "\(name) step \(i): issues")
                for issue in reported {
                    XCTAssertEqual(issue.code, .invalidProp, "\(name) step \(i)")
                    XCTAssertEqual(issue.location, "body.expiresAt", "\(name) step \(i)")
                }
                XCTAssertEqual(decision.mark.fired, step["fired"]?.numberValue, "\(name) step \(i): fired")
                mark = decision.mark
            }
        }
    }

    func testWatches() throws {
        let cases = try XCTUnwrap(table()["watches"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 4)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let node = c["node"] ?? .null
            var document: [String: JsonValue] = ["version": .number(1), "body": node]
            if let components = c["components"] { document["components"] = components }
            let body = try JsonUIDocument.parse(.object(document)).body
            let expect = c["expect"] == .bool(true)
            XCTAssertEqual(JsonUIExpiry.watches(body), expect, name)
            guard case let .object(fields) = node else { return XCTFail("\(name): node must be an object") }
            XCTAssertEqual(JsonUIExpiry.watches(json: fields), expect, "\(name): json")
        }
    }

    /// 報告を渡さなくても落ちず、同じ判定になる。
    func testDecideWithoutReporter() {
        let decision = JsonUIExpiry.decide(expiresAt: .string("x"), now: .number(1), mark: nil, location: "body.expiresAt", report: nil)
        XCTAssertFalse(decision.fires)
        XCTAssertNil(decision.mark.fired)
    }
}

/// 報告を集める（`JsonUIIssueReporter` は `@Sendable`）。
private final class ExpiryIssueBox: @unchecked Sendable {
    private let lock = NSLock()
    private var issues: [JsonUIIssue] = []

    func append(_ issue: JsonUIIssue) {
        lock.lock()
        issues.append(issue)
        lock.unlock()
    }

    var all: [JsonUIIssue] {
        lock.lock()
        defer { lock.unlock() }
        return issues
    }
}
