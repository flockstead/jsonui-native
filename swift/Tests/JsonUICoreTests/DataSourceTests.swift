import Foundation
import XCTest
@testable import JsonUICore

final class DataSourceStateTests: XCTestCase {
    func testDataSourceTables() throws {
        let files = try Samples.files("data")
        XCTAssertFalse(files.isEmpty, "data tables are missing")
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent)
            XCTAssertFalse(cases.isEmpty, file.lastPathComponent)
            for c in cases {
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                var declaration = c["source"]?.objectValue ?? [:]
                declaration["request"] = "unused"
                var issues: [JsonUIIssue] = []
                let source = try XCTUnwrap(JsonUIDataSource.parse(.object(declaration), location: "data.s", issues: &issues), name)
                XCTAssertEqual(issues, [], name)
                var state = JsonUIDataSourceState(source)
                XCTAssertTrue(state.published.strictlyEquals(c["initial"] ?? .null), "\(name): initial \(state.published)")
                for (i, step) in (c["steps"]?.arrayValue ?? []).enumerated() {
                    let label = "\(name) step \(i)"
                    let event = step["event"] ?? .null
                    let effects: [JsonUIDataSourceState.Effect]
                    switch event.stringValue {
                    case "start": effects = state.start()
                    case "startChanged": effects = state.start(changedWhileStopped: true)
                    case "stop": effects = state.stop()
                    case "reload": effects = state.reload()
                    case "changed": effects = state.changed()
                    case "loadMore": effects = state.loadMore()
                    case "refresh": effects = state.refresh()
                    default:
                        if let id = event["succeeded"]?.numberValue {
                            effects = state.succeeded(id: Int(id), value: event["value"] ?? .null)
                        } else if let id = event["received"]?.numberValue {
                            effects = state.received(id: Int(id), value: event["value"] ?? .null)
                        } else if let id = event["finished"]?.numberValue {
                            effects = state.finished(id: Int(id))
                        } else if let id = event["failed"]?.numberValue {
                            let error = JsonUIError(event["message"]?.stringValue ?? "", data: event["data"] ?? .null)
                            effects = state.failed(id: Int(id), error: error)
                        } else {
                            XCTFail("\(label): unknown event \(event)")
                            continue
                        }
                    }
                    let expected = try (step["effects"]?.arrayValue ?? []).map { try XCTUnwrap($0.stringValue, label) }
                    XCTAssertEqual(effects.map(Self.describe), expected, label)
                    let published = step["published"] ?? .null
                    XCTAssertTrue(state.published.strictlyEquals(published), "\(label): \(state.published), expected \(published)")
                    // refreshDelay: 取得し直すまで待つ秒数（refresh.json）。
                    if let delay = step["refreshDelay"] {
                        let actual: JsonValue = state.refreshDelay.map { .number($0) } ?? .null
                        XCTAssertTrue(actual.strictlyEquals(delay), "\(label): refreshDelay \(actual), expected \(delay)")
                    }
                    // page: この段で始めた取得に渡す page（paging.json）。
                    if let page = step["page"] {
                        let fetched = effects.compactMap { if case let .fetch(id) = $0 { id } else { nil } }
                        let id = try XCTUnwrap(fetched.last, "\(label): page needs a fetch")
                        XCTAssertTrue(state.page(for: id).strictlyEquals(page), "\(label): page \(state.page(for: id)), expected \(page)")
                    }
                }
            }
        }
    }

    /// 足した項目が 10000 個（`list` の上限）に達したら続きを読まない。9999・10000・10001 の境界（表に置くと大きすぎるため、ここで見る）。
    func testPagingStopsAtTheItemLimit() throws {
        for (first, page, more) in [(9998, 1, true), (9999, 1, false), (9999, 2, false), (5000, 0, false)] {
            var issues: [JsonUIIssue] = []
            let source = try XCTUnwrap(JsonUIDataSource.parse(["request": "x", "paging": ["items": ""]], location: "data.s", issues: &issues))
            var state = JsonUIDataSourceState(source)
            _ = state.start()
            _ = state.succeeded(id: 1, value: .array(Array(repeating: 0, count: first)))
            XCTAssertTrue(state.hasMore)
            XCTAssertEqual(state.loadMore().count, 1)
            _ = state.succeeded(id: 2, value: .array(Array(repeating: 1, count: page)))
            XCTAssertEqual(state.hasMore, more, "\(first) + \(page)")
            XCTAssertEqual(state.loadMore().isEmpty, !more, "\(first) + \(page)")
        }
        var issues: [JsonUIIssue] = []
        let source = try XCTUnwrap(JsonUIDataSource.parse(["request": "x", "paging": ["items": ""]], location: "data.s", issues: &issues))
        var state = JsonUIDataSourceState(source)
        _ = state.start()
        _ = state.succeeded(id: 1, value: .array(Array(repeating: 0, count: 10000)))
        XCTAssertFalse(state.hasMore)
        XCTAssertEqual(state.loadMore(), [])
    }

    static func describe(_ effect: JsonUIDataSourceState.Effect) -> String {
        switch effect {
        case let .fetch(id): "fetch \(id)"
        case let .cancel(id): "cancel \(id)"
        }
    }
}

