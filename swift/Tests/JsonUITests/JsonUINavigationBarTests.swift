#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import JsonUI

/// 画面の `navigation`（仕様 1.4 節）のバーのボタンを、画面のモデルで実行すること。
/// 評価の結果は共有の表（`schema/samples/navigation/`）で確かめるので、ここではつなぎ方を見る（Kotlin の `JsonUINavigationBarStateTest`）。
@MainActor
final class JsonUINavigationBarTests: XCTestCase {
    private let json = #"""
    {"state":{"n":0},
     "navigation":{"title":"注文 ${state.n} 件 ☕️","back":"hidden",
       "actions":[{"id":"add","label":"追加","onTap":{"type":"setState","path":"n","value":"${state.n + 1}"}},
                  {"id":"none","label":"なし"}]},
     "body":{"type":"text","props":{"text":"n=${state.n}"}}}
    """#

    /// 押すと onTap を実行して state を変え、評価し直したバーのタイトルも変わる。onTap の無いボタンは何もしない。
    func testTappingAnItemRunsItsOnTap() async throws {
        let document = try JsonUIDocument.parse(json)
        let model = JsonUIScreenModel(document: document, env: .object([:]))
        let navigation = try XCTUnwrap(document.navigation)
        let runner = JsonUIActionRunner(store: model.store)
        let first = navigation.resolve(in: model.store.scope(functions: JsonUIFunctions()))
        XCTAssertEqual(first.title, "注文 0 件 ☕️")
        XCTAssertEqual(first.back, .hidden)
        XCTAssertEqual(first.items.map(\.onTapLocation), ["navigation.actions.0.onTap", "navigation.actions.1.onTap"])

        model.triggerNavigationItem(first.items[1], runner: runner)
        XCTAssertEqual(model.store.value(at: JsonPath(["state", "n"])), 0)
        model.triggerNavigationItem(first.items[0], runner: runner)
        try await waitUntil { model.store.value(at: JsonPath(["state", "n"])) == 1 }
        XCTAssertEqual(navigation.resolve(in: model.store.scope(functions: JsonUIFunctions())).title, "注文 1 件 ☕️")
    }

    /// バーの検索欄（仕様 1.4 節の `search`）: 入力は bind に書いて onChange、同じ値の入力は何もしない、確定で onSubmit、
    /// 打ち消しは空にして（空でなければ onChange）onCancel。OS が先に空を書いていても onChange は 1 回だけ。
    func testSearchWritesTheBindAndRunsItsActions() async throws {
        let document = try JsonUIDocument.parse(#"""
        {"state":{"q":"","c":0,"s":0,"x":0},
         "navigation":{"search":{"bind":"q",
           "onChange":{"type":"setState","path":"c","value":"${state.c + 1}"},
           "onSubmit":{"type":"setState","path":"s","value":"${state.s + 1}"},
           "onCancel":{"type":"setState","path":"x","value":"${state.x + 1}"}}},
         "body":{"type":"column"}}
        """#)
        let model = JsonUIScreenModel(document: document, env: .object([:]))
        let runner = JsonUIActionRunner(store: model.store)
        let search = try XCTUnwrap(document.navigation?.resolve(in: model.store.scope(functions: JsonUIFunctions())).search)
        XCTAssertEqual(search.bind, JsonPath(["state", "q"]))
        func value(_ key: String) -> JsonValue { model.store.value(at: JsonPath(["state", key])) }

        model.commitNavigationSearch("か\u{3099}フェ❤️", search: search, runner: runner, report: nil)
        XCTAssertEqual(value("q"), .string("か\u{3099}フェ❤️"))
        try await waitUntil { value("c") == 1 }
        // 同じ文字（コードポイントの並び）なら書かず、onChange も走らない。正規等価でも並びが違えば書く。
        model.commitNavigationSearch("か\u{3099}フェ❤️", search: search, runner: runner, report: nil)
        model.commitNavigationSearch("がフェ❤️", search: search, runner: runner, report: nil)
        try await waitUntil { value("c") == 2 }
        XCTAssertEqual(value("q"), .string("がフェ❤️"))

        model.triggerNavigationSearch(search.onSubmit, event: "onSubmit", runner: runner)
        try await waitUntil { value("s") == 1 }

        // OS が先に空を書いてから打ち消しが来ても、onChange は空にした 1 回だけ。
        model.commitNavigationSearch("", search: search, runner: runner, report: nil)
        model.cancelNavigationSearch(search, runner: runner, report: nil)
        try await waitUntil { value("x") == 1 && value("c") == 3 }
        XCTAssertEqual(value("q"), .string(""))
        // 空の欄の打ち消しも onCancel は走る（onChange は走らない）。
        model.cancelNavigationSearch(search, runner: runner, report: nil)
        try await waitUntil { value("x") == 2 }
        try await Task.sleep(for: .milliseconds(50))
        XCTAssertEqual(value("c"), 3)
    }

    /// navigation のある画面を、NavigationStack の中でも外でも落ちずに描ける。
    func testRendersWithNavigation() throws {
        let document = try JsonUIDocument.parse(json)
        let restored = try JsonUIDocument.parse(json)
        XCTAssertNotNil(ImageRenderer(content: NavigationStack { JsonUIView(document: document) }.frame(width: 100, height: 100)).cgImage)
        XCTAssertNotNil(ImageRenderer(content: JsonUIView(document: restored, restorationID: "nav").frame(width: 100, height: 100)).cgImage)
    }

    private func waitUntil(_ condition: @MainActor () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(2)
        while !condition() {
            if ContinuousClock.now > deadline {
                XCTFail("timed out")
                return
            }
            try await Task.sleep(for: .milliseconds(10))
        }
    }
}
#endif
