import Foundation
import XCTest
@testable import SduiNativeCore

/// markdown の解析が、上限までの敵対的な入力でも長さにほぼ比例する時間で終わること（Kotlin の `MarkdownTest` と同じ入力）。
final class MarkdownTests: XCTestCase {
    func testAdversarialInputsFinishQuickly() {
        let cap = SduiMarkdown.maxLength
        let ticks = (1...141).reversed().map { String(repeating: "`", count: $0) }.joined(separator: " ")
        let inputs: [(String, String)] = [
            ("brackets then backtick runs", String(repeating: "[", count: cap - ticks.count) + ticks),
            ("open brackets", String(repeating: "[", count: cap)),
            ("unclosed links", String(repeating: "[a](", count: cap / 4)),
            ("intraword underscores", String(repeating: "a_", count: cap / 2)),
            ("unclosed stars", String(repeating: "**a ", count: cap / 4)),
            ("backticks", String(repeating: "`", count: cap)),
            ("angle brackets", String(repeating: "<a", count: cap / 2)),
            ("list items", String(repeating: "- a\n", count: cap / 4)),
            ("fences", String(repeating: "```\n", count: cap / 4)),
        ]
        for (name, text) in inputs {
            let started = Date()
            _ = SduiMarkdown.parse(text, linkColor: nil, codeBackground: nil)
            let elapsed = Date().timeIntervalSince(started)
            XCTAssertLessThan(elapsed, 2, "\(name): \(elapsed) s")
        }
    }
}
