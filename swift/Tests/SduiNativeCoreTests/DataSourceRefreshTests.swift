import Foundation
import XCTest
@testable import SduiNativeCore

/// 手で進める時計。`sleep` は待つ秒数を覚えて、`fire()` されるまで止まる。取り消しを見ない
/// （取り消した待ちを `fireAll()` で終わらせて、`SduiDataSources` が自分で取り消しを確かめるかを見るため）。
@MainActor
final class ManualRefreshClock: SduiRefreshClock {
    var time: Double = 0
    private(set) var sleeps: [Double] = []
    private var pending: [Int: CheckedContinuation<Void, any Error>] = [:]
    private var lastID = 0

    func now() -> Double { time }

    func sleep(_ seconds: Double) async throws {
        sleeps.append(seconds)
        lastID += 1
        let id = lastID
        try await withCheckedThrowingContinuation { continuation in
            pending[id] = continuation
        }
    }

    /// 最後に始めた待ちを終わらせる。
    func fire() {
        guard let id = pending.keys.max() else { return }
        pending.removeValue(forKey: id)?.resume()
    }

    /// 取り消された待ちも含めて、すべての待ちを終わらせる。
    func fireAll() {
        let all = pending
        pending.removeAll()
        for (_, continuation) in all.sorted(by: { $0.key < $1.key }) { continuation.resume() }
    }
}

/// 決めた順に成功・失敗する Fetcher（何番目の取得かを値にする）。
final class RefreshFetcher: SduiDataFetcher, @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0
    private let failAt: Set<Int>
    var requests: Int { lock.withLock { count } }

    init(failAt: Set<Int>) {
        self.failAt = failAt
    }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        let n = lock.withLock { () -> Int in
            count += 1
            return count
        }
        if failAt.contains(n) { throw SduiError("offline") }
        return .number(Double(n))
    }
}

