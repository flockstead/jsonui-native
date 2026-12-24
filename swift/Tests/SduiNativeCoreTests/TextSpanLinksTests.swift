import XCTest
@testable import SduiNativeCore

/// 読み上げの操作の一覧に載せるリンク（``SduiTextSpan/links(in:)``）。iOS だけのもの（Compose はリンクを別の要素のまま残す）。
final class TextSpanLinksTests: XCTestCase {
    private func links(_ spans: [(String, JsonValue?)]) -> [String] {
        SduiTextSpan.links(in: spans.map { SduiTextSpan(text: $0.0, link: $0.1) }).map { "\($0.name)=\($0.value.stringValue ?? "?")" }
    }

    func testLinksKeepTheOrderAndJoinNeighbours() {
        XCTAssertEqual(links([]), [])
        XCTAssertEqual(links([("続けると", nil)]), [])
        XCTAssertEqual(links([("利用規約", .string("terms")), (" と ", nil), ("方針 ❤️", .string("privacy"))]), ["利用規約=terms", "方針 ❤️=privacy"])
        XCTAssertEqual(links([("太字", .string("a")), (" の続き", .string("a"))]), ["太字 の続き=a"])
        XCTAssertEqual(links([("前", .string("a")), ("後", .string("b"))]), ["前=a", "後=b"])
        // 値は NFC と NFD を分けて比べる。
        XCTAssertEqual(links([("1", .string("が")), ("2", .string("か\u{3099}"))]).count, 2)
        // 間に文字があれば、同じ値でも別のリンク。
        XCTAssertEqual(links([("1", .string("a")), ("、", nil), ("2", .string("a"))]), ["1=a", "2=a"])
    }

    func testBlankLinksAreDropped() {
        XCTAssertEqual(links([("", .string("a")), ("、", nil), (" \u{3000}\n", .string("b"))]), [])
        XCTAssertEqual(links([(" ", .string("a")), ("か\u{3099}", .string("a"))]), [" か\u{3099}=a"])
    }
}
