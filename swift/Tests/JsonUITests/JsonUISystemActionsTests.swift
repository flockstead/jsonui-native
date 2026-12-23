#if canImport(SwiftUI)
import Foundation
import JsonUICore
import XCTest
@testable import JsonUI

/// `share`・`copy`・`haptic`・`openSettings`・`requestReview`（仕様 1.3 節）: アプリのハンドラが処理しなければ、画面が OS の標準で処理する。
@MainActor
final class JsonUISystemActionsTests: XCTestCase {
    @MainActor
    private final class Recorder: JsonUIActionHandler {
        let answer: JsonUIActionResult
        var seen: [JsonUIAction] = []

        init(answer: JsonUIActionResult) {
            self.answer = answer
        }

        func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
            seen.append(action)
            return answer
        }
    }

    /// アプリが処理したら、その返事をそのまま返す（OS の機能は使わない）。
    func testTheAppHandlerWins() async {
        let app = Recorder(answer: .failed(JsonUIError("no")))
        let result = await JsonUISystemActionHandler(app: app).handle(.copy(text: "か\u{3099}❤️"))
        XCTAssertEqual(result, .failed(JsonUIError("no")))
        XCTAssertEqual(app.seen, [.copy(text: "か\u{3099}❤️")])
    }

    /// share・copy・haptic 以外は、アプリが処理しなければ notHandled のまま（ランナーが報告する）。
    func testOtherActionsStayNotHandled() async {
        let app = Recorder(answer: .notHandled)
        let toast = await JsonUISystemActionHandler(app: app).handle(.toast(message: "x"))
        XCTAssertEqual(toast, .notHandled)
        let none = await JsonUISystemActionHandler(app: nil).handle(.openURL(url: "https://example.com"))
        XCTAssertEqual(none, .notHandled)
    }

    /// openSettings・requestReview も、アプリが処理したらその返事を返す。macOS（テストの環境）には OS の標準が無いので notHandled。
    func testSettingsAndReviewGoToTheAppFirst() async {
        let app = Recorder(answer: .handled())
        let settings = await JsonUISystemActionHandler(app: app).handle(.openSettings)
        XCTAssertEqual(settings, .handled())
        XCTAssertEqual(app.seen, [.openSettings])
        let refused = Recorder(answer: .failed(JsonUIError("no")))
        let reviewed = await JsonUISystemActionHandler(app: refused).handle(.requestReview)
        XCTAssertEqual(reviewed, .failed(JsonUIError("no")))
        XCTAssertEqual(refused.seen, [.requestReview])
        #if os(macOS)
        let review = await JsonUISystemActionHandler(app: nil).handle(.requestReview)
        XCTAssertEqual(review, .notHandled)
        let open = await JsonUISystemActionHandler(app: Recorder(answer: .notHandled)).handle(.openSettings)
        XCTAssertEqual(open, .notHandled)
        #endif
    }

    /// 共有するもの: 空でない text と url。url は URL として読めれば URL、読めなければ文字列。数値は埋め込みと同じ文字列。
    func testShareItems() {
        let items = JsonUISystemActions.shareItems(text: "招待コード 🍵", url: "https://example.com/i/7")
        XCTAssertEqual(items.count, 2)
        XCTAssertEqual(items.first as? String, "招待コード 🍵")
        XCTAssertEqual(items.last as? URL, URL(string: "https://example.com/i/7"))
        XCTAssertEqual(JsonUISystemActions.shareItems(text: .null, url: "なまえ").first as? String, "なまえ")
        XCTAssertEqual(JsonUISystemActions.shareItems(text: .number(3), url: "").first as? String, "3")
        XCTAssertTrue(JsonUISystemActions.shareItems(text: .null, url: "").isEmpty)
    }
}
#endif
