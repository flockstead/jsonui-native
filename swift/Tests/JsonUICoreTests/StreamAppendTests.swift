import XCTest
@testable import JsonUICore

/// 共有の表 `schema/samples/stream/append.json`（mode が append のときの足し方）と、Lean の模型が決めた
/// `append-model-random.json`。Kotlin の `StreamAppendTest` と同じ。
final class StreamAppendTests: XCTestCase {
    func testAppendTable() throws {
        let files = try Samples.files("stream").filter { ["append.json", "append-model-random.json"].contains($0.lastPathComponent) }
        XCTAssertEqual(files.count, 2)
        for file in files {
            let cases = try XCTUnwrap(try Samples.load(file)["cases"]?.arrayValue)
            XCTAssertFalse(cases.isEmpty)
            for c in cases {
                let name = c["name"]?.stringValue ?? "?"
                let limit = try XCTUnwrap(c["limit"]?.numberValue, name)
                let result = JsonUIStreamAppend.append(c["current"] ?? .null, c["incoming"] ?? .null, limit: Int(limit))
                XCTAssertEqual(result.value, c["expected"] ?? .null, name)
                XCTAssertEqual(c["problem"]?.boolValue, result.problem != nil, "\(name): problem \(String(describing: result.problem))")
            }
        }
    }

    /// `mode`・`limit` の読み方。cap-1・cap・cap+1 と、範囲の外・整数でない値・paging との組み合わせ。
    func testParsesModeAndLimit() {
        func parse(_ extra: [String: JsonValue]) -> (JsonUIDataSource?, [String]) {
            var issues: [JsonUIIssue] = []
            let source = JsonUIDataSource.parse(.object(["request": "r"].merging(extra) { $1 }), location: "data.s", issues: &issues)
            return (source, issues.map(\.location))
        }
        XCTAssertEqual(parse([:]).0?.mode, .replace)
        XCTAssertEqual(parse([:]).0?.limit, JsonUIDataSource.defaultAppendLimit)
        XCTAssertEqual(parse(["mode": "append"]).0?.mode, .append)
        for (raw, want, reported) in [(1.0, 1, false), (9999, 9999, false), (10000, 10000, false), (10001, 10000, true), (0, 1, true)] {
            let (source, issues) = parse(["mode": "append", "limit": .number(raw)])
            XCTAssertEqual(source?.limit, want, "limit \(raw)")
            XCTAssertEqual(issues, reported ? ["data.s.limit"] : [], "limit \(raw)")
        }
        let (fractional, fractionalIssues) = parse(["mode": "append", "limit": .number(1.5)])
        XCTAssertEqual(fractional?.limit, JsonUIDataSource.defaultAppendLimit)
        XCTAssertEqual(fractionalIssues, ["data.s.limit"])
        let (unknown, unknownIssues) = parse(["mode": "prepend"])
        XCTAssertEqual(unknown?.mode, .replace)
        XCTAssertEqual(unknownIssues, ["data.s.mode"])
        let (paged, pagedIssues) = parse(["mode": "append", "paging": .object(["items": "items"])])
        XCTAssertEqual(paged?.mode, .replace)
        XCTAssertEqual(pagedIssues, ["data.s.mode"])
    }
}
