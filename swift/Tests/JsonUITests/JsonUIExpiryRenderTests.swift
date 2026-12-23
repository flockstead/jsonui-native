#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import JsonUI
@testable import JsonUICore

/// 締め切りのイベント（`expiresAt` と `onExpire`。仕様 1.1 節）を、描いている画面で実行する（Compose の `JsonUIExpiryRenderTest` と同じ項目）。
/// 判定の表は共有の `events/expire.json`（コアのテスト）。ここは、描いたノードが出たとき・締め切りの値が変わったときに判定し、
/// 印をノード（一覧の項目）ごとに覚えることを確かめる。
@MainActor
final class JsonUIExpiryRenderTests: XCTestCase {
    // 不変条件: テストと描画（どちらもメインアクター）からだけ触る。
    private final class Box<Value>: @unchecked Sendable {
        var value: Value
        init(_ value: Value) { self.value = value }
    }

    private final class EnvHolder: ObservableObject {
        @Published var env: JsonValue
        init(_ env: JsonValue) { self.env = env }
    }

    /// アプリが `env` を差し替える画面（`env.now` を進める）。
    private struct Host: View {
        let document: JsonUIDocument
        let components: JsonUIComponents
        @ObservedObject var holder: EnvHolder
        var body: some View { JsonUIView(document: document, env: holder.env).jsonUIComponents(components) }
    }