/// リクエストをそのまま `{"echo": request}` で返す Fetcher。
struct EchoFetcher: JsonUIDataFetcher {
    func fetch(_ request: JsonValue) async throws -> JsonValue {
        ["echo": request]
    }
}

/// 決まったエラーで失敗する Fetcher。
struct ThrowingFetcher: JsonUIDataFetcher {
    let error: any Error
    func fetch(_ request: JsonValue) async throws -> JsonValue {
        throw error
    }
}

/// 呼ばれた回数を数え、リクエストを `{"echo": request}` で返す Fetcher。
final class CountingFetcher: JsonUIDataFetcher, @unchecked Sendable {
    private let lock = NSLock()
    private var calls = 0
    var count: Int { lock.withLock { calls } }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        lock.withLock { calls += 1 }
        return ["echo": request]
    }
}

final class DataSourcesTests: XCTestCase {
    @MainActor
    private func sources(_ json: JsonValue, store: JsonUIStore, fetcher: (any JsonUIDataFetcher)?, report: JsonUIIssueReporter? = nil) -> JsonUIDataSources {
        var issues: [JsonUIIssue] = []
        let table = JsonUIDataSource.parseTable(json, location: "data", issues: &issues)
        XCTAssertEqual(issues, [])
        return JsonUIDataSources(store: store, sources: table, fetcher: fetcher, report: report)
    }

    /// パスの値が期待の値になるまで待つ（時間切れなら失敗）。購読は今の値から始まるので、先に変わっていても取りこぼさない。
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
    private func waitForStatus(_ store: JsonUIStore, _ name: String, _ status: String) async {
        await waitFor(store, ["data", name, "status"], .string(status))
    }

    @MainActor
    func testStartLoadsAndReloadOnFetchesAgain() async throws {
        let store = JsonUIStore(state: ["id": 1])
        let data = sources(
            ["item": ["request": ["id": "${state.id}"], "reloadOn": ["state.id"], "initial": "まだ"]],
            store: store, fetcher: EchoFetcher()
        )
        XCTAssertEqual(store.value(at: JsonPath(["data", "item"])), ["status": "idle", "value": "まだ", "error": .null])
        data.start()
        XCTAssertEqual(store.value(at: JsonPath(["data", "item", "status"])), "loading")
        await waitForStatus(store, "item", "success")
        XCTAssertEqual(store.value(at: JsonPath(["data", "item", "value"])), ["echo": ["id": 1]])

        try store.set(2, at: JsonPath(["state", "id"]))
        await waitFor(store, ["data", "item", "value"], ["echo": ["id": 2]])
        XCTAssertEqual(store.value(at: JsonPath(["data", "item", "status"])), "success")
        data.stop()
    }

