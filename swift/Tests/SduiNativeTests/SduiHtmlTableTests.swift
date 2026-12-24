#if canImport(SwiftUI)
import SwiftUI
import XCTest
@testable import SduiNative
@testable import SduiNativeCore

/// `html` の表（仕様 13.7.1 節）の大きさ。幅・高さの決め方は共有の表 `schema/samples/table/html-layout.json`。Compose の `SduiHtmlTableViewTest` と同じ画面。
@MainActor
final class SduiHtmlTableTests: XCTestCase {
    /// 幅 300 の列に置いた `html` の大きさ。
    private func size(_ html: String, sideways: Bool = false) throws -> CGSize {
        let node = #"{"type":"html","id":"t","props":{"text":"\#(html)"}}"#
        let child = sideways ? #"{"type":"scroll","props":{"axis":"horizontal"},"children":[\#(node)]}"# : node
        let document = try SduiDocument.parse(#"{"body":{"type":"column","children":[\#(child)]}}"#)
        XCTAssertEqual(document.issues, [])
        let recorder = SduiFrameRecorder()
        let renderer = ImageRenderer(
            content: SduiView(document: document).environment(\.sduiFrameRecorder, recorder).frame(width: 300, height: 800)
        )
        XCTAssertNotNil(renderer.cgImage)
        return try XCTUnwrap(recorder.frames["t"]).size
    }

    /// 1 行の文字の高さ。
    private func line() throws -> CGFloat { try size("<p>あ</p>").height }

    func testRowsAddTheirPadding() throws {
        let line = try line()
        XCTAssertEqual(try size("<table><tr><td>あ<td>い<tr><td>う<td>え</table>").height, (line + 16) * 2, accuracy: 1)
        // 1〜2 行目にまたがる 3 行の文字は、足りない分を 2 つの行に分ける。
        let merged = try size("<table><tr><td rowspan=2>あ<br>あ<br>あ<br>あ<td>い<tr><td>え</table>").height
        XCTAssertEqual(merged, max(line * 4 + 16, (line + 16) * 2), accuracy: 2)
    }

    /// 折り返せば読める表は幅に収めて折り返し、列が多すぎる表は折り返さずに横へ送る。
    func testOnlyATableWithTooManyColumnsScrolls() throws {
        let line = try line()
        let cell = "<td>長い文の入った列"
        let wide = try size("<table><tr>" + String(repeating: cell, count: 5) + "</table>")
        XCTAssertEqual(wide.height, line + 16, accuracy: 1)
        XCTAssertLessThanOrEqual(wide.width, 300.5)
        let fitted = try size("<table><tr>" + String(repeating: cell, count: 3) + "</table>")
        XCTAssertGreaterThan(fitted.height, line * 1.5 + 16)
        XCTAssertLessThanOrEqual(fitted.width, 300.5)
    }

    func testATableInsideASidewaysScrollIsOneLine() throws {
        XCTAssertEqual(try size("<table><tr><td>あ<td>い</table>", sideways: true).height, try line() + 16, accuracy: 1)
    }
}
#endif