    func testFiresOncePerDeadlineWhileShown() async throws {
        #if os(macOS)
        let document = try JsonUIDocument.parse(#"""
        {"state":{"until":null,"count":0,"hits":0,"other":0,"show":true,"sheet":false,"p":0},"body":{"type":"column","children":[
          {"type":"text","visible":"${state.show}","expiresAt":"${state.until}","onExpire":{"type":"setState","path":"count","value":"${state.count + 1}"},
           "props":{"text":"締め切り・❤️"}},
          {"type":"mystery","expiresAt":0,"onExpire":{"type":"setState","path":"count","value":"${state.count + 100}"}},
          {"type":"list","props":{"items":[{"id":"が","t":1000},{"id":"か\u3099","t":1000},{"id":"❤️","t":9000}],"key":"id","height":80},
           "template":{"type":"text","expiresAt":"${item.t}","onExpire":{"type":"setState","path":"hits","value":"${state.hits + 1}"},
            "props":{"text":"${item.id}"}}},
          {"type":"panel","props":{"bind":"sheet"},"expiresAt":7000,"onExpire":{"type":"setState","path":"p","value":"${state.p + 1}"},
               "children":[{"type":"text","props":{"text":"シート 📋"}}]},
              {"type":"probe","props":{"label":"${state.count}/${state.hits}/${state.p}"}},
          {"type":"trigger",
           "onA":{"type":"setState","path":"until","value":4000},
           "onB":{"type":"setState","path":"other","value":1},
           "onHide":{"type":"setState","path":"show","value":false},
           "onShow":{"type":"setState","path":"show","value":true},
           "onC":{"type":"setState","path":"until","value":6000},
           "onD":{"type":"setState","path":"until","value":"1970-01-01T09:00:05+09:00"},
               "onOpen":{"type":"setState","path":"sheet","value":true},
               "onClose":{"type":"setState","path":"sheet","value":false}}
        ]}}
        """#)
        let seen = Box<[String]>([])
        let trigger = Box<JsonUICustomNode?>(nil)
        var components = JsonUIComponents()
        components.register("probe") { node in
            seen.value.append(node.props.string("label") ?? "nil")
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        components.register("trigger") { node in
            trigger.value = node
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        // env.now はアプリが入れた値（5 秒）で止め、最後に進める。
        let holder = EnvHolder(.object(["now": .number(5000)]))
        let hosting = NSHostingView(rootView: Host(document: document, components: components, holder: holder))
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 480), styleMask: [.titled], backing: .buffered, defer: false)
        // close() で窓を解放させない（ARC が持つ窓を二重に解放して落ちる）。
        window.isReleasedWhenClosed = false
        window.contentView = hosting
        window.orderFront(nil)
        defer { window.close() }

        // 締め切りが無い（null）ノードは走らない。過ぎた項目（1 秒。NFC の「が」と NFD の「か + U+3099」は別の項目）だけが 1 回ずつ走り、まだの項目（9 秒）・登録の無い type は走らない。
        try await settle(on: "0/2/0", seen)
        // 締め切りを過ぎた値にすると走る。
        trigger.value?.fire("onA")
        try await settle(on: "1/2/0", seen)
        // 締め切りに関係のない描き直しでは、同じ締め切りでもう走らない。
        trigger.value?.fire("onB")
        try await settle(on: "1/2/0", seen)
        // 隠して出し直しても（出たときの判定）、同じ締め切りでもう走らない（印は画面が持つ）。
        trigger.value?.fire("onHide")
        try await Task.sleep(for: .milliseconds(100))
        trigger.value?.fire("onShow")
        try await settle(on: "1/2/0", seen)
        // まだの締め切りでは走らない。ちょうど env.now と同じ時刻（日時の文字列）に変えても、さっき走ったときと同じ env.now の間は走らない。
        trigger.value?.fire("onC")
        try await settle(on: "1/2/0", seen)
        trigger.value?.fire("onD")
        try await settle(on: "1/2/0", seen)
        // env.now が進むと、待っていた締め切り（5 秒）と、達した項目（9 秒）が 1 回ずつ走る（済んだ項目はもう走らない）。さらに進めても増えない。
        holder.env = .object(["now": .number(9000)])
        try await settle(on: "2/3/0", seen)
        holder.env = .object(["now": .number(60000)])
        try await settle(on: "2/3/0", seen)
        // パネルの締め切り（7 秒）は過ぎているが、閉じている間は走らない。開いたら 1 回走り、閉じて開き直してももう走らない。
        trigger.value?.fire("onOpen")
        try await settle(on: "2/3/1", seen)
        trigger.value?.fire("onClose")
        try await Task.sleep(for: .milliseconds(300))
        trigger.value?.fire("onOpen")
        try await settle(on: "2/3/1", seen)
        #endif
    }

    /// 出したまま項目の中身と締め切りが一緒に変わったら、`onExpire` は変わった後の項目で走る（前の描画の `item` を渡さない）。
    func testFiresWithTheCurrentItem() async throws {
        #if os(macOS)
        let document = try JsonUIDocument.parse(#"""
        {"state":{"rows":[{"id":"❤️","t":9000,"name":"前"}],"got":"なし"},"body":{"type":"column","children":[
          {"type":"list","props":{"items":"${state.rows}","key":"id","height":80},
           "template":{"type":"text","expiresAt":"${item.t}","onExpire":{"type":"setState","path":"got","value":"${item.name}"},
            "props":{"text":"${item.name}"}}},
          {"type":"probe","props":{"label":"${state.got}"}},
          {"type":"trigger","onA":{"type":"setState","path":"rows","value":[{"id":"❤️","t":1000,"name":"か\u3099"}]}}
        ]}}
        """#)
        let seen = Box<[String]>([])
        let trigger = Box<JsonUICustomNode?>(nil)
        var components = JsonUIComponents()
        components.register("probe") { node in
            seen.value.append(node.props.string("label") ?? "nil")
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        components.register("trigger") { node in
            trigger.value = node
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        let holder = EnvHolder(.object(["now": .number(5000)]))
        let hosting = NSHostingView(rootView: Host(document: document, components: components, holder: holder))
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 480), styleMask: [.titled], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = hosting
        window.orderFront(nil)
        defer { window.close() }

        try await settle(on: "なし", seen)
        trigger.value?.fire("onA")
        try await settle(on: "か\u{3099}", seen)
        #endif
    }

    /// 最後に描いた見出しが `expected` になり、少し待っても変わらない（余分に走らない）ことを確かめる。2 秒で時間切れにする。
    private func settle(on expected: String, _ seen: Box<[String]>) async throws {
        let deadline = ContinuousClock.now + .seconds(2)
        while seen.value.last != expected {
            if ContinuousClock.now > deadline {
                XCTFail("timed out waiting for \(expected); seen \(seen.value)")
                return
            }
            try await Task.sleep(for: .milliseconds(10))
        }
        try await Task.sleep(for: .milliseconds(200))
        XCTAssertEqual(seen.value.last, expected)
    }
}
#endif
