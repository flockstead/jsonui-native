import Foundation
import XCTest
@testable import JsonUICore

/// 2 つの値を流して終わる購読型の取得（`request` と、それを配列に入れた値）。
private struct TwoValuesFetcher: JsonUIDataFetcher {
    func fetch(_ request: JsonValue) async throws -> JsonValue { ["echo": request] }

    func values(_ request: JsonValue) -> AsyncThrowingStream<JsonValue, any Error>? {
        AsyncThrowingStream { continuation in
            continuation.yield(["echo": request])
            continuation.yield(["echo": [request]])
            continuation.finish()
        }
    }
}

/// 1 ページ目の値が別の `request` の結果に替わったとき（`onReplaced`。一覧を先頭に戻す合図。仕様 14.1 節。#768）。
/// Kotlin の `DataSourceReplacedTest` と同じことを確かめる。
final class DataSourceReplacedTests: XCTestCase {
    @MainActor
    private func waitUntil(_ seconds: Double = 2, _ condition: @MainActor () -> Bool) async -> Bool {
        let deadline = Date().addingTimeInterval(seconds)
        while !condition() {
            if Date() > deadline { return false }
            try? await Task.sleep(nanoseconds: 1_000_000)
        }
        return true
    }

    private func table(_ json: JsonValue) -> [String: JsonUIDataSource] {
        var issues: [JsonUIIssue] = []
        let table = JsonUIDataSource.parseTable(json, location: "data", issues: &issues)
        XCTAssertEqual(issues, [])
        return table
    }

    private let value = JsonPath(["data", "s", "value"])

    /// 並べ替えを変えて取り直すと呼ぶ。最初の値・同じ `request` の取り直し（`reload`）では呼ばない。
    @MainActor
    func testADifferentRequestReplacesTheList() async throws {
        let store = JsonUIStore(state: ["sort": "新着"])
        let data = JsonUIDataSources(
            store: store, sources: table(["s": ["request": ["sort": "${state.sort}"], "reloadOn": ["state.sort"]]]), fetcher: CountingFetcher()
        )
        var replaced: [String] = []
        data.onReplaced = { replaced.append($0) }
        data.start()
        defer { data.stop() }
        let first = await waitUntil { store.value(at: self.value) == ["echo": ["sort": "新着"]] }
        XCTAssertTrue(first)
        XCTAssertEqual(replaced, [], "the first value is not a replacement")

        _ = await data.reload("s")
        XCTAssertEqual(replaced, [], "reloading the same request keeps the position")

        try store.set("安い順🍎", at: JsonPath(["state", "sort"]))
        let sorted = await waitUntil { store.value(at: self.value) == ["echo": ["sort": "安い順🍎"]] }
        XCTAssertTrue(sorted)
        XCTAssertEqual(replaced, ["s"])
    }

    /// 値を Store に書いた後に呼ぶ（レンダラは新しい項目で先頭に戻す）。
    @MainActor
    func testCalledAfterTheValueIsWritten() async throws {
        let store = JsonUIStore(state: ["q": "a"])
        let data = JsonUIDataSources(store: store, sources: table(["s": ["request": "${state.q}", "reloadOn": ["state.q"]]]), fetcher: CountingFetcher())
        var seen: JsonValue?
        data.onReplaced = { _ in seen = store.value(at: self.value) }
        data.start()
        defer { data.stop() }
        _ = await waitUntil { store.value(at: self.value) == ["echo": "a"] }
        try store.set("か\u{3099}", at: JsonPath(["state", "q"]))
        _ = await waitUntil { seen != nil }
        XCTAssertEqual(seen, ["echo": "か\u{3099}"])
    }

