#if canImport(SwiftUI)
import Foundation
import JsonUICore
import XCTest
@testable import JsonUI

/// 入れ子の `JsonUIView` から送った `navigate` の `onResult`（仕様 1.5 節）: 捨てて開き、報告する。
/// Kotlin の `JsonUINestedResultTest` と同じことを見る。
@MainActor
final class JsonUINestedScreenHandlerTests: XCTestCase {
    @MainActor
    private final class Recorder: JsonUIActionHandler {
        var seen: [JsonUIAction] = []

        func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
            seen.append(action)
            return .handled()
        }
    }

    private final class Issues: @unchecked Sendable {
        private let lock = NSLock()
        private var items: [JsonUIIssue] = []
        var all: [JsonUIIssue] { lock.withLock { items } }
        func add(_ issue: JsonUIIssue) { lock.withLock { items.append(issue) } }
    }

    func testDropsOnResultAndReports() async {
        let onResult = JsonUIActionList(steps: [.setState(path: .fixed(JsonPath(["picked"])), value: "${result}")])
        let navigate = JsonUIAction.navigate(route: "住所", params: "か\u{3099}❤️", presentation: .sheet(), onResult: onResult)
        let plain = JsonUIAction.navigate(route: "住所", params: "か\u{3099}❤️", presentation: .sheet())
        let app = Recorder()
        let issues = Issues()
        let handler = JsonUINestedScreenHandler(app: app, report: { issues.add($0) })
        let result = await handler.handle(navigate)
        XCTAssertEqual(result, .handled())
        XCTAssertEqual(app.seen, [plain])
        XCTAssertEqual(issues.all, [JsonUIIssue(.invalidAction, at: "onResult", JsonUINestedScreenHandler.message)])
        // onResult の無い navigate・ほかのアクションは、そのまま渡して報告しない。
        _ = await handler.handle(plain)
        _ = await handler.handle(.back(result: "x"))
        XCTAssertEqual(app.seen, [plain, plain, .back(result: "x")])
        XCTAssertEqual(issues.all.count, 1)
        // アプリのハンドラが無ければ処理しない（報告は残す）。
        let none = await JsonUINestedScreenHandler(app: nil, report: nil).handle(navigate)
        XCTAssertEqual(none, .notHandled)
    }
}
#endif
