#if canImport(SwiftUI)
import Foundation
import SduiNativeCore
import XCTest
@testable import SduiNative

/// 入れ子の `SduiView` から送った `navigate` の `onResult`（仕様 1.5 節）: 捨てて開き、報告する。
/// Kotlin の `SduiNestedResultTest` と同じことを見る。
@MainActor
final class SduiNestedScreenHandlerTests: XCTestCase {
    @MainActor
    private final class Recorder: SduiActionHandler {
        var seen: [SduiAction] = []

        func handle(_ action: SduiAction) async -> SduiActionResult {
            seen.append(action)
            return .handled()
        }
    }

    private final class Issues: @unchecked Sendable {
        private let lock = NSLock()
        private var items: [SduiIssue] = []
        var all: [SduiIssue] { lock.withLock { items } }
        func add(_ issue: SduiIssue) { lock.withLock { items.append(issue) } }
    }

    func testDropsOnResultAndReports() async {
        let onResult = SduiActionList(steps: [.setState(path: .fixed(JsonPath(["picked"])), value: "${result}")])
        let navigate = SduiAction.navigate(route: "住所", params: "か\u{3099}❤️", presentation: .sheet(), onResult: onResult)
        let plain = SduiAction.navigate(route: "住所", params: "か\u{3099}❤️", presentation: .sheet())
        let app = Recorder()
        let issues = Issues()
        let handler = SduiNestedScreenHandler(app: app, report: { issues.add($0) })
        let result = await handler.handle(navigate)
        XCTAssertEqual(result, .handled())
        XCTAssertEqual(app.seen, [plain])
        XCTAssertEqual(issues.all, [SduiIssue(.invalidAction, at: "onResult", SduiNestedScreenHandler.message)])
        // onResult の無い navigate・ほかのアクションは、そのまま渡して報告しない。
        _ = await handler.handle(plain)
        _ = await handler.handle(.back(result: "x"))
        XCTAssertEqual(app.seen, [plain, plain, .back(result: "x")])
        XCTAssertEqual(issues.all.count, 1)
        // アプリのハンドラが無ければ処理しない（報告は残す）。
        let none = await SduiNestedScreenHandler(app: nil, report: nil).handle(navigate)
        XCTAssertEqual(none, .notHandled)
    }
}
#endif
