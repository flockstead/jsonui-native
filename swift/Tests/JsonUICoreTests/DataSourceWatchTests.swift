import Foundation
import XCTest
@testable import JsonUICore

/// 値の列を返す Fetcher（購読型の取得。設計書 7.6 節）。アプリのキャッシュの代わりに、今の値と購読している列を持つ。
final class CacheFetcher: JsonUIDataFetcher, @unchecked Sendable {
    private let lock = NSLock()
    private var current: JsonValue
    private var subscribers: [Int: AsyncThrowingStream<JsonValue, any Error>.Continuation] = [:]
    private var lastID = 0

    init(_ value: JsonValue) {
        current = value
    }

    /// 購読している列の数。
    var subscriberCount: Int { lock.withLock { subscribers.count } }

    /// キャッシュを更新し、購読している列に流す。
    func send(_ value: JsonValue) {
        let targets = lock.withLock {
            current = value
            return Array(subscribers.values)
        }
        for continuation in targets { continuation.yield(value) }
    }

    /// データソースが values を通っていることを確かめるため、fetch は使われたら失敗する。
    func fetch(_ request: JsonValue) async throws -> JsonValue {
        XCTFail("fetch must not be called")
        return .null
    }

    func values(_ request: JsonValue) -> AsyncThrowingStream<JsonValue, any Error>? {
        AsyncThrowingStream { continuation in
            let id = lock.withLock {
                lastID += 1
                subscribers[lastID] = continuation
                return lastID
            }
            continuation.onTermination = { [weak self] _ in
                guard let self else { return }
                _ = self.lock.withLock { self.subscribers.removeValue(forKey: id) }
            }
            continuation.yield(lock.withLock { current })
        }
    }
}

/// 決まった列を流す Fetcher。
struct StreamFetcher: JsonUIDataFetcher {
    let values: [JsonValue]
    let error: JsonUIError?

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        XCTFail("fetch must not be called")
        return .null
    }

    func values(_ request: JsonValue) -> AsyncThrowingStream<JsonValue, any Error>? {
        AsyncThrowingStream { continuation in
            for value in values { continuation.yield(value) }
            continuation.finish(throwing: error)
        }
    }
}

final class DataSourceWatchTests: XCTestCase {
    @MainActor
    private func sources(_ json: JsonValue, store: JsonUIStore, fetcher: any JsonUIDataFetcher, report: JsonUIIssueReporter? = nil) -> JsonUIDataSources {
        var issues: [JsonUIIssue] = []
        let table = JsonUIDataSource.parseTable(json, location: "data", issues: &issues)
        XCTAssertEqual(issues, [])
        return JsonUIDataSources(store: store, sources: table, fetcher: fetcher, report: report)
    }

    @MainActor
    private func waitFor(_ store: JsonUIStore, _ segments: [String], _ expected: JsonValue) async {
        let probe = StreamProbe(store.values(at: JsonPath(segments)))
        while true {
            guard let value = await probe.next() else {
                XCTFail("timed out waiting for \(segments) to be \(expected)")
                return
            }
            if value.strictlyEquals(expected) { return }
        }
    }

    @MainActor
    private func waitUntil(_ label: String, _ condition: () -> Bool) async {
        let deadline = Date().addingTimeInterval(5)
        while !condition() {
            if Date() > deadline {
                XCTFail("timed out waiting for \(label)")
                return
            }
            try? await Task.sleep(nanoseconds: 1_000_000)
        }
    }

