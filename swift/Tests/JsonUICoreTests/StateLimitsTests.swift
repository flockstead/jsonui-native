import XCTest
@testable import JsonUICore

/// `setState` が書いた後の `state` の上限（仕様 9 節）。上限の境界は共有の表 `schema/samples/actions/run.json` にあり、
/// ここでは表に書けない「初めからすでに上限を超えた state」を確かめる（100 万字を超える文字列を表に置かないため）。
final class StateLimitsTests: XCTestCase {
    @MainActor
    private func run(_ steps: [JsonValue], on store: JsonUIStore) async -> (JsonUIRunOutcome?, [String]) {
        var parseIssues: [JsonUIIssue] = []
        let list = JsonUIActionList.parse(.array(steps), location: "run", issues: &parseIssues)
        XCTAssertEqual(parseIssues, [])
        let collector = IssueCollector()
        let runner = JsonUIActionRunner(store: store, report: collector.report)
        let outcome = await withTimeout { await runner.run(list, at: "run") }
        return (outcome, collector.issues.map(\.key))
    }

    /// すでに上限を超えた state では、大きくする書き込み（無かったキーに文字列を足すのも）は断り、大きくならない書き込みは通す（片付けられる）。
    @MainActor
    func testAStateAlreadyOverTheLimitCanOnlyShrink() async {
        // 文字列の合計が 1000001（UTF-16）。❤️ は 2、あ は 1。
        let long = "❤️" + String(repeating: "あ", count: 999_999)
        let store = JsonUIStore(state: ["s": .string(long), "n": 1])

        let added = await run([["type": "setState", "path": "ok", "value": "はい"]], on: store)
        XCTAssertEqual(added.0, .failed)
        XCTAssertEqual(added.1, ["actionFailed@run.0"])
        XCTAssertEqual(store.value(at: JsonPath(["state", "ok"])), .null)

        let grown = await run([["type": "setState", "path": "n", "value": ["${state.n}", "${state.n}"]]], on: store)
        XCTAssertEqual(grown.0, .failed)
        XCTAssertEqual(store.value(at: JsonPath(["state", "n"])), 1)

        // まだ無いパスへの書き込みは、途中のオブジェクトを作って値が増えるので通さない。
        let deepPath = (0..<200).map { "k\($0)" }.joined(separator: ".")
        let created = await run([["type": "setState", "path": .string("m." + deepPath), "value": 1]], on: store)
        XCTAssertEqual(created.0, .failed)
        XCTAssertEqual(store.value(at: JsonPath(["state", "m"])), .null)

        let same = await run([["type": "setState", "path": "n", "value": 2]], on: store)
        XCTAssertEqual(same.0, .completed)
        XCTAssertEqual(store.value(at: JsonPath(["state", "n"])), 2)

        let cleared = await run([["type": "setState", "path": "s", "value": "が"]], on: store)
        XCTAssertEqual(cleared.0, .completed)
        XCTAssertEqual(cleared.1, [])

        let afterwards = await run([["type": "setState", "path": "ok", "value": true]], on: store)
        XCTAssertEqual(afterwards.0, .completed)
        XCTAssertEqual(store.value(at: JsonPath(["state"])), ["s": "が", "n": 2, "ok": true])
    }

    /// 上限を超えた state でも、書く値そのものが上限を超えるなら通さない（積み上げは止まる）。
    func testShrinkingNeedsTheNewValueWithinTheLimit() {
        let over = JsonValue.string(String(repeating: "a", count: 1_000_001))
        XCTAssertFalse(JsonUIStateLimits.allowsShrinking(to: over, from: over))
        XCTAssertTrue(JsonUIStateLimits.allowsShrinking(to: "a", from: over))
        XCTAssertTrue(JsonUIStateLimits.allowsShrinking(to: [1], from: [2]))
        XCTAssertFalse(JsonUIStateLimits.allowsShrinking(to: 1, from: nil))
        XCTAssertFalse(JsonUIStateLimits.allowsShrinking(to: [[1]], from: [2, 3, 4]))
    }

    /// 前の値そのものが上限を超えていれば、書く値が上限に収まる限り、大きさを比べずに置き換える（formal/state の
    /// `over_limit_can_grow`）。値の数が 1 つの長い文字列を、値の数が 4 つの配列に置き換えられ、state 全体の値の数は増える。
    @MainActor
    func testAnOverLimitValueIsReplacedWithoutComparingSizes() async {
        let store = JsonUIStore(state: ["s": .string(String(repeating: "a", count: 1_000_001))])
        let replaced = await run([["type": "setState", "path": "s", "value": [1, 2, 3]]], on: store)
        XCTAssertEqual(replaced.0, .completed)
        XCTAssertEqual(replaced.1, [])
        XCTAssertEqual(store.value(at: JsonPath(["state", "s"])), [1, 2, 3])
        XCTAssertTrue(JsonUIStateLimits.allowsShrinking(to: [1, 2, 3], from: .string(String(repeating: "a", count: 1_000_001))))
    }
}
