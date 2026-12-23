import XCTest
@testable import JsonUICore

/// 取り消しを握りつぶして `notHandled` を返すアプリの処理。取り消しのテストに使う。
struct SwallowingHandler: JsonUIActionHandler {
    let started = Signal()

    @MainActor
    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        await swallow()
    }

    @MainActor
    func swallow() async -> JsonUIActionResult {
        await started.fire()
        try? await Task.sleep(nanoseconds: 5_000_000_000)
        return .notHandled
    }
}

final class ActionCancelReportTests: XCTestCase {
    /// アプリの返事を待つ間に取り消されたら、取り消しを握りつぶして notHandled が返っても報告しない（Kotlin と同じ契約）。
    @MainActor
    func testCancelWhileWaitingDoesNotReportNotHandled() async throws {
        let steps: [(String, JsonValue)] = [
            ("alert", ["type": "alert", "title": "よろしいですか ❤️", "buttons": [["label": "OK"]]]),
            ("reload", ["type": "reload", "source": "s"]),
            ("loadMore", ["type": "loadMore", "source": "s"]),
            ("scrollTo", ["type": "scrollTo", "target": "feed", "to": "top"]),
        ]
        for (name, step) in steps {
            var issues: [JsonUIIssue] = []
            let list = JsonUIActionList.parse([step], location: "run", issues: &issues)
            XCTAssertEqual(issues, [], name)
            let collector = IssueCollector()
            let handler = SwallowingHandler()
            let runner = JsonUIActionRunner(
                store: JsonUIStore(), handler: handler, report: collector.report,
                reload: { _ in await handler.swallow() },
                loadMore: { _ in await handler.swallow() },
                scroll: { _ in await handler.swallow() }
            )
            let task = Task { await runner.run(list, at: "run") }
            let started = await withTimeout { await handler.started.wait() }
            XCTAssertNotNil(started, "\(name): the app was not called")
            task.cancel()
            let outcome = await withTimeout { await task.value }
            XCTAssertEqual(outcome, .cancelled, name)
            XCTAssertEqual(collector.issues, [], name)
        }
    }
}
