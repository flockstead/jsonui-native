import Foundation
import XCTest
@testable import JsonUICore

/// 部品の展開の上限（仕様 1.6 節）は、展開の回数（1000）と作るノードの数（10000）を数えるが、ノード 1 つの `props` の大きさは
/// 数えない。中身のノードの `props` が大きい部品を上限の内側で何度も使っても、パースは文書の大きさに見合う時間で終える
/// （`LargeDocumentTests` の約 1.1 MB の画面と同じ 10 秒の緩い目安。Kotlin の `ComponentAmplificationTest` と同じ文書）。
final class ComponentAmplificationTests: XCTestCase {
    /// `c0` の中身は `text` 1 つで、`props.text` に `${state.a}` を 4000 個並べる（約 40 KB）。`c1` は `c0` を、`c2` は `c1` を
    /// 10 個ずつ並べ、`body` は `c2` を 9 個並べる（展開は 999 回、そのうち `c0` が 900 回。どの上限の内側）。
    static func documentText() -> String {
        let text = String(repeating: "${state.a}", count: 4000)
        func uses(_ name: String, _ count: Int) -> String {
            "[" + Array(repeating: #"{"type":"@component/\#(name)"}"#, count: count).joined(separator: ",") + "]"
        }
        return #"{"state":{"a":"が"},"components":{"#
            + #""c0":{"body":{"type":"text","props":{"text":"\#(text)"}}},"#
            + #""c1":{"body":{"type":"column","children":\#(uses("c0", 10))}},"#
            + #""c2":{"body":{"type":"column","children":\#(uses("c1", 10))}}"#
            + #"},"body":{"type":"column","children":\#(uses("c2", 9))}}"#
    }

    func testLargePropsInAComponentDoNotMultiplyParseTime() throws {
        let text = Self.documentText()
        XCTAssertLessThan(text.utf8.count, 50_000)
        let clock = ContinuousClock()
        let start = clock.now
        let document = try JsonUIDocument.parse(Data(text.utf8))
        let duration = start.duration(to: clock.now)
        let elapsed = Double(duration.components.seconds) + Double(duration.components.attoseconds) / 1e18
        XCTAssertEqual(document.issues, [])
        XCTAssertEqual(document.body.children.count, 9)
        XCTAssertEqual(document.body.children.first?.children.first?.children.first?.type, "text")
        XCTAssertLessThan(elapsed, 10, "parse of \(text.utf8.count) bytes")
    }

    /// 同じ部品を 2 回使っても、2 回目の中身の式の場所は 2 回目の使う所（仕様 1.6 節「展開したノードの場所は使う所の場所」）。
    /// 長い文字列の構文解析を使い回しても、場所はノードごとに付ける。
    func testSecondUseOfAComponentKeepsItsOwnLocation() throws {
        let text = String(repeating: "${state.a}", count: 100)
        let json = try JsonValue.parse(Data((#"{"components":{"c":{"body":{"type":"text","props":{"text":"\#(text)"}}}},"#
            + #""body":{"type":"column","children":[{"type":"@component/c"},{"type":"@component/c"}]}}"#).utf8))
        let document = try JsonUIDocument.parse(json)
        func location(_ node: JsonUINode?) -> String? {
            guard case let .object(fields)? = node?.propsBinding, case let .template(_, location)? = fields.exactValue(forKey: "text") else { return nil }
            return location
        }
        XCTAssertEqual(location(document.body.children.first), "body.children.0.props.text")
        XCTAssertEqual(location(document.body.children.last), "body.children.1.props.text")
    }
}
