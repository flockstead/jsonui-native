#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import JsonUI
@testable import JsonUICore

/// `state` が変わったときは、変わったキーを読むノードだけを描き直す（仕様 2.2 節。Compose の `JsonUIStateRedrawTest` と同じ項目）。
/// 画面のモデルの `revision`（画面全体を描き直す合図）は進めず、`stateTickers`（そのキーを読むノードだけが購読する）だけを進める。
@MainActor
final class JsonUIStateRedrawTests: XCTestCase {
    private func reads(_ json: String) throws -> JsonUIStateReads {
        try JsonUIDocument.parse(#"{"body":"# + json + "}").body.stateReads
    }

    func testStateMovesOnlyTheReadersTicker() async throws {
        let document = try JsonUIDocument.parse(#"{"state":{"a":"か","b":1},"body":{"type":"text","props":{"text":"${state.a}"}}}"#)
        let model = JsonUIScreenModel(document: document, env: .object([:]))
        model.start()
        defer { model.stop() }
        // 購読が回り出して、出たときの 1 回の描き直しが済むのを待つ。
        try await Task.sleep(for: .milliseconds(50))
        let revision = model.revision
        let a = model.stateTickers.ticker(for: try reads(#"{"type":"text","props":{"text":"${state.a}"}}"#))
        let b = model.stateTickers.ticker(for: try reads(#"{"type":"text","props":{"text":"${state['b']}"}}"#))
        let all = model.anyStateTicker
        let (ta, tb, tall) = (a.tick, b.tick, all.tick)

        try model.store.set("か\u{3099}❤️", at: JsonPath(["state", "a"]))
        try await waitUntil { a.tick == ta + 1 }
        XCTAssertEqual(b.tick, tb)
        XCTAssertEqual(all.tick, tall + 1)
        // 同じ値を書いても進めない。
        try model.store.set(.number(1), at: JsonPath(["state", "b"]))
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(b.tick, tb)
        XCTAssertEqual(model.revision, revision)

        // 文脈の state は Store の今の値になる（state を読むノードがそれで評価する）。
        let stale = JsonUIScope(values: ["state": ["a": "か"]])
        let fresh = JsonUIRenderContext(
            model: model, runner: JsonUIActionRunner(store: model.store), scope: stale, theme: nil, report: nil,
            imageProvider: nil, asyncPlaceholder: nil, components: JsonUIComponents(), dataScope: JsonUIDataScope(),
            makeScope: { _ in stale }, makeRunner: { _ in JsonUIActionRunner(store: model.store) }
        ).refreshing(env: false, state: true)
        XCTAssertTrue(fresh.scope.values["state"]?["a"]?.strictlyEquals("か\u{3099}❤️") == true)

        // state を値で置き換えた: 画面ごと描き直す。
        try model.store.set(.number(5), at: JsonPath(["state"]))
        try await waitUntil { model.revision == revision + 1 }
    }

    // 不変条件: テストと描画（どちらもメインアクター）からだけ触る。
    private final class Box<Value>: @unchecked Sendable {
        var value: Value
        init(_ value: Value) { self.value = value }
    }

    /// 絞り込みのように 1 つのキーを書くと、そのキーを読む部品は新しい値で描き直し、読まない部品は描き直さない。入力の `bind` も読む。
    func testSetStateRedrawsOnlyReaders() async throws {
        #if os(macOS)
        let document = try JsonUIDocument.parse(#"""
        {"state":{"cat":"all","name":"そら"},"body":{"type":"column","children":[
          {"type":"probe","props":{"label":"${state.cat}"}},
          {"type":"counter"},
          {"type":"probe","props":{"label":"名前: ${state.name}"}},
          {"type":"trigger","onTap":[{"type":"setState","path":"cat","value":"が❤️"}],
           "onLongPress":[{"type":"setState","path":"name","value":"ほし🌟"}]}
        ]}}
        """#)
        let seen = Box<[String]>([])
        let draws = Box(0)
        let trigger = Box<JsonUICustomNode?>(nil)
        var components = JsonUIComponents()
        components.register("probe") { node in
            seen.value.append(node.props.string("label") ?? "nil")
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        components.register("counter") { _ in
            draws.value += 1
            return AnyView(Text("数える"))
        }
        components.register("trigger") { node in
            trigger.value = node
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        let hosting = NSHostingView(rootView: AnyView(JsonUIView(document: document).jsonUIComponents(components)))
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 480), styleMask: [.titled], backing: .buffered, defer: false)
        // close() で窓を解放させない（ARC が持つ窓を二重に解放して落ちる）。
        window.isReleasedWhenClosed = false
        window.contentView = hosting
        window.orderFront(nil)
        defer { window.close() }
        try await waitUntil { trigger.value != nil && seen.value.contains("all") }
        // 出たときの描き直しが済むのを待つ。
        try await Task.sleep(for: .milliseconds(200))
        let before = draws.value

        trigger.value?.fire("onTap")
        try await waitUntil { seen.value.contains { $0.unicodeScalars.elementsEqual("か\u{3099}❤️".unicodeScalars) } }
        trigger.value?.fire("onLongPress")
        try await waitUntil { seen.value.contains("名前: ほし🌟") }
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(draws.value, before)
        #endif
    }

    /// 親が子の `visible` で読むキーが変わって親が描き直しても、そのキーを読まない子孫は描き直さない（スクロールのたびに `lp` を書く
    /// 見出しの画面で、画面の中身ごと描き直さない）。読む子（部品の `args`・一覧のテンプレート）は新しい値で描く。
    func testParentRedrawLeavesNonReadersAlone() async throws {
        #if os(macOS)
        let document = try JsonUIDocument.parse(#"""
        {"state":{"lp":"all"},
         "components":{"badge":{"args":{"n":""},"body":{"type":"probe","props":{"label":"部品: ${args.n}"}}}},
         "body":{"type":"column","children":[
          {"type":"text","visible":"${state.lp != 'hide'}","props":{"text":"見出し"}},
          {"type":"row","children":[{"type":"column","children":[{"type":"counter"}]}]},
          {"type":"@component/badge","args":{"n":"${state.lp}"}},
          {"type":"list","props":{"items":[1]},"template":{"type":"probe","props":{"label":"項目${item}・${state.lp}"}}},
          {"type":"trigger","onTap":[{"type":"setState","path":"lp","value":"が❤️"}]}
        ]}}
        """#)
        let seen = Box<[String]>([])
        let draws = Box(0)
        let trigger = Box<JsonUICustomNode?>(nil)
        var components = JsonUIComponents()
        components.register("probe") { node in
            seen.value.append(node.props.string("label") ?? "nil")
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        components.register("counter") { _ in
            draws.value += 1
            return AnyView(Text("数える"))
        }
        components.register("trigger") { node in
            trigger.value = node
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        let hosting = NSHostingView(rootView: AnyView(JsonUIView(document: document).jsonUIComponents(components)))
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 480), styleMask: [.titled], backing: .buffered, defer: false)
        // close() で窓を解放させない（ARC が持つ窓を二重に解放して落ちる）。
        window.isReleasedWhenClosed = false
        window.contentView = hosting
        window.orderFront(nil)
        defer { window.close() }
        try await waitUntil { trigger.value != nil && seen.value.contains("部品: all") && seen.value.contains("項目1・all") }
        // 出たときの描き直しが済むのを待つ。
        try await Task.sleep(for: .milliseconds(200))
        let before = draws.value

        trigger.value?.fire("onTap")
        let heart = "が❤️"
        try await waitUntil {
            seen.value.contains { $0.unicodeScalars.elementsEqual(("部品: " + heart).unicodeScalars) }
                && seen.value.contains { $0.unicodeScalars.elementsEqual(("項目1・" + heart).unicodeScalars) }
        }
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(draws.value, before)
        #endif
    }

    /// 条件が満たされるまで待つ。2 秒で時間切れにする（待ち続けるテストは壊れた実装で止まるだけになる）。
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
