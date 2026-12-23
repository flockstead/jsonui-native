import JsonUI
import SwiftUI
import UIKit
import XCTest

/// 縦の `scroll` の中でも、間か自分に高さの数（`height`・`aspectRatio`）があれば、中の縦の `scroll`・`list` は上限のある枠の中で
/// 自分でスクロールする（仕様 13 節。Compose は測る制約に上限があればスクロールする）。前の iOS は外側の `scroll` が並べている向きを
/// 固定の大きさでも外さず、中の `scroll` が中身の高さまで伸びて（枠の外は切れて）スクロールせず、`list` は項目を全部並べていた。
/// Compose の同じ確かめは `JsonUINestedScrollTest`。
@MainActor
final class NestedScrollTests: XCTestCase {
    /// 高さ 240 の `column` の中の `scroll`（高さ `fill`）は 240 の枠でスクロールする（部品カタログの「上に重ねたヘッダー」の形）。
    func testScrollInsideFixedHeightColumnScrolls() throws {
        let frames = try layout(inner: """
        {"type": "column", "props": {"width": "fill", "height": 240}, "children": [
          {"type": "scroll", "id": "inner", "props": {"width": "fill", "height": "fill"}, "children": [\(Self.tallChildren)]}
        ]}
        """)
        let inner = try XCTUnwrap(frames.first { $0.id == "inner" })
        XCTAssertEqual(inner.bounds.height, 240, accuracy: 1, "中の scroll が枠の高さでなく中身の高さになった")
    }

    /// 自分に `height` を書いた `scroll` も同じ。
    func testScrollWithFixedHeightScrolls() throws {
        let frames = try layout(inner: """
        {"type": "scroll", "id": "inner", "props": {"width": "fill", "height": 200}, "children": [\(Self.tallChildren)]}
        """)
        let inner = try XCTUnwrap(frames.first { $0.id == "inner" })
        XCTAssertEqual(inner.bounds.height, 200, accuracy: 1)
        // 自分でスクロールするので、枠の下の子は枠の外（中身の 2 つ目の 100 の子の上端は、枠の上端から 100 下）。
        let second = try XCTUnwrap(frames.first { $0.id == "c1" })
        XCTAssertEqual(second.bounds.minY - inner.bounds.minY, 100, accuracy: 1)
    }

    /// 高さを書いた縦の `list` は見えている所の項目だけを描く（自分でスクロールする）。高さの無い `list` は項目を全部並べる（外の scroll が動く）。
    func testListWithFixedHeightIsLazy() throws {
        let items = (0..<40).map { #"{"id": "i\#($0)"}"# }.joined(separator: ",")
        func list(_ height: String) -> String {
            """
            {"type": "list", "props": {"items": [\(items)], "key": "${item.id}", "width": "fill"\(height)},
             "template": {"type": "column", "props": {"width": "fill", "height": 60, "background": "#DDDDDD"}}}
            """
        }
        let sized = try layout(inner: list(#", "height": 200"#)).filter { $0.location.hasSuffix(".template") }
        XCTAssertGreaterThan(sized.count, 0)
        XCTAssertLessThan(sized.count, 40, "高さ 200 の list が項目を全部並べた（自分でスクロールしていない）")
        let unsized = try layout(inner: list("")).filter { $0.location.hasSuffix(".template") }
        XCTAssertEqual(unsized.count, 40, "高さの無い list は外の scroll の中で項目を全部並べる")
    }

    /// 自分でスクロールする縦の `list` の行の中の縦の `scroll` は、自分ではスクロールせずに中身の高さで並べる（Compose の LazyColumn の
    /// 項目の中と同じ。行の高さは中身が決める）。前の iOS は行の中で ScrollView にしていた。
    func testScrollInsideAListRowLaysOutFlat() throws {
        let frames = try render(body: """
        {"type": "list", "props": {"items": [{"id": "a"}], "key": "${item.id}", "width": "fill", "height": "fill"},
         "template": {"type": "scroll", "id": "inner", "children": [\(Self.tallChildren)]}}
        """)
        let inner = try XCTUnwrap(frames.first { $0.id == "inner" })
        XCTAssertEqual(inner.bounds.height, 800, accuracy: 1, "list の行の中の scroll が中身の高さでない")
    }

    /// 高さ 100 の子を 8 つ（合わせて 800）。
    private static let tallChildren = (0..<8).map {
        ##"{"type": "column", "id": "c\##($0)", "props": {"width": "fill", "height": 100, "background": "#EEEEEE"}}"##
    }.joined(separator: ",")

    /// 縦の `scroll` の中に [inner] を置いて描き、ノードの配置を返す。
    private func layout(inner: String) throws -> [JsonUILayoutRecorder.Frame] {
        try render(body: """
        {"type": "scroll", "props": {"width": "fill", "height": "fill"}, "children": [
          {"type": "column", "props": {"width": "fill", "spacing": 16}, "children": [
            {"type": "text", "props": {"text": "上"}},
            \(inner),
            {"type": "text", "props": {"text": "下"}}
          ]}
        ]}
        """)
    }

    /// [body] を画面のルートにして描き、ノードの配置を返す。
    private func render(body: String) throws -> [JsonUILayoutRecorder.Frame] {
        let json = #"{"version": 1, "body": "# + body + "}"
        let document = try JsonUIDocument.parse(Data(json.utf8))
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let recorder = JsonUILayoutRecorder()
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: JsonUIView(document: document).jsonUILayoutRecording(recorder))
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        RunLoop.main.run(until: Date().addingTimeInterval(0.5))
        return recorder.frames
    }
}
