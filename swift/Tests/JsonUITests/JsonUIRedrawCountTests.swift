#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import JsonUI
@testable import JsonUICore

/// 1 回の操作で評価し直す部品の数を数える（#18。Compose の `JsonUIRedrawCountTest` と同じ画面・同じ操作）。
///
/// 56 個の部品がある画面で、`state` の 1 つのキー・画面の `data` の 1 つ・ノードの `data` の 1 つ・アプリが渡す `env` の 1 つを
/// 変えたときに、それを読む部品だけを評価し直すことを確かめ、数を出す（`redraw-count` の行）。
@MainActor
final class JsonUIRedrawCountTests: XCTestCase {
    // 不変条件: テストと描画（どちらもメインアクター）からだけ触る。
    private final class Box<Value>: @unchecked Sendable {
        var value: Value
        init(_ value: Value) { self.value = value }
    }

    func testOneChangeRedrawsOnlyItsReaders() async throws {
        #if os(macOS)
        let document = try JsonUIDocument.parse(JsonUIRedrawCountScreen.json)
        let seen = Box<[String]>([])
        let triggers = Box<[String: JsonUICustomNode]>([:])
        var components = JsonUIComponents()
        components.register("probe") { node in
            seen.value.append(node.props.string("label") ?? "nil")
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        components.register("trigger") { node in
            if let id = node.props.string("id") { triggers.value[id] = node }
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        let locale = EnvBox()
        let hosting = NSHostingView(rootView: EnvHost(document: document, box: locale).jsonUIComponents(components).jsonUIDataFetcher(CountingFetcher()))
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 2000), styleMask: [.titled], backing: .buffered, defer: false)
        // close() で窓を解放させない（ARC が持つ窓を二重に解放して落ちる）。
        window.isReleasedWhenClosed = false
        window.contentView = hosting
        window.orderFront(nil)
        defer { window.close() }
        try await waitUntil({
            triggers.value.count == 3 && seen.value.contains("feed: feed 1❤️") && seen.value.contains("詳細: detail 1❤️")
                && seen.value.contains("項目: \(JsonUIRedrawCountScreen.items[0]) 1❤️")
        }, "triggers=\(triggers.value.keys.sorted()) seen=\(seen.value.filter { !$0.hasPrefix("固定") }.suffix(30))")
        // 出たときの描き直し・取得が済むのを待つ。
        try await Task.sleep(for: .milliseconds(300))

        /// `action` の間に評価した部品を、ラベルの頭（`固定`・`a`・`b`・`feed`・`項目`・`詳細`・`環境`）ごとに数える。
        func count(_ name: String, _ action: () -> Void, until done: @escaping @MainActor () -> Bool) async throws -> [String: Int] {
            let start = seen.value.count
            action()
            try await waitUntil(done)
            try await Task.sleep(for: .milliseconds(200))
            let counts = JsonUIRedrawCountScreen.group(seen.value[start...])
            print("redraw-count \(name): \(counts.values.reduce(0, +))/\(JsonUIRedrawCountScreen.total) \(counts.sorted { $0.key < $1.key })")
            return counts
        }

        let b = try await count("state.b", { triggers.value["b"]?.fire("onTap") }, until: { seen.value.contains("b: 1") })
        XCTAssertEqual(Set(b.keys), ["b"])
        let feed = try await count("data.feed", { triggers.value["feed"]?.fire("onTap") }, until: { seen.value.contains("feed: feed 2❤️") })
        XCTAssertEqual(Set(feed.keys), ["feed"])
        let detail = try await count("nodeData.detail", { triggers.value["detail"]?.fire("onTap") }, until: { seen.value.contains("詳細: detail 2❤️") })
        XCTAssertEqual(Set(detail.keys), ["詳細"])
        // アプリが env を変えても、変わったキー（locale）を読む部品だけを評価し直す（ほかのキー・state・data を読む部品は描き直さない）。
        let env = try await count("env.locale", { locale.locale = "en" }, until: { seen.value.contains("環境: en") })
        XCTAssertEqual(Set(env.keys), ["環境"])
        #endif
    }