    /// 購読型の取得は、別の `request` の最初の値で 1 回だけ呼ぶ（続けて流れる値では呼ばない）。
    @MainActor
    func testAStreamIsReplacedOnItsFirstValue() async throws {
        let store = JsonUIStore(state: ["q": "a"])
        let data = JsonUIDataSources(store: store, sources: table(["s": ["request": "${state.q}", "reloadOn": ["state.q"]]]), fetcher: TwoValuesFetcher())
        var replaced: [String] = []
        data.onReplaced = { replaced.append($0) }
        data.start()
        defer { data.stop() }
        _ = await waitUntil { store.value(at: self.value) == ["echo": ["a"]] }
        try store.set("b", at: JsonPath(["state", "q"]))
        let second = await waitUntil { store.value(at: self.value) == ["echo": ["b"]] }
        XCTAssertTrue(second)
        XCTAssertEqual(replaced, ["s"])
    }

    /// 別の `request` が失敗して、元の `request` に戻したら呼ばない（出ている値は元の `request` のまま）。
    @MainActor
    func testAFailedRequestDoesNotReplace() async throws {
        let store = JsonUIStore(state: ["q": "a"])
        let data = JsonUIDataSources(store: store, sources: table(["s": ["request": "${state.q}", "reloadOn": ["state.q"]]]), fetcher: FailingBFetcher())
        var replaced: [String] = []
        data.onReplaced = { replaced.append($0) }
        data.start()
        defer { data.stop() }
        _ = await waitUntil { store.value(at: self.value) == ["echo": "a"] }
        let status = JsonPath(["data", "s", "status"])
        try store.set("b", at: JsonPath(["state", "q"]))
        let failed = await waitUntil { store.value(at: status) == "error" }
        XCTAssertTrue(failed)
        try store.set("a", at: JsonPath(["state", "q"]))
        let back = await waitUntil { store.value(at: status) == "success" }
        XCTAssertTrue(back)
        XCTAssertEqual(replaced, [])
    }

    /// `refreshInterval` の取得し直しは、`request` が変わっていても呼ばない（`env.now` などを読む `request` が毎回先頭に戻らない）。
    @MainActor
    func testARefreshDoesNotReplaceEvenIfTheRequestMoved() async throws {
        let store = JsonUIStore(state: ["t": 1])
        let data = JsonUIDataSources(store: store, sources: table(["s": ["request": "${state.t}", "refreshInterval": 30]]), fetcher: CountingFetcher())
        let clock = ManualRefreshClock()
        data.refreshClock = clock
        var replaced: [String] = []
        data.onReplaced = { replaced.append($0) }
        data.start()
        defer { data.stop() }
        _ = await waitUntil { store.value(at: self.value) == ["echo": 1] && clock.sleeps.count == 1 }
        try store.set(2, at: JsonPath(["state", "t"]))
        clock.fire()
        let refreshed = await waitUntil { store.value(at: self.value) == ["echo": 2] }
        XCTAssertTrue(refreshed)
        XCTAssertEqual(replaced, [])
    }

    /// 消えている間に `reloadOn` が変わり、出直して別の `request` を読んだら呼ぶ。
    @MainActor
    func testAChangeWhileStoppedReplacesOnTheNextStart() async throws {
        let store = JsonUIStore(state: ["q": "a"])
        let data = JsonUIDataSources(store: store, sources: table(["s": ["request": "${state.q}", "reloadOn": ["state.q"]]]), fetcher: CountingFetcher())
        var replaced: [String] = []
        data.onReplaced = { replaced.append($0) }
        data.start()
        _ = await waitUntil { store.value(at: self.value) == ["echo": "a"] }
        data.stop()
        try store.set("みかん🍊", at: JsonPath(["state", "q"]))
        data.start()
        defer { data.stop() }
        let moved = await waitUntil { store.value(at: self.value) == ["echo": "みかん🍊"] }
        XCTAssertTrue(moved)
        XCTAssertEqual(replaced, ["s"])
    }
}

/// `request` が `b` のときだけ失敗する。
private struct FailingBFetcher: JsonUIDataFetcher {
    func fetch(_ request: JsonValue) async throws -> JsonValue {
        if request == "b" { throw JsonUIError("offline") }
        return ["echo": request]
    }
}
