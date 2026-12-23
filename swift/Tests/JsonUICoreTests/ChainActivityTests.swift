import XCTest
@testable import JsonUICore

/// `schema/samples/events/activity.json`。Kotlin 側（`ChainActivityTest`）と同じ表・同じ判定。
final class ChainActivityTests: XCTestCase {
    /// 表のパスは `.` で区切る（表の中のパスに `.` を含む名前は無い）。
    private static func path(_ step: JsonValue, _ name: String) throws -> JsonPath {
        JsonPath(try XCTUnwrap(step["path"]?.stringValue, name).split(separator: ".", omittingEmptySubsequences: false).map(String.init))
    }

    @MainActor
    func testChainActivityTable() async throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("events/activity.json"))
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let activity = JsonUIChainActivity()
            var mark = activity.mark
            for (i, step) in (c["steps"]?.arrayValue ?? []).enumerated() {
                if let key = step["record"]?.stringValue {
                    let path = try Self.path(step, name)
                    for _ in 0..<Int(step["repeat"]?.numberValue ?? 1) { activity.record(key, path: path) }
                } else if step["mark"] != nil {
                    mark = activity.mark
                } else if let own = step["outside"]?.stringValue {
                    let outside = activity.outside(since: mark, own: own, path: try Self.path(step, name))
                    XCTAssertEqual(outside, step["expected"]?.boolValue, "\(name) step \(i)")
                } else {
                    XCTFail("\(name): unknown step \(step)")
                }
            }
        }
    }

    /// ランナーの setState が、付けた書き手のキーと書いたパスで残る。書き手を付けない実行・失敗した書き込みは残らない。
    @MainActor
    func testRunnerRecordsStateWritesWithTheWriter() async throws {
        var issues: [JsonUIIssue] = []
        let list = JsonUIActionList.parse(
            [["type": "setState", "path": "draft", "value": ""], ["type": "setState", "path": "draft.x.y", "value": 1]],
            location: "run", issues: &issues
        )
        let store = JsonUIStore(state: ["draft": "あ"])
        let runner = JsonUIActionRunner(store: store)
        let activity = JsonUIChainActivity()
        _ = await runner.run(list, at: "run")
        XCTAssertEqual(activity.mark, 0)
        let mark = activity.mark
        _ = await withTimeout {
            await JsonUIChainActivity.$writer.withValue(.init(activity: activity, chain: "body#onTap")) {
                await runner.run(list, at: "run")
            }
        }
        // 2 つ目は文字列の下に書けないので失敗し、残らない。
        XCTAssertEqual(activity.mark, mark + 1)
        XCTAssertTrue(activity.outside(since: mark, own: "field#onChange", path: JsonPath(["state", "draft"])))
        XCTAssertFalse(activity.outside(since: mark, own: "body#onTap", path: JsonPath(["state", "draft"])))
    }
}
