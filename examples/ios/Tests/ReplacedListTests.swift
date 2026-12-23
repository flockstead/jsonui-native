import JsonUI
import SwiftUI
import UIKit
import XCTest

/// 読むデータソースの 1 ページ目が別の `request` の結果に替わったら、`list`・`grid` を先頭に戻す（仕様 14.1 節。#768）。
/// 同じ `request` の取り直しでは位置を変えない。Android は `JsonUIReplacedListTest` が同じ形の JSON で見る。
/// 押す代わりに、開いたときのアクション列で 下へ → 読み直す → 並べ替える と進め、各段の後にアプリのハンドラ（`track`）が待つ間に枠を読む。
@MainActor
final class ReplacedListTests: XCTestCase {
    func testListReturnsToTheTopWhenTheRequestChanges() throws {
        try check(type: "list", extra: "")
    }

    func testGridReturnsToTheTopWhenTheRequestChanges() throws {
        try check(type: "grid", extra: #""columns": 2, "#)
    }

    private func check(type: String, extra: String) throws {
        let document = try JsonUIDocument.parse(Data("""
        {"version": 1, "state": {"sort": "新着"},
         "data": {"p": {"request": {"sort": "${state.sort}"}, "reloadOn": ["state.sort"], "initial": {"items": []}}},
         "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
           {"type": "text", "props": {"text": "見本"}, "onAppear": [
             {"type": "track", "name": "open"},
             {"type": "scrollTo", "target": "items", "to": "bottom", "animated": false},
             {"type": "track", "name": "bottom"},
             {"type": "reload", "source": "p"},
             {"type": "track", "name": "reloaded"},
             {"type": "setState", "path": "sort", "value": "安い順"},
             {"type": "track", "name": "sorted"}
           ]},
           {"id": "items", "type": "\(type)", "props": {\(extra)"items": "${data.p.value.items}", "key": "id", "width": "fill", "height": "fill"},
            "template": {"type": "probe", "props": {"text": "${item.name}", "height": 60}}}
         ]}}
        """.utf8))
        let frames = FrameRecorder()
        let handler = StepRecorder()
        var components = JsonUIComponents()
        components.register("probe") { node in
            let name = node.props.string("text") ?? ""
            return AnyView(GeometryReader { proxy in
                Color.clear.onAppear { frames.frames[name] = proxy.frame(in: .global) }
                    .onChange(of: proxy.frame(in: .global)) { frames.frames[name] = $0 }
                    .onDisappear { frames.frames[name] = nil }
            })
        }
        let view = JsonUIView(document: document)
            .jsonUIActionHandler(handler)
            .jsonUIComponents(components)
            .jsonUIDataFetcher(SortFetcher())
        try render(view: view) { window in
            let visible = { (name: String) -> Bool in
                frames.frames[name].map { $0.maxY > window.bounds.minY && $0.minY < window.bounds.maxY } ?? false
            }
            Self.waitUntil(seconds: 4) { handler.names.contains("bottom") }
            Self.wait(seconds: 0.3)
            XCTAssertTrue(visible("新着 39"), "下へ動かない")
            Self.waitUntil(seconds: 4) { handler.names.contains("reloaded") }
            Self.wait(seconds: 0.3)
            XCTAssertTrue(visible("新着 39"), "同じ request の読み直しで位置が変わった")
            XCTAssertFalse(visible("新着 0"), "同じ request の読み直しで先頭に戻った")
            Self.waitUntil(seconds: 4) { handler.names.contains("sorted") && visible("安い順 0") }
            Self.wait(seconds: 0.3)
            let first = try XCTUnwrap(frames.frames["安い順 0"], "並べ替えた後に先頭が見えない")
            XCTAssertTrue(visible("安い順 0"), "並べ替えた後に先頭が見えない（\(first)）")
            XCTAssertFalse(visible("安い順 39"))
        }
    }

    /// [view] を新しい窓に描いて [read] で読む。
    private func render(view: some View, read: (UIWindow) throws -> Void) throws {
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: view)
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        try read(window)
    }

    private static func waitUntil(seconds: TimeInterval, _ condition: () -> Bool) {
        let deadline = Date().addingTimeInterval(seconds)
        while !condition(), Date() < deadline {
            wait(seconds: 0.05)
        }
    }

    private static func wait(seconds: TimeInterval) {
        RunLoop.main.run(until: Date().addingTimeInterval(seconds))
    }
}

/// `sort` の値を頭に付けた 40 件（名前は `新着 0`・`新着 1`…、キーは `新着-0`…）。
private struct SortFetcher: JsonUIDataFetcher {
    func fetch(_ request: JsonValue) async throws -> JsonValue {
        let sort = request["sort"]?.stringValue ?? "?"
        // キーに sort を含め、並べ替えたら別の項目にする（同じ位置の項目を作り直し、枠を測り直す）。
        return ["items": .array((0 ..< 40).map { index -> JsonValue in ["id": .string("\(sort)-\(index)"), "name": .string("\(sort) \(index)")] })]
    }
}

/// probe の部品の窓の中の枠（文字 → 枠。消えたら外す）。
@MainActor
private final class FrameRecorder {
    var frames: [String: CGRect] = [:]
}

/// `track` の名前を順に残し、1 秒待ってから返す（その間にテストが枠を読む）。
@MainActor
private final class StepRecorder: JsonUIActionHandler {
    private(set) var names: [String] = []

    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        guard case let .track(name, _) = action, let text = name.stringValue else { return .notHandled }
        names.append(text)
        try? await Task.sleep(nanoseconds: 1_000_000_000)
        return .handled()
    }
}
