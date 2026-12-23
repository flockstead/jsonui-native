import Foundation
import XCTest
@testable import JsonUICore

/// 画面の状態をたどる検査（`JsonUIScreenExplorer`、#1085）を、共有の表 `schema/samples/screen-explore/` で確かめる。
/// 見つけたものは種類・コード・場所・手順・テストで比べる（文言は比べない）。Kotlin 側（`ScreenExploreTableTest`）と同じ表・同じ判定。
final class ScreenExploreTableTests: XCTestCase {
    @MainActor
    func testScreenExploreTables() async throws {
        let files = try Samples.files("screen-explore")
        XCTAssertFalse(files.isEmpty, "screen-explore tables are missing")
        var total = 0
        var failures: [String] = []
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, "\(file.lastPathComponent): no cases")
            for c in cases {
                total += 1
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "")"
                let document = try JsonUIDocument.parse(XCTUnwrap(c["screen"], "\(name): screen"))
                let l = c["limits"]?.objectValue ?? [:]
                let d = JsonUIScreenExploreLimits()
                let limits = JsonUIScreenExploreLimits(
                    maxDepth: l["maxDepth"]?.numberValue.map { Int($0) } ?? d.maxDepth,
                    maxStates: l["maxStates"]?.numberValue.map { Int($0) } ?? d.maxStates,
                    maxRuns: l["maxRuns"]?.numberValue.map { Int($0) } ?? d.maxRuns
                )
                let responses = (c["responses"]?.objectValue ?? [:]).mapValues { $0.arrayValue ?? [] }
                let requests = c["requests"]?.arrayValue ?? []
                let results = (c["results"]?.objectValue ?? [:]).mapValues { $0.arrayValue ?? [] }
                let given = c["given"]
                guard let result = await withTimeout(10, {
                    await JsonUIScreenExplorer.explore(document, given: given, limits: limits, responses: responses, requests: requests, results: results)
                }) else {
                    failures.append("\(name): timed out")
                    continue
                }
                let actual = JsonValue.array(result.findings.map { f in
                    .object([
                        "kind": .string(f.kind.rawValue),
                        "code": .string(f.code),
                        "location": .string(f.location),
                        "steps": .array(f.steps.map { s in
                            .object([
                                "node": s.node.map { .string($0) } ?? .null,
                                "location": .string(s.location),
                                "event": .string(s.event),
                                "outcomes": .array(s.outcomes.map { .string($0) }),
                                "value": s.value ?? .null,
                            ])
                        }),
                        "test": f.test ?? .null,
                    ])
                })
                let expect = try XCTUnwrap(c["expect"], "\(name): expect")
                let want = try XCTUnwrap(expect["findings"], "\(name): findings")
                if !actual.strictlyEquals(want) {
                    failures.append("\(name): findings \(actual.canonicalJSON) (\(result.findings.map(\.message))), expected \(want.canonicalJSON)")
                }
                // 出したテストは、画面のユニットテストの実行器でそのまま手順を走らせられる（手順の失敗が無い）。報告を確かめるテスト
                // （expect.issues）は、直す前のこの画面では報告の確かめだけで落ちる（#1484）。Kotlin と同じ。
                for f in result.findings {
                    guard let test = f.test else { continue }
                    guard let replay = await withTimeout(10, { await JsonUIScreenTest.run(document, test: test) }) else {
                        failures.append("\(name): the test for \(f.code) timed out")
                        continue
                    }
                    let checksIssues = test["steps"]?.arrayValue?.last?["expect"]?["issues"] != nil
                    let failed = replay.failures.map(\.check.rawValue)
                    if checksIssues, failed != ["issues"] {
                        failures.append("\(name): the test for \(f.code) should fail only on issues: \(replay.failures)")
                    }
                    if !checksIssues, !replay.passed { failures.append("\(name): the test for \(f.code) does not replay: \(replay.failures)") }
                }
                let states = expect["states"]?.numberValue.map { Int($0) }
                if states != result.states { failures.append("\(name): states \(result.states), expected \(String(describing: states))") }
                if expect["truncated"] != .bool(result.truncated) { failures.append("\(name): truncated \(result.truncated)") }
                let by = expect["truncatedBy"]?.arrayValue?.compactMap(\.stringValue)
                if by != result.truncatedBy.map(\.rawValue) { failures.append("\(name): truncatedBy \(result.truncatedBy), expected \(String(describing: by))") }
                let skipped = JsonValue.array(result.notExplored.map { s in
                    .object(["node": s.node.map { .string($0) } ?? .null, "location": .string(s.location), "reason": .string(s.reason.rawValue)])
                })
                if let want = expect["notExplored"], !skipped.strictlyEquals(want) {
                    failures.append("\(name): notExplored \(skipped.canonicalJSON), expected \(want.canonicalJSON)")
                } else if expect["notExplored"] == nil {
                    failures.append("\(name): notExplored")
                }
                let returns = JsonValue.array(result.returns)
                if let want = expect["returns"], !returns.strictlyEquals(want) {
                    failures.append("\(name): returns \(returns.canonicalJSON), expected \(want.canonicalJSON)")
                } else if expect["returns"] == nil {
                    failures.append("\(name): returns")
                }
            }
        }
        XCTAssertEqual(failures, [])
        XCTAssertGreaterThanOrEqual(total, 10)
    }

    /// `request` アクションの見本の当たり方（#1374）。表の行と同じ入力で、当たるものを書いた順・同じ値は 1 つで返す。
    func testRequestSamplesMatchInOrderWithoutDuplicates() throws {
        let requests = try JsonValue.parse("""
            [{"match":{"endpoint":"x.create"},"sample":{"receiptId":"RT-1"}},
             {"match":{"endpoint":"other"},"sample":{"receiptId":"no"}},
             {"match":{"endpoint":"x.create","body":{"a":2}},"sample":{"receiptId":"no"}},
             {"match":{"endpoint":"x.create"},"sample":{"receiptId":"RT-1"}},
             {"match":{"endpoint":"x.create","body":{"a":1}},"sample":{"receiptId":"RT-2"}}]
            """).arrayValue ?? []
        let request = try JsonValue.parse(#"{"endpoint":"x.create","body":{"a":1}}"#)
        let found = ExploreInputs.requestSamples(requests, request).map(\.canonicalJSON)
        XCTAssertEqual(found, [#"{"receiptId":"RT-1"}"#, #"{"receiptId":"RT-2"}"#])
    }
}