    /// `request` の中の `t()` は、渡した文言の表で評価する（16 節）。
    @MainActor
    func testRequestSeesTheStrings() async throws {
        let store = JsonUIStore()
        var issues: [JsonUIIssue] = []
        let table = JsonUIDataSource.parseTable(
            ["item": ["request": ["q": "${t('search.default', 3)}"]]], location: "data", issues: &issues
        )
        let collector = IssueCollector()
        let data = JsonUIDataSources(
            store: store, sources: table, fetcher: EchoFetcher(), report: collector.report,
            strings: JsonUIStrings(["search.default": "おすすめ {0} 件"])
        )
        data.start()
        await waitForStatus(store, "item", "success")
        XCTAssertEqual(store.value(at: JsonPath(["data", "item", "value"])), ["echo": ["q": "おすすめ 3 件"]])
        XCTAssertEqual(issues, [])
        XCTAssertEqual(collector.issues, [])
        data.stop()
    }

    /// reload アクションは取得の完了を待つので、続くアクションが新しい値を読める。
    @MainActor
    func testReloadActionWaitsForTheResult() async throws {
        let store = JsonUIStore(state: ["q": "りんご"])
        let data = sources(["s": ["request": "${state.q}", "load": "manual"]], store: store, fetcher: EchoFetcher())
        data.start()
        var issues: [JsonUIIssue] = []
        let list = JsonUIActionList.parse(
            [["type": "reload", "source": "s"], ["type": "setState", "path": "seen", "value": "${data.s.value.echo}"],
             ["type": "reload", "source": "missing"]],
            location: "run", issues: &issues
        )
        let collector = IssueCollector()
        let runner = JsonUIActionRunner(store: store, report: collector.report, reload: { await data.reload($0) })
        let outcome = await withTimeout { await runner.run(list, at: "run") }
        XCTAssertEqual(outcome, .completed)
        XCTAssertEqual(store.value(at: JsonPath(["state", "seen"])), "りんご")
        XCTAssertEqual(collector.issues.map(\.key), ["actionNotHandled@run.2"])
        data.stop()
    }

