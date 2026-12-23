import Foundation
import XCTest
@testable import JsonUICore

/// 続きのページの応答を決める Fetcher。受け取ったリクエストを順に覚える。
final class PagingFetcher: JsonUIDataFetcher, @unchecked Sendable {
    private let lock = NSLock()
    private var received: [JsonValue] = []
    private let respond: @Sendable (JsonValue) async throws -> JsonValue
    var requests: [JsonValue] { lock.withLock { received } }

    init(_ respond: @escaping @Sendable (JsonValue) async throws -> JsonValue) {
        self.respond = respond
    }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        lock.withLock { received.append(request) }
        return try await respond(request)
    }
}

/// `JsonUIDataSources` のページ送り（仕様 11.2 節）の配管。状態の移り変わりそのものは `schema/samples/data/paging.json`。
/// Kotlin 側（`DataSourcePagingTest`）と同じ流れを確かめる。
final class DataSourcePagingTests: XCTestCase {
    private static let source: JsonValue = [
        "s": [
            "request": ["after": "${page.cursor}", "index": "${page.index}"],
            "paging": ["items": "items", "cursor": "next", "hasMore": "more"],
        ],
    ]

    private static let first: JsonValue = ["items": ["りんご🍎"], "next": "c2", "more": true]

    @MainActor
    private func sources(_ fetcher: any JsonUIDataFetcher, store: JsonUIStore, report: JsonUIIssueReporter? = nil) -> JsonUIDataSources {
        var issues: [JsonUIIssue] = []
        let table = JsonUIDataSource.parseTable(Self.source, location: "data", issues: &issues)
        XCTAssertEqual(issues, [])
        return JsonUIDataSources(store: store, sources: table, fetcher: fetcher, report: report)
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
    private func status(_ store: JsonUIStore) -> JsonValue? {
        store.value(at: JsonPath(["data", "s", "status"]))
    }

    /// `request` の中の `page` は、1 ページ目で `{0, null}`、続きで `{読んだページの数, カーソル}`。続きを待ってから値が足される。
    @MainActor
    func testLoadMorePassesThePageAndWaitsForTheResult() async {
        let store = JsonUIStore()
        let fetcher = PagingFetcher { request in
            request["after"] == .null ? Self.first : ["items": ["か\u{3099}"], "next": .null, "more": false]
        }
        let data = sources(fetcher, store: store)
        data.start()
        await waitUntil("the first page") { self.status(store) == "success" }
        let result = await withTimeout { await data.loadMore("s") }
        let merged: JsonValue = ["items": ["りんご🍎", "か\u{3099}"], "next": .null, "more": false]
        XCTAssertEqual(result, .handled(merged))
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "value"])), merged)
        XCTAssertEqual(fetcher.requests, [["after": .null, "index": 0], ["after": "c2", "index": 1]])
        // 続きが無いので読まずに続ける。知らない名前は notHandled。
        let again = await withTimeout { await data.loadMore("s") }
        XCTAssertEqual(again, .handled(merged))
        XCTAssertEqual(fetcher.requests.count, 2)
        let unknown = await withTimeout { await data.loadMore("missing") }
        XCTAssertEqual(unknown, .notHandled)
        XCTAssertEqual(data.waitingCount, 0)
        data.stop()
    }

    /// 続きの取得中にもう一度来たら、新しく読まずに同じ結果を待つ。
    @MainActor
    func testLoadMoreWhileLoadingMoreWaitsForTheSameFetch() async {
        let store = JsonUIStore()
        let fetcher = PagingFetcher { request in
            guard request["after"] != .null else { return Self.first }
            try await Task.sleep(nanoseconds: 50_000_000)
            return ["items": ["❤️"], "next": .null, "more": false]
        }
        let data = sources(fetcher, store: store)
        data.start()
        await waitUntil("the first page") { self.status(store) == "success" }
        let a = Task { await data.loadMore("s") }
        await waitUntil("a waiting loadMore") { data.waitingCount == 1 }
        let b = Task { await data.loadMore("s") }
        await waitUntil("two waiting loadMore") { data.waitingCount == 2 }
        let ra = await withTimeout { await a.value }
        let rb = await withTimeout { await b.value }
        let merged: JsonValue = ["items": ["りんご🍎", "❤️"], "next": .null, "more": false]
        XCTAssertEqual(ra, .handled(merged))
        XCTAssertEqual(rb, .handled(merged))
        XCTAssertEqual(fetcher.requests.count, 2)
        data.stop()
    }

    /// 項目が配列でないページは `paging.items` に報告して失敗で返す。アプリが同じ文言の失敗を投げても報告しない。
    @MainActor
    func testInvalidPageIsReportedButAnAppErrorWithTheSameMessageIsNot() async {
        for (pageIsInvalid, expected) in [(true, ["dataSourceFailed@data.s.paging.items"]), (false, [])] {
            let store = JsonUIStore()
            let collector = IssueCollector()
            let fetcher = PagingFetcher { request in
                guard request["after"] != .null else { return Self.first }
                if pageIsInvalid { return ["items": "oops"] }
                throw JsonUIError("invalid page")
            }
            let data = sources(fetcher, store: store, report: collector.report)
            data.start()
            await waitUntil("the first page") { self.status(store) == "success" }
            let result = await withTimeout { await data.loadMore("s") }
            XCTAssertEqual(result, .failed(JsonUIError("invalid page")))
            XCTAssertEqual(collector.issues.map(\.key), expected, "page is invalid: \(pageIsInvalid)")
            XCTAssertEqual(store.value(at: JsonPath(["data", "s", "value"])), Self.first)
            data.stop()
        }
    }

    /// 続きを待っている間に読み直す・画面が消えると、待ちは失敗で返り、待ちは残らない。
    @MainActor
    func testReloadAndStopReleaseAWaitingLoadMore() async {
        for stops in [false, true] {
            let store = JsonUIStore()
            let fetcher = PagingFetcher { request in
                guard request["after"] != .null else { return Self.first }
                try await Task.sleep(nanoseconds: 5_000_000_000)
                return .null
            }
            let data = sources(fetcher, store: store)
            data.start()
            await waitUntil("the first page") { self.status(store) == "success" }
            let pending = Task { await data.loadMore("s") }
            await waitUntil("a waiting loadMore") { data.waitingCount == 1 }
            if stops {
                data.stop()
            } else {
                _ = await withTimeout { await data.reload("s") }
            }
            let result = await withTimeout { await pending.value }
            guard case .failed? = result else {
                XCTFail("expected a failure, got \(String(describing: result)) (stops: \(stops))")
                return
            }
            XCTAssertEqual(data.waitingCount, 0)
            XCTAssertEqual(store.value(at: JsonPath(["data", "s", "loadingMore"])), false)
            data.stop()
        }
    }

    /// 待つ側を取り消すと、待ちだけを外し、続きの取得は続ける。
    @MainActor
    func testCancellingAWaitingLoadMoreKeepsTheFetch() async {
        let store = JsonUIStore()
        let fetcher = PagingFetcher { request in
            guard request["after"] != .null else { return Self.first }
            try await Task.sleep(nanoseconds: 5_000_000_000)
            return .null
        }
        let data = sources(fetcher, store: store)
        data.start()
        await waitUntil("the first page") { self.status(store) == "success" }
        let pending = Task { await data.loadMore("s") }
        await waitUntil("a waiting loadMore") { data.waitingCount == 1 }
        pending.cancel()
        _ = await withTimeout { await pending.value }
        await waitUntil("the waiter to be removed") { data.waitingCount == 0 }
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "loadingMore"])), true)
        data.stop()
    }
}
