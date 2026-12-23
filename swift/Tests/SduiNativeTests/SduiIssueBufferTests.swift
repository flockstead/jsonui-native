#if canImport(SwiftUI)
import XCTest
@testable import SduiNative
import SduiNativeCore

/// 報告の重複よけは、覚える数に上限がある。Compose の `SduiIssueBufferTest` と同じ確かめ。
final class SduiIssueBufferTests: XCTestCase {
    private func issue(_ message: String) -> SduiIssue {
        SduiIssue(.invalidProp, at: "body.props.text", message)
    }

    func testSameIssueIsNewOnlyOnce() {
        let buffer = SduiIssueBuffer(limit: 3)
        XCTAssertTrue(buffer.insert(issue("a")))
        XCTAssertFalse(buffer.insert(issue("a")))
        XCTAssertTrue(buffer.insert(issue("b")))
        // 場所が違えば別の報告。
        XCTAssertTrue(buffer.insert(SduiIssue(.invalidProp, at: "body.props.color", "a")))
    }

    /// 最近の limit 種類は必ず覚えている（limit - 1・limit・limit + 1 種類を入れた後）。
    func testRemembersTheMostRecentKinds() {
        for total in [2, 3, 4] {
            let buffer = SduiIssueBuffer(limit: 3)
            for i in 0..<total { XCTAssertTrue(buffer.insert(issue("\(i)")), "\(total) 種類の \(i)") }
            for i in max(0, total - 3)..<total { XCTAssertFalse(buffer.insert(issue("\(i)")), "\(total) 種類の \(i)") }
        }
    }

    /// 毎回違う報告が来続けても数が増え続けず、来続けている報告は忘れない（もう一度報告しない）。
    func testStaysBoundedAndKeepsRepeatedIssues() {
        let buffer = SduiIssueBuffer()
        XCTAssertTrue(buffer.insert(issue("いつも")))
        for i in 0..<10 * SduiIssueBuffer.limit {
            XCTAssertTrue(buffer.insert(issue("時刻 \(i)")))
            XCTAssertFalse(buffer.insert(issue("いつも")))
            XCTAssertLessThan(buffer.count, 2 * SduiIssueBuffer.limit)
        }
        // 古いものは忘れている。
        XCTAssertTrue(buffer.insert(issue("時刻 0")))
    }
}
#endif