    /// 取得中に止めたら取り消して idle に戻り、待っている reload は失敗で返る。
    @MainActor
    func testStopCancelsTheFetch() async {
        let store = JsonUIStore()
        let data = sources(["s": ["request": "r"]], store: store, fetcher: BlockingFetcher())
        data.start()
        let pending = Task { await data.reload("s") }
        await waitUntil("a waiting reload") { data.waitingCount == 1 }
        data.stop()
        let result = await withTimeout { await pending.value }
        XCTAssertEqual(result, .failed(JsonUIError("stopped")))
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "status"])), "idle")
    }

    /// `currentFetcher` は取得のたびに引く。無いときは `no fetcher` の失敗と報告、後から渡せば次の取得から読める（仕様 11 節）。
    @MainActor
    func testCurrentFetcherIsLookedUpForEachFetch() async {
        let store = JsonUIStore()
        var issues: [JsonUIIssue] = []
        let table = JsonUIDataSource.parseTable(["s": ["request": "r"]], location: "data", issues: &issues)
        let collector = IssueCollector()
        var current: (any JsonUIDataFetcher)?
        let data = JsonUIDataSources(store: store, sources: table, currentFetcher: { current }, report: collector.report)
        data.start()
        await waitForStatus(store, "s", "error")
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "error", "message"])), "no fetcher")
        XCTAssertEqual(collector.issues.map(\.key), ["dataSourceFailed@data.s"])

        current = EchoFetcher()
        let result = await withTimeout { await data.reload("s") }
        XCTAssertEqual(result, .handled(["echo": "r"]))
        current = nil
        let again = await withTimeout { await data.reload("s") }
        XCTAssertEqual(again, .failed(JsonUIError("no fetcher")))
        XCTAssertEqual(collector.issues.map(\.key), ["dataSourceFailed@data.s", "dataSourceFailed@data.s"])
        data.stop()
    }

    /// Fetcher が無ければ報告して error にする。
    @MainActor
    func testNoFetcherIsReported() async {
        let store = JsonUIStore()
        let collector = IssueCollector()
        let data = sources(["s": ["request": "r"]], store: store, fetcher: nil, report: collector.report)
        data.start()
        await waitForStatus(store, "s", "error")
        XCTAssertEqual(collector.issues.map(\.key), ["dataSourceFailed@data.s"])
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "error", "message"])), "no fetcher")
    }

    /// JsonUIError でない失敗は、固定の文言にして報告する。
    @MainActor
    func testOtherErrorIsReportedWithAFixedMessage() async {
        let store = JsonUIStore()
        let collector = IssueCollector()
        let data = sources(["s": ["request": "r"]], store: store, fetcher: ThrowingFetcher(error: OtherError(text: "boom")), report: collector.report)
        data.start()
        await waitForStatus(store, "s", "error")
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "error"])), ["message": "request failed", "data": .null])
        XCTAssertEqual(collector.issues.map(\.key), ["dataSourceFailed@data.s"])
        data.stop()
    }

    /// JsonUIError の失敗は error にそのまま出て、reload アクションは列を止める。
    @MainActor
    func testFailedReloadStopsTheList() async {
        let store = JsonUIStore()
        let fetcher = ThrowingFetcher(error: JsonUIError("圏外です📡", data: ["code": 503]))
        let data = sources(["s": ["request": "r", "load": "manual"]], store: store, fetcher: fetcher)
        data.start()
        var issues: [JsonUIIssue] = []
        let list = JsonUIActionList.parse(
            [["type": "reload", "source": "s"], ["type": "setState", "path": "seen", "value": true]],
            location: "run", issues: &issues
        )
        let collector = IssueCollector()
        let runner = JsonUIActionRunner(store: store, report: collector.report, reload: { await data.reload($0) })
        let outcome = await withTimeout { await runner.run(list, at: "run") }
        XCTAssertEqual(outcome, .failed)
        XCTAssertEqual(store.value(at: JsonPath(["state", "seen"])), .null)
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "error"])), ["message": "圏外です📡", "data": ["code": 503]])
        XCTAssertEqual(collector.issues, [])
        data.stop()
    }

    /// start を続けて 2 回呼んでも、購読は 1 つ。stop のあとの start で購読し直す。
    @MainActor
    func testStartTwiceWatchesOnce() async throws {
        let store = JsonUIStore(state: ["id": 1])
        let fetcher = CountingFetcher()
        let data = sources(["s": ["request": "${state.id}", "reloadOn": ["state.id"]]], store: store, fetcher: fetcher)
        data.start()
        data.start()
        XCTAssertEqual(data.watchingCount, 1)
        await waitFor(store, ["data", "s", "value"], ["echo": 1])
        try store.set(2, at: JsonPath(["state", "id"]))
        await waitFor(store, ["data", "s", "value"], ["echo": 2])
        // 購読が 2 つあれば、2 つ目の changed がここまでに取得をもう 1 回始めている。
        for _ in 0..<20 { await Task.yield() }
        XCTAssertEqual(fetcher.count, 2)
        data.stop()
        XCTAssertEqual(data.watchingCount, 0)
        data.start()
        XCTAssertEqual(data.watchingCount, 1)
        data.stop()
    }

    /// start の直後（購読の Task が動き出す前）の変化も取りこぼさない。
    @MainActor
    func testChangeRightAfterStartIsSeen() async throws {
        let store = JsonUIStore(state: ["id": 1])
        let data = sources(["s": ["request": "${state.id}", "reloadOn": ["state.id"]]], store: store, fetcher: EchoFetcher())
        data.start()
        try store.set(2, at: JsonPath(["state", "id"]))
        await waitFor(store, ["data", "s", "value"], ["echo": 2])
        data.stop()
    }

    /// 待っている reload を取り消すと、実行は cancelled で返り、待ちは外れる。取得は続ける。
    @MainActor
    func testCancellingAWaitingReload() async {
        let store = JsonUIStore()
        let data = sources(["s": ["request": "r", "load": "manual"]], store: store, fetcher: BlockingFetcher())
        data.start()
        var issues: [JsonUIIssue] = []
        let list = JsonUIActionList.parse(
            [["type": "reload", "source": "s"], ["type": "setState", "path": "seen", "value": true]],
            location: "run", issues: &issues
        )
        let runner = JsonUIActionRunner(store: store, reload: { await data.reload($0) })
        let task = Task { await runner.run(list, at: "run") }
        await waitUntil("a waiting reload") { data.waitingCount == 1 }
        task.cancel()
        let outcome = await withTimeout { await task.value }
        XCTAssertEqual(outcome, .cancelled)
        await waitUntil("the waiter to be removed") { data.waitingCount == 0 }
        XCTAssertEqual(store.value(at: JsonPath(["state", "seen"])), .null)
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "status"])), "loading")
        data.stop()
    }

    /// 画面を閉じた後（stop の後）の onDisappear の列に来た reload も待ち続けずに返り、finally が走る（仕様 11 節。Kotlin と同じ契約）。
    @MainActor
    func testReloadAfterStopReturnsAndRunsFinally() async throws {
        let store = JsonUIStore()
        let data = sources(["s": ["request": "r"]], store: store, fetcher: EchoFetcher())
        data.start()
        data.stop()
        var issues: [JsonUIIssue] = []
        let list = JsonUIActionList.parse(
            ["do": [["type": "reload", "source": "s"]], "finally": [["type": "setState", "path": "closed", "value": "閉じた ❤️"]]],
            location: "body.onDisappear", issues: &issues
        )
        XCTAssertEqual(issues, [])
        let runner = JsonUIActionRunner(store: store, reload: { await data.reload($0) })
        let outcome = await withTimeout { await runner.run(list, at: "body.onDisappear") }
        XCTAssertNotNil(outcome, "the reload after stop never returned")
        XCTAssertEqual(store.value(at: JsonPath(["state", "closed"])), "閉じた ❤️")
        data.stop()
        XCTAssertEqual(data.waitingCount, 0)
    }

    /// 1 つの順番の中で `reloadOn` の 2 つのパスを書き換える（`setState` を 2 つ並べた列）と、取得し直しは 2 回始まるが、
    /// 先のものは走り出す前に取り消される。取り消した取得は、アプリの `fetch` まで届けない（Kotlin と同じ。アプリが受ける
    /// 要求の数が両 OS でそろう）。
    @MainActor
    func testFetchSupersededBeforeItStartsNeverReachesTheApp() async throws {
        let store = JsonUIStore(state: ["category": "all", "page": 0])
        let fetcher = CountingFetcher()
        let data = sources(
            ["s": ["request": ["category": "${state.category}", "page": "${state.page}"], "reloadOn": ["state.category", "state.page"]]],
            store: store, fetcher: fetcher
        )
        data.start()
        await waitForStatus(store, "s", "success")
        XCTAssertEqual(fetcher.count, 1)
        var issues: [JsonUIIssue] = []
        let list = JsonUIActionList.parse(
            [["type": "setState", "path": "category", "value": "りんご🍎"], ["type": "setState", "path": "page", "value": 1]],
            location: "run", issues: &issues
        )
        XCTAssertEqual(issues, [])
        let outcome = await JsonUIActionRunner(store: store).run(list, at: "run")
        XCTAssertEqual(outcome, .completed)
        await waitFor(store, ["data", "s", "value"], ["echo": ["category": "りんご🍎", "page": 1]])
        try? await Task.sleep(nanoseconds: 50_000_000)
        XCTAssertEqual(fetcher.count, 2, "the fetch replaced before it started was still handed to the app")
        data.stop()
    }
}
