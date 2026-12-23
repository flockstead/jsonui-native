import Foundation
import XCTest
@testable import JsonUICore

/// 報告を集める（報告のフックは Sendable なので、鍵で守る）。
private final class RefreshIssueBox: @unchecked Sendable {
    private let lock = NSLock()
    private var issues: [JsonUIIssue] = []
    var keys: [String] { lock.withLock { issues.map(\.key) } }

    func add(_ issue: JsonUIIssue) {
        lock.withLock { issues.append(issue) }
    }
}

/// 式で書いた `refreshInterval`（仕様 11.3 節）。評価した値から間隔を決めるのは `schema/samples/refresh/interval.json`、
/// いつ評価するか（取得が終わるたびと時が来たとき）はここ。Kotlin 側（`DataSourceRefreshExpressionTest`）と同じ流れ。
final class DataSourceRefreshExpressionTests: XCTestCase {
    func testIntervalTable() throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("refresh/interval.json"))
        let cases = table["cases"]?.arrayValue ?? []
        XCTAssertFalse(cases.isEmpty, "refresh/interval.json: no cases")
        for c in cases {
            guard let value = c["value"], let expected = c["interval"], c["issues"] != nil else {
                XCTFail("refresh/interval.json: value, interval and issues are required: \(c)")
                continue
            }
            var issues: [JsonUIIssue] = []
            let actual = JsonUIDataSource.resolveRefreshInterval(value, location: "data.a.refreshInterval", issues: &issues)
            let got: JsonValue = actual.map { .number($0) } ?? .null
            XCTAssertTrue(got.strictlyEquals(expected), "\(value): interval \(got), expected \(expected)")
            let expectedIssues = (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue)
            XCTAssertEqual(issues.map(\.key), expectedIssues, "\(value): issues")
        }
    }

    @MainActor
    private func sources(
        _ interval: String, store: JsonUIStore, fetcher: RefreshFetcher, clock: ManualRefreshClock, issues: RefreshIssueBox
    ) -> JsonUIDataSources {
        var parsed: [JsonUIIssue] = []
        let table = JsonUIDataSource.parseTable(
            ["s": ["request": "r", "refreshInterval": .string(interval)]], location: "data", issues: &parsed
        )
        XCTAssertEqual(parsed, [])
        let data = JsonUIDataSources(store: store, sources: table, fetcher: fetcher, report: { issues.add($0) })
        data.refreshClock = clock
        return data
    }

    /// 条件が成り立つまで待つ（時間切れなら失敗）。
    @MainActor
    private func waitUntil(_ label: String, _ condition: @MainActor () -> Bool) async {
        let deadline = Date().addingTimeInterval(5)
        while !condition() {
            if Date() > deadline {
                XCTFail("timed out waiting for \(label)")
                return
            }
            try? await Task.sleep(nanoseconds: 1_000_000)
        }
    }

    /// 待っている間に state が止める条件になったら、時が来ても読まずに待ちをやめる。
    @MainActor
    func testStopsWhenStateTurnsTheIntervalOff() async throws {
        let store = JsonUIStore(state: ["done": false])
        let clock = ManualRefreshClock()
        let fetcher = RefreshFetcher(failAt: [])
        let issues = RefreshIssueBox()
        let data = sources("${state.done ? null : 30}", store: store, fetcher: fetcher, clock: clock, issues: issues)
        data.start()
        await waitUntil("the first wait") { clock.sleeps.count == 1 }
        XCTAssertEqual(clock.sleeps, [30])
        try store.set(true, at: JsonPath(["state", "done"]))
        clock.fire()
        await waitUntil("the wait ends") { data.refreshWaitingCount == 0 }
        // 読み直していれば、時が来た所で loading になっている。
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "status"])), "success")
        XCTAssertEqual(fetcher.requests, 1)
        XCTAssertEqual(clock.sleeps, [30])
        XCTAssertEqual(issues.keys, [])
        data.stop()
        clock.fireAll()
    }

    /// 取得した値で間隔を決め直す（2 回目の値で止める）。
    @MainActor
    func testReevaluatesWithTheFetchedValue() async {
        let store = JsonUIStore()
        let clock = ManualRefreshClock()
        let fetcher = RefreshFetcher(failAt: [])
        let issues = RefreshIssueBox()
        let data = sources("${data.s.value >= 2 ? 0 : 30}", store: store, fetcher: fetcher, clock: clock, issues: issues)
        data.start()
        await waitUntil("the first wait") { clock.sleeps.count == 1 }
        clock.fire()
        await waitUntil("the second value") { store.value(at: JsonPath(["data", "s", "value"])) == 2 }
        await waitUntil("no more waits") { data.refreshWaitingCount == 0 }
        XCTAssertEqual(clock.sleeps, [30])
        XCTAssertEqual(issues.keys, [])
        data.stop()
        clock.fireAll()
    }

    /// 数でも null でもない値は報告して止め、範囲の外の数は収めて報告する。
    @MainActor
    func testReportsValuesThatAreNotSeconds() async {
        let clock = ManualRefreshClock()
        let issues = RefreshIssueBox()
        let data = sources(
            "${state.s}", store: JsonUIStore(state: ["s": "六十秒⏱️"]), fetcher: RefreshFetcher(failAt: []), clock: clock, issues: issues
        )
        data.start()
        await waitUntil("the report") { !issues.keys.isEmpty }
        XCTAssertEqual(issues.keys, ["invalidDataSource@data.s.refreshInterval"])
        XCTAssertEqual(data.refreshWaitingCount, 0)
        data.stop()

        let clock2 = ManualRefreshClock()
        let short = RefreshIssueBox()
        let data2 = sources("${1}", store: JsonUIStore(), fetcher: RefreshFetcher(failAt: []), clock: clock2, issues: short)
        data2.start()
        await waitUntil("the clamped wait") { clock2.sleeps.count == 1 }
        XCTAssertEqual(clock2.sleeps, [5])
        XCTAssertEqual(short.keys, ["invalidDataSource@data.s.refreshInterval"])
        data2.stop()
        clock2.fireAll()
    }
}