    /// `reload` アクションを時間切れ付きで待つ（時間切れなら `nil`）。
    @MainActor
    private func reload(_ data: JsonUIDataSources, _ name: String) async -> JsonUIActionResult? {
        await withTaskGroup(of: JsonUIActionResult?.self) { group in
            group.addTask { await data.reload(name) }
            group.addTask {
                try? await Task.sleep(nanoseconds: 5_000_000_000)
                return nil
            }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
    }

    /// キャッシュが変わるたびに value が変わり、消えたら購読を外し、もう一度表示されたら購読し直す。
    @MainActor
    func testWatchFollowsTheCacheAndResubscribes() async {
        let cache = CacheFetcher("カート🛒 1")
        let store = JsonUIStore()
        let data = sources(["s": ["request": "cart"]], store: store, fetcher: cache)
        data.start()
        await waitFor(store, ["data", "s", "value"], "カート🛒 1")
        XCTAssertEqual(cache.subscriberCount, 1)
        cache.send("カート🛒 2")
        await waitFor(store, ["data", "s", "value"], "カート🛒 2")
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "status"])), "success")
        data.stop()
        await waitUntil("unsubscribed") { cache.subscriberCount == 0 }
        cache.send("カート🛒 3")
        try? await Task.sleep(nanoseconds: 20_000_000)
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "value"])), "カート🛒 2")
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "status"])), "success")
        data.start()
        await waitFor(store, ["data", "s", "value"], "カート🛒 3")
        XCTAssertEqual(cache.subscriberCount, 1)
        data.stop()
        await waitUntil("unsubscribed again") { cache.subscriberCount == 0 }
    }

    /// reload アクションは最初の値で返り、購読はそのまま続く。
    @MainActor
    func testReloadReturnsOnTheFirstValue() async {
        let cache = CacheFetcher(1)
        let store = JsonUIStore()
        let data = sources(["s": ["request": "r", "load": "manual"]], store: store, fetcher: cache)
        data.start()
        let result = await reload(data, "s")
        XCTAssertEqual(result, .handled(1))
        cache.send(2)
        await waitFor(store, ["data", "s", "value"], 2)
        XCTAssertEqual(data.waitingCount, 0)
        data.stop()
    }

    /// 値を 1 つも流さずに終えたら no value の失敗にして報告する。
    @MainActor
    func testEmptyStreamIsNoValue() async {
        let store = JsonUIStore()
        let collector = IssueCollector()
        let data = sources(["s": ["request": "r", "initial": "前"]], store: store, fetcher: StreamFetcher(values: [], error: nil), report: collector.report)
        data.start()
        await waitFor(store, ["data", "s", "status"], "error")
        XCTAssertEqual(store.value(at: JsonPath(["data", "s"])), ["status": "error", "value": "前", "error": ["message": "no value", "data": .null]])
        XCTAssertEqual(collector.issues.map(\.key), ["dataSourceFailed@data.s"])
        data.stop()
    }

    /// 値を流したあとの失敗は error にし、最後の値を残す。
    @MainActor
    func testFailureAfterValuesKeepsTheLastValue() async {
        let store = JsonUIStore()
        let fetcher = StreamFetcher(values: [1], error: JsonUIError("切断", data: 503))
        let data = sources(["s": ["request": "r"]], store: store, fetcher: fetcher)
        data.start()
        await waitFor(store, ["data", "s", "status"], "error")
        XCTAssertEqual(store.value(at: JsonPath(["data", "s"])), ["status": "error", "value": 1, "error": ["message": "切断", "data": 503]])
        data.stop()
    }

    /// reload・reloadOn の変化で購読を置き換えると、古い購読は外れて 1 つだけ残る。
    @MainActor
    func testRefetchReplacesTheSubscription() async throws {
        let cache = CacheFetcher(0)
        let store = JsonUIStore(state: ["q": "あ"])
        let data = sources(["s": ["request": "${state.q}", "reloadOn": ["state.q"]]], store: store, fetcher: cache)
        data.start()
        await waitFor(store, ["data", "s", "value"], 0)
        try store.set("か\u{3099}", at: JsonPath(["state", "q"]))
        await waitUntil("resubscribed") { cache.subscriberCount == 1 }
        cache.send(1)
        await waitFor(store, ["data", "s", "value"], 1)
        let reloaded = await reload(data, "s")
        XCTAssertEqual(reloaded, .handled(1))
        await waitUntil("one subscription") { cache.subscriberCount == 1 }
        try? await Task.sleep(nanoseconds: 20_000_000)
        XCTAssertEqual(cache.subscriberCount, 1)
        data.stop()
        await waitUntil("unsubscribed") { cache.subscriberCount == 0 }
    }

    /// 画面に出ていない間の reload は、最初の値を受け取ったら購読を外し、表示されたら購読し直す。
    @MainActor
    func testReloadWhileStoppedDoesNotStaySubscribed() async {
        let cache = CacheFetcher(1)
        let store = JsonUIStore()
        let data = sources(["s": ["request": "r"]], store: store, fetcher: cache)
        data.start()
        await waitFor(store, ["data", "s", "value"], 1)
        data.stop()
        await waitUntil("unsubscribed") { cache.subscriberCount == 0 }
        cache.send(2)
        let result = await reload(data, "s")
        XCTAssertEqual(result, .handled(2))
        await waitUntil("unsubscribed after reload") { cache.subscriberCount == 0 }
        data.start()
        await waitUntil("subscribed again") { cache.subscriberCount == 1 }
        data.stop()
    }

    /// stop() を呼ばずに捨てても、次の値で購読から抜ける。
    @MainActor
    func testDroppedSourcesUnsubscribe() async {
        let cache = CacheFetcher(1)
        let store = JsonUIStore()
        var data: JsonUIDataSources? = sources(["s": ["request": "r"]], store: store, fetcher: cache)
        data?.start()
        await waitFor(store, ["data", "s", "value"], 1)
        data = nil
        cache.send(2)
        await waitUntil("unsubscribed") { cache.subscriberCount == 0 }
    }
}
