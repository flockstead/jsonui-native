#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import SduiNative
@testable import SduiNativeCore

/// `scrollTo` の `align: center`（仕様 9 節）。描いた項目の枠の真ん中が、並びの枠の真ん中に来ることを確かめる。Compose の
/// `SduiScrollToTest` の center… と同じ形。
@MainActor
final class SduiScrollCenterTests: XCTestCase {
    func testScrollCentersTheChild() async throws {
        try await assertCentered(scroll(axis: "vertical"), key: "r9")
    }

    func testHorizontalScrollCentersTheChild() async throws {
        try await assertCentered(scroll(axis: "horizontal"), key: "r9", horizontal: true)
    }

    /// 貼り付く子のある `scroll`（遅延で描く）でも、見出しの高さを見ずに枠の真ん中に合わせる。
    func testStickyScrollCentersTheChild() async throws {
        try await assertCentered(scroll(axis: "vertical", sticky: true), key: "r9")
    }

    /// 貼り付いている見出しそのものを指しても、本来の位置を真ん中に合わせる（いちばん下まで動かして貼り付かせてから指す）。
    func testStickyScrollCentersThePinnedHeader() async throws {
        try await assertCentered(
            scroll(axis: "vertical", sticky: true, header: 9), key: "r9",
            first: #"{"type":"scrollTo","target":"s","to":"bottom","animated":false},"#
        )
    }

    func testListCentersTheItem() async throws {
        try await assertCentered(collection("list", axis: "vertical"), key: "r9")
    }

    func testHorizontalListCentersTheItem() async throws {
        try await assertCentered(collection("list", axis: "horizontal"), key: "r9", horizontal: true)
    }

    /// 高さ・幅 60 の子を 20 個並べた、id が s の `scroll`。
    private func scroll(axis: String, sticky: Bool = false, header: Int = 2) -> String {
        let rows = (0 ..< 20).map { i in
            #"{"type":"probe","id":"r\#(i)"\#(sticky && i == header ? #","sticky":true"# : ""),"props":{"name":"r\#(i)","width":60,"height":60}}"#
        }
        return #"{"type":"scroll","id":"s","props":{"axis":"\#(axis)","width":"fill","height":"fill"},"children":[\#(rows.joined(separator: ","))]}"#
    }

    /// 高さ・幅 60 の項目を 20 個並べた、id が s の `list`（余白 20。真ん中は余白を中身の一部とみなして決める）。
    private func collection(_ type: String, axis: String) -> String {
        let items = (0 ..< 20).map { #"{"id":"r\#($0)"}"# }.joined(separator: ",")
        return #"{"type":"\#(type)","id":"s","props":{"items":[\#(items)],"key":"id","axis":"\#(axis)","padding":20,"width":"fill","height":"fill"},"#
            + #""template":{"type":"probe","props":{"name":"${item.id}","width":60,"height":60}}}"#
    }

    /// 320×300 の画面いっぱいに [content] を描き、[key] を真ん中へ動かす。
    private func assertCentered(_ content: String, key: String, horizontal: Bool = false, first: String = "", line: UInt = #line) async throws {
        #if os(macOS)
        let document = try SduiDocument.parse(
            #"{"body":{"type":"column","props":{"width":"fill","height":"fill"},"onAppear":["#
                + first + #"{"type":"scrollTo","target":"s","key":"\#(key)","align":"center","animated":false}],"children":[\#(content)]}}"#
        )
        XCTAssertEqual(document.issues.count, 0, line: line)
        let frames = Frames()
        var components = SduiComponents()
        components.register("probe") { node in
            let name = node.props.values["name"]?.stringValue ?? "?"
            return AnyView(GeometryReader { proxy in
                let frame = proxy.frame(in: .global)
                Color.clear.onAppear { frames.values[name] = frame }.onChange(of: frame) { frames.values[name] = $0 }
            })
        }
        let view = SduiView(document: document).sduiComponents(components).frame(width: 320, height: 300)
        let hosting = NSHostingView(rootView: AnyView(view))
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 300), styleMask: [.borderless], backing: .buffered, defer: false)
        // close() で窓を解放させない（ARC が持つ窓を二重に解放して落ちる）。
        window.isReleasedWhenClosed = false
        window.contentView = hosting
        window.orderFront(nil)
        defer { window.close() }

        let expected: CGFloat = horizontal ? 160 : 150
        func middle() -> CGFloat? { frames.values[key].map { horizontal ? $0.midX : $0.midY } }
        let deadline = ContinuousClock.now + .seconds(5)
        while ContinuousClock.now < deadline {
            if let now = middle(), abs(now - expected) < 1 { break }
            try await Task.sleep(for: .milliseconds(10))
        }
        // 動き終わった後もそこにいる。
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(try XCTUnwrap(middle(), line: line), expected, accuracy: 1, line: line)
        #endif
    }

    @MainActor
    private final class Frames {
        var values: [String: CGRect] = [:]
    }
}
#endif
