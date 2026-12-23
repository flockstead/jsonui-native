#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import JsonUI

/// 下のタブ（仕様 18 節）のつなぎ方。タブの規則はコアの表で確かめるので、ここではモデルの配線を見る（Kotlin の
/// `JsonUINavigationHandlerTest` の intercept と同じこと）。
@MainActor
final class JsonUITabHostTests: XCTestCase {
    private func makeModel() throws -> JsonUITabModel {
        let app = try JsonUIAppDocument.parse(#"""
        {"tabs":[{"id":"home","label":"ホーム","route":"home"},{"id":"inbox","label":"受信","route":"が"}]}
        """#)
        return JsonUITabModel(app: app)
    }

    func testRootNavigateToATabRootSwitchesTabs() async throws {
        let model = try makeModel()
        let outer = TabRecordingHandler()
        model.update(outer: outer, canOpen: { !$0.hasPrefix("https:") })

        _ = await model.tabs[0].handle(.navigate(route: "detail", params: .null, presentation: .push()))
        XCTAssertEqual(model.tabs[0].stack.entries.map(\.route), ["home", "detail"])
        // root でタブの最初の画面を指すと、そのタブに移り、元のタブは最初の画面に戻る。
        let moved = await model.tabs[0].handle(.navigate(route: "が", params: .null, presentation: .root))
        XCTAssertEqual(moved, .handled())
        XCTAssertEqual(model.selected, 1)
        XCTAssertEqual(model.tabs[0].stack.entries.map(\.route), ["home"])
        // NFD の「か + U+3099」はタブの最初の画面ではない（正規化しない）。選んでいるタブの履歴を入れ替える。
        _ = await model.tabs[1].handle(.navigate(route: "\u{304B}\u{3099}", params: .null, presentation: .root))
        XCTAssertEqual(model.selected, 1)
        XCTAssertEqual(model.tabs[1].stack.entries.map { Array($0.route.unicodeScalars) }, [Array("\u{304B}\u{3099}".unicodeScalars)])
        // 開かない route は外側へ（タブは移らない）。
        _ = await model.tabs[1].handle(.navigate(route: "https://example.com", params: .null, presentation: .root))
        XCTAssertEqual(outer.received, ["navigate"])
        XCTAssertEqual(model.selected, 1)
    }

    /// root でタブを移った同じアクション列の続きの navigate は、移った先（選んでいるタブ）に積む（18.1 節。#1238。完了のモーダルの
    /// 「注文の履歴を見る」＝ root でマイページ → 注文の履歴）。Kotlin の `JsonUITabHostTest` と同じ。
    func testNavigateAfterRootSwitchGoesToTheSelectedTab() async throws {
        let model = try makeModel()
        model.update(outer: TabRecordingHandler(), canOpen: { _ in true })
        _ = await model.tabs[0].handle(.navigate(route: "done", params: .null, presentation: .modal()))
        _ = await model.tabs[0].handle(.navigate(route: "が", params: .null, presentation: .root))
        XCTAssertEqual(model.selected, 1)
        // 送ったのは元のタブ（0）の画面でも、選んでいるタブ（1）に積む。
        _ = await model.tabs[0].handle(.navigate(route: "orders", params: .null, presentation: .push()))
        XCTAssertEqual(model.tabs[1].stack.entries.map(\.route), ["が", "orders"])
        XCTAssertEqual(model.tabs[0].stack.entries.map(\.route), ["home"])
        // 選んでいるタブの画面からの navigate は、今までどおりそのタブの履歴に当てる。
        _ = await model.tabs[1].handle(.navigate(route: "more", params: .null, presentation: .push()))
        XCTAssertEqual(model.tabs[1].stack.entries.map(\.route), ["が", "orders", "more"])
        // 選んでいないタブの画面から開いたシートも、書いた高さで開く。
        let large = JsonUISheet(detents: [.large])
        _ = await model.tabs[0].handle(.navigate(route: "filter", params: .null, presentation: .sheet(large)))
        XCTAssertEqual(model.tabs[1].stack.entries.last?.sheet, large)
    }

    func testAppCodeNavigatorAndReselect() throws {
        let model = try makeModel()
        let navigator = JsonUINavigator(model: model.tabs[0])
        XCTAssertTrue(navigator.navigate("detail"))
        // アプリのコードからの root も、JSON の navigate と同じくタブを移る。
        XCTAssertTrue(navigator.navigate("が", presentation: .root))
        XCTAssertEqual(model.selected, 1)
        XCTAssertEqual(model.tabs[0].stack.entries.map(\.route), ["home"])
        // 選んでいるタブをもう一度押すと、最初の画面に戻る。
        XCTAssertTrue(JsonUINavigator(model: model.tabs[1]).navigate("more"))
        model.select(1)
        XCTAssertEqual(model.tabs[1].stack.entries.map(\.route), ["が"])
        model.select(0)
        XCTAssertEqual(model.selected, 0)
    }

    /// タブの並びの印は、コードポイントの並びで比べる（NFC と NFD の route は別の並び）。
    func testShapeComparesCodePoints() throws {
        let nfc = try JsonUIAppDocument.parse(#"{"tabs":[{"id":"a","label":"A","route":"が"}]}"#)
        let nfd = try JsonUIAppDocument.parse("{\"tabs\":[{\"id\":\"a\",\"label\":\"A\",\"route\":\"\u{304B}\u{3099}\"}]}")
        XCTAssertNotEqual(JsonUITabModel.shape(of: nfc), JsonUITabModel.shape(of: nfd))
        XCTAssertEqual(JsonUITabModel.shape(of: nfc), JsonUITabModel.shape(of: nfc))
    }
}

/// 受け取ったアクションの種類を覚えるハンドラ。
@MainActor
private final class TabRecordingHandler: JsonUIActionHandler {
    var received: [String] = []

    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        switch action {
        case .navigate: received.append("navigate")
        default: received.append("other")
        }
        return .handled()
    }
}
#endif