/// `SduiDataSources` の `refreshInterval`（仕様 11.3 節）の配管。待つ秒数そのものは `schema/samples/data/refresh.json`。
/// Kotlin 側（`DataSourceRefreshTest`）と同じ流れを確かめる。
final class DataSourceRefreshTests: XCTestCase {
    @MainActor
    private func sources(_ fetcher: RefreshFetcher, store: SduiStore, clock: ManualRefreshClock) -> SduiDataSources {
        var issues: [SduiIssue] = []
        let table = SduiDataSource.parseTable(["s": ["request": "r", "refreshInterval": 30]], location: "data", issues: &issues)
        XCTAssertEqual(issues, [])
        let data = SduiDataSources(store: store, sources: table, fetcher: fetcher)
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

    @MainActor
    private func status(_ store: SduiStore) -> JsonValue? {
        store.value(at: JsonPath(["data", "s", "status"]))
    }

    /// 終わってから 30 秒待って読み直す。続けて失敗したら 60 秒、成功したら 30 秒に戻る。
    @MainActor
    func testRefreshesAfterTheIntervalAndBacksOffOnFailure() async {
        let store = SduiStore()
        let clock = ManualRefreshClock()
        let fetcher = RefreshFetcher(failAt: [2])
        let data = sources(fetcher, store: store, clock: clock)
        data.start()
        await waitUntil("the first wait") { clock.sleeps.count == 1 }
        XCTAssertEqual(status(store), "success")
        XCTAssertEqual(clock.sleeps, [30])
        XCTAssertEqual(data.refreshWaitingCount, 1)
        clock.fire()
        await waitUntil("the second wait") { clock.sleeps.count == 2 }
        XCTAssertEqual(status(store), "error")
        XCTAssertEqual(clock.sleeps, [30, 60])
        clock.fire()
        await waitUntil("the third wait") { clock.sleeps.count == 3 }
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "value"])), 3)
        XCTAssertEqual(clock.sleeps, [30, 60, 30])
        XCTAssertEqual(fetcher.requests, 3)
        data.stop()
        XCTAssertEqual(data.refreshWaitingCount, 0)
        clock.fireAll()
    }

    /// 隠れている間は待たない。表示し直したら、前の取得が終わった時から測った残りを待つ（もう時が来ていればすぐ読む）。
    @MainActor
    func testHiddenSourcesWaitOnlyForTheRestOfTheInterval() async {
        let store = SduiStore()
        let clock = ManualRefreshClock()
        let fetcher = RefreshFetcher(failAt: [])
        let data = sources(fetcher, store: store, clock: clock)
        data.start()
        await waitUntil("the first wait") { clock.sleeps.count == 1 }
        clock.time = 10
        data.stop()
        XCTAssertEqual(data.refreshWaitingCount, 0)
        data.start()
        await waitUntil("the rest of the interval") { clock.sleeps.count == 2 }
        XCTAssertEqual(clock.sleeps.last, 20)
        data.stop()
        clock.time = 100
        data.start()
        await waitUntil("a due refresh") { clock.sleeps.count == 3 }
        XCTAssertEqual(clock.sleeps.last, 0)
        clock.fire()
        // 読み直しが終わった時（100 秒）から測り直す。
        await waitUntil("the wait after the refresh") { clock.sleeps.count == 4 }
        XCTAssertEqual(fetcher.requests, 2)
        XCTAssertEqual(clock.sleeps.last, 30)
        data.stop()
        clock.fireAll()
    }

    /// 前面にいない間は取得し直さない。戻ったら、前の取得が終わった時から測った残りを待つ。`reload` は止めず、その終わりから測る。
    @MainActor
    func testPausedSourcesDoNotRefreshUntilResumed() async {
        let store = SduiStore()
        let clock = ManualRefreshClock()
        let fetcher = RefreshFetcher(failAt: [])
        let data = sources(fetcher, store: store, clock: clock)
        data.start()
        await waitUntil("the first wait") { clock.sleeps.count == 1 }
        clock.time = 10
        data.refreshPaused = true
        XCTAssertEqual(data.refreshWaitingCount, 0)
        data.refreshPaused = false
        await waitUntil("the rest of the wait") { clock.sleeps.count == 2 }
        XCTAssertEqual(clock.sleeps.last, 20)
        data.refreshPaused = true
        clock.time = 40
        _ = await data.reload("s")
        XCTAssertEqual(fetcher.requests, 2)
        XCTAssertEqual(data.refreshWaitingCount, 0)
        clock.time = 100
        data.refreshPaused = false
        await waitUntil("the overdue wait") { clock.sleeps.count == 3 }
        XCTAssertEqual(clock.sleeps.last, 0)
        clock.fire()
        await waitUntil("the refresh") { fetcher.requests == 3 }
        data.stop()
        // 消えている間に前面に戻っても待たない。
        data.refreshPaused = true
        data.refreshPaused = false
        XCTAssertEqual(data.refreshWaitingCount, 0)
        clock.fireAll()
    }

    /// `reload` で読み直したら、その終わりから測り直す（前の待ちは捨てる）。
    @MainActor
    func testReloadRestartsTheWait() async {
        let store = SduiStore()
        let clock = ManualRefreshClock()
        let fetcher = RefreshFetcher(failAt: [])
        let data = sources(fetcher, store: store, clock: clock)
        data.start()
        await waitUntil("the first wait") { clock.sleeps.count == 1 }
        clock.time = 20
        _ = await withTimeout { await data.reload("s") }
        await waitUntil("the wait after reload") { clock.sleeps.count == 2 }
        XCTAssertEqual(clock.sleeps, [30, 30])
        XCTAssertEqual(data.refreshWaitingCount, 1)
        data.stop()
        clock.fireAll()
    }

    /// 取り消した待ちが（取り消しを見ない時計で）目を覚ましても、読み直さない。
    @MainActor
    func testCancelledWaitDoesNotRefresh() async {
        let store = SduiStore()
        let clock = ManualRefreshClock()
        let fetcher = RefreshFetcher(failAt: [])
        let data = sources(fetcher, store: store, clock: clock)
        data.start()
        await waitUntil("the first wait") { clock.sleeps.count == 1 }
        data.stop()
        clock.fireAll()
        try? await Task.sleep(nanoseconds: 50_000_000)
        XCTAssertEqual(fetcher.requests, 1)
        XCTAssertEqual(data.refreshWaitingCount, 0)
    }
}
