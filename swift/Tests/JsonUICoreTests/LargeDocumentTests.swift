import Foundation
import XCTest
@testable import JsonUICore

/// 大きな画面のパース・評価の時間（#18）。Kotlin の `LargeDocumentTest` と同じ文書・同じ段。
///
/// 時間の上限は、ひどい後退（項目ごとに文書全体を作り直すなど）だけを落とす緩い目安。使い回しは時間でなく、
/// 描き直しで同じ配列が返ることで確かめる。速さの目安は環境変数 `JSONUI_BENCH` を設定して各段の時間を出して見る。
final class LargeDocumentTests: XCTestCase {
    /// 行のノードの数と、`state.items` の項目の数（`list` の項目の上限ちょうど）。
    static let rows = 2_000
    static let items = JsonUIComponent.List.maxItems

    /// 2000 行（`row` の中に `text` と `button`）と、10000 項目の `list` の画面。文字に日本語・絵文字・結合文字を入れる。
    static func documentText() -> String {
        var text = #"{"version":1,"state":{"count":3,"items":["#
        for i in 0..<items {
            if i > 0 { text += "," }
            text += #"{"id":\#(i),"name":"商品 \#(i) が ❤️","price":\#(i * 10)}"#
        }
        text += #"]},"body":{"type":"column","props":{"spacing":4,"padding":16},"children":["#
        for i in 0..<rows {
            text += #"{"type":"row","props":{"spacing":8,"padding":4},"children":["#
            text += #"{"type":"text","props":{"text":"行 \#(i): ${state.count} 件","fontSize":14}},"#
            text += #"{"type":"button","props":{"title":"＋ ${state.count}"},"onTap":{"type":"setState","path":"count","value":"${state.count + 1}"}}"#
            text += "]},"
        }
        text += #"{"type":"list","props":{"items":"${state.items}","key":"id","spacing":8},"#
        text += #""template":{"type":"text","props":{"text":"${item.name} ¥${item.price}"}}}"#
        text += "]}}"
        return text
    }

    func testLargeDocumentParsesAndResolvesInTime() throws {
        let text = Self.documentText()
        var timings: [(String, Double)] = []
        func measure<T>(_ name: String, limit: Double, _ body: () throws -> T) rethrows -> T {
            let clock = ContinuousClock()
            let start = clock.now
            let result = try body()
            let duration = start.duration(to: clock.now)
            let elapsed = Double(duration.components.seconds) + Double(duration.components.attoseconds) / 1e18
            timings.append((name, elapsed))
            XCTAssertLessThan(elapsed, limit, name)
            return result
        }

        let document = try measure("parse", limit: 10) { try JsonUIDocument.parse(Data(text.utf8)) }
        XCTAssertEqual(document.issues, [])
        let scope = JsonUIScope(values: ["state": document.state])
        let cache = JsonUIListEntryCache()
        let collector = IssueCollector()
        let report = collector.report
        var listEntries: [JsonUIListEntry] = []
        var templateCount = 0

        /// 描くときと同じ順に、`visible`・`props` を評価して、コンポーネント・スタイルを読む。
        func walk(_ node: JsonUINode, _ location: String, scope: JsonUIScope, templates: Bool) {
            _ = node.visible?.evaluate(in: scope, report: report)
            let props = node.propsBinding.evaluate(in: scope, report: report).objectValue ?? [:]
            let at = "\(location).props"
            let component = JsonUIComponent.resolve(
                type: node.type, props: props, location: at, report: report,
                entrySlot: cache.slot(type: node.type, location: location, itemKeys: [])
            )
            _ = JsonUIStyle.resolve(props, location: at, report: report)
            _ = JsonUITextStyle.resolve(props, location: at, report: report)
            for (i, child) in node.children.enumerated() { walk(child, "\(location).children.\(i)", scope: scope, templates: templates) }
            if case let .list(list) = component, let template = node.slots["template"] {
                listEntries = list.entries
                guard templates else { return }
                for entry in list.entries {
                    walk(template, "\(location).template", scope: scope.adding(entry.locals), templates: false)
                    templateCount += 1
                }
            }
        }

        measure("resolve (all list items)", limit: 20) { walk(document.body, "body", scope: scope, templates: true) }
        XCTAssertEqual(collector.issues, [])
        XCTAssertEqual(listEntries.count, Self.items)
        XCTAssertEqual(listEntries.first?.key, "k:0")
        XCTAssertEqual(templateCount, Self.items)
        // 描き直し: `list` の項目は使い回す（同じ Store の値なので記憶域の比較で終わる）。
        let first = listEntries
        measure("re-resolve (list reused)", limit: 10) { walk(document.body, "body", scope: scope, templates: false) }
        // 作り直していない（同じ配列の記憶域）。
        XCTAssertTrue(listEntries.withUnsafeBufferPointer { a in first.withUnsafeBufferPointer { a.baseAddress == $0.baseAddress } })
        XCTAssertEqual(collector.issues, [])

        if ProcessInfo.processInfo.environment["JSONUI_BENCH"] != nil {
            print("JsonUI large document (\(text.utf8.count) bytes, \(Self.rows) rows, \(Self.items) items):")
            for (name, seconds) in timings { print("  \(name): \(String(format: "%.1f", seconds * 1000)) ms") }
        }
    }
}
