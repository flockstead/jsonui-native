import Foundation
import XCTest
@testable import JsonUICore

/// 消えている間（`stop` から次の `start` まで）に `reloadOn` のパスが変わったときの扱い（仕様 11 節）。
final class DataSourceStoppedChangeTests: XCTestCase {
    /// 条件が成り立つまで待つ（時間切れなら `false`）。
    @MainActor
    private func waitUntil(_ seconds: Double = 2, _ condition: @MainActor () -> Bool) async -> Bool {
        let deadline = Date().addingTimeInterval(seconds)
        while !condition() {
            if Date() > deadline { return false }
            try? await Task.sleep(nanoseconds: 1_000_000)
        }
        return true
    }

    /// 消えている間に `reloadOn` のパスが変わっていたら、出直したときに取得し直す
    /// （`request` と食い違う前の値を、次の変化か `reload` まで出し続けない）。
    @MainActor
    func testChangeWhileStoppedIsFetchedOnTheNextStart() async throws {
        let store = JsonUIStore(state: ["q": "りんご"])
        var issues: [JsonUIIssue] = []
        let table = JsonUIDataSource.parseTable(
            ["s": ["request": "${state.q}", "reloadOn": ["state.q"]]], location: "data", issues: &issues
        )
        XCTAssertEqual(issues, [])
        let fetcher = CountingFetcher()
        let data = JsonUIDataSources(store: store, sources: table, fetcher: fetcher)
        let value = JsonPath(["data", "s", "value"])
        data.start()
        let first = await waitUntil { store.value(at: value) == ["echo": "りんご"] }
        XCTAssertTrue(first, "the first load")

        // 上に画面を積んだ・タブを替えた。隠れている間に、続いていたアクション列（navigate の onResult など）が書き換える。
        data.stop()
        try store.set("みかん🍊", at: JsonPath(["state", "q"]))
        data.start()
        defer { data.stop() }

        _ = await waitUntil { store.value(at: value) == ["echo": "みかん🍊"] }
        XCTAssertEqual(store.value(at: value), ["echo": "みかん🍊"], "request is now \(store.value(at: JsonPath(["state", "q"])))")
        XCTAssertEqual(fetcher.count, 2)
    }
}