    /// 条件が満たされるまで待つ。2 秒で時間切れにする（待ち続けるテストは壊れた実装で止まるだけになる）。
    private func waitUntil(_ condition: @MainActor () -> Bool, _ detail: @autoclosure @MainActor () -> String = "") async throws {
        let deadline = ContinuousClock.now + .seconds(2)
        while !condition() {
            if ContinuousClock.now > deadline {
                XCTFail("timed out \(detail())")
                return
            }
            try await Task.sleep(for: .milliseconds(10))
        }
    }
}

@MainActor
private final class EnvBox: ObservableObject {
    @Published var locale = "ja"
}

private struct EnvHost: View {
    let document: JsonUIDocument
    @ObservedObject var box: EnvBox
    var body: some View {
        JsonUIView(document: document, env: ["locale": .string(box.locale)])
    }
}

/// 数える画面（Compose の `JsonUIRedrawCountTest` と同じ JSON）。部品は `probe`（ラベルを記録する）と `trigger`（押すと `onTap`）。
enum JsonUIRedrawCountScreen {
    /// 何も読まない部品の数。
    static let fixed = 40
    /// `list` の項目（全角・NFD・異体字セレクタ付きの絵文字を混ぜる）。
    static let items = ["りんご", "か\u{3099}き", "❤️", "ｍｉｋａｎ", "🍎", "梨"]
    /// 部品（probe）の数。
    /// `env.locale` を読む部品の数。
    static let envReaders = 2
    static var total: Int { fixed + 5 + 1 + 1 + items.count + 1 + envReaders }

    static var json: String {
        var children: [String] = []
        // 押す部品と遅延描画の list を先に置く（Compose の小さな窓でも画面の中に入るように）。
        children.append(#"{"type":"trigger","props":{"id":"b"},"onTap":[{"type":"setState","path":"b","value":"${state.b + 1}"}]}"#)
        children.append(#"{"type":"trigger","props":{"id":"feed"},"onTap":[{"type":"reload","source":"feed"}]}"#)
        let list = items.map { #"{"id":"\#($0)"}"# }.joined(separator: ",")
        children.append(
            #"{"type":"list","props":{"items":[\#(list)],"key":"id","height":300},"#
                + #""template":{"type":"column","data":{"x":{"request":{"path":"${item.id}"}}},"#
                + #""children":[{"type":"probe","props":{"label":"項目: ${data.x.value}"}}]}}"#
        )
        children.append(
            // ノードの data の名前は、そのノードの中からだけ引ける（押す部品も中に置く）。
            #"{"type":"column","data":{"detail":{"request":{"path":"detail"}}},"children":[{"type":"probe","props":{"label":"詳細: ${data.detail.value}"}},"#
                + #"{"type":"trigger","props":{"id":"detail"},"onTap":[{"type":"reload","source":"detail"}]}]}"#
        )
        children.append(#"{"type":"probe","props":{"label":"feed: ${data.feed.value}"}}"#)
        children.append(#"{"type":"probe","props":{"label":"b: ${state.b}"}}"#)
        for i in 0..<fixed { children.append(#"{"type":"probe","props":{"label":"固定 \#(i)"}}"#) }
        for _ in 0..<5 { children.append(#"{"type":"probe","props":{"label":"a: ${state.a}"}}"#) }
        for _ in 0..<envReaders { children.append(#"{"type":"probe","props":{"label":"環境: ${env.locale}"}}"#) }
        return #"{"state":{"a":"か","b":0},"data":{"feed":{"request":{"path":"feed"}}},"body":{"type":"column","children":["#
            + children.joined(separator: ",") + "]}}"
    }

    /// ラベルの頭（最初の空白か `:` まで）ごとの数。
    static func group(_ labels: ArraySlice<String>) -> [String: Int] {
        var counts: [String: Int] = [:]
        for label in labels {
            let head = label.prefix { $0 != " " && $0 != ":" }
            counts[String(head), default: 0] += 1
        }
        return counts
    }
}

/// `request.path` ごとに数え、`<path> <回数>❤️` を返す取得。
private final class CountingFetcher: JsonUIDataFetcher, @unchecked Sendable {
    // 不変条件: `counts` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private var counts: [String: Int] = [:]

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        let path = request["path"]?.stringValue ?? "?"
        let n = lock.withLock { () -> Int in
            counts[path, default: 0] += 1
            return counts[path] ?? 0
        }
        return .string("\(path) \(n)❤️")
    }
}
#endif
