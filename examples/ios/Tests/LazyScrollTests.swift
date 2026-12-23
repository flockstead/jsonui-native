import JsonUI
import SwiftUI
import UIKit
import XCTest

/// 自分でスクロールする縦の `scroll` は見えている所の子だけを描く（仕様 13 節）。窓に描いて、遠くの子の `onAppear` が
/// 画面に入るまで走らないことと、まだ描いていない子への `scrollTo` が並びの上端（貼り付いた見出しがあればその直下）に止まることを
/// 確かめる。Android は `JsonUIScrollStateRedrawTest`・`JsonUIStickyScrollStateTest`・`JsonUIScrollToTest` が同じ所を見る。
@MainActor
final class LazyScrollTests: XCTestCase {
    /// 貼り付く子の無い縦の `scroll`（main までは子を全部描いていた）。行 30 は並びの上端に止まる。
    func testFarChildAppearsOnlyWhenScrolledTo() throws {
        try check(sticky: false)
    }

    /// 貼り付く子のある縦の `scroll`。行 30 は貼り付いた見出しの直下に止まる。
    func testFarChildStopsBelowStickyHeader() throws {
        try check(sticky: true)
    }

    /// 貼り付く子の無い縦の `scroll` で、まだ作っていない末尾へ `scrollTo`（`to: bottom`）すると、最後の子の下端が枠の下端に来る。
    func testScrollToBottomReachesUndrawnEnd() throws {
        let rows = (1 ... 40).map { #"{"type": "probe", "props": {"text": "行 \#($0)", "height": 100}}"# }
        let document = try JsonUIDocument.parse(Data("""
        {"version": 1, "body": {"type": "scroll", "id": "s", "props": {"width": "fill", "height": "fill"}, "children": [
          {"type": "probe", "props": {"text": "先頭", "height": 50},
           "onAppear": [{"type": "track", "name": "open"}, {"type": "scrollTo", "target": "s", "to": "bottom", "animated": false}]},
          \(rows.joined(separator: ","))
        ]}}
        """.utf8))
        let (view, handler, frames) = Self.view(document)
        try render(view: view) { window in
            Self.waitUntil(seconds: 4) { frames.frames["行 40"].map { $0.maxY <= window.bounds.maxY + 0.5 } ?? false }
            Self.wait(seconds: 0.5)
            XCTAssertEqual(handler.names, ["open"])
            let row = try XCTUnwrap(frames.frames["行 40"], "末尾まで動かない")
            // LazyVStack は、測っていない子の高さを見積もった中身の高さのまま末尾に止めるので、1pt 未満ずれうる。
            XCTAssertEqual(row.maxY, window.bounds.maxY - window.safeAreaInsets.bottom, accuracy: 1, "末尾の止まる位置（\(row)）")
        }
    }

    /// 貼り付く子の無い縦の `scroll` に `stickyInset` を書くと、`scrollTo` はその長さだけ手前（上に重ねたヘッダーの下）に止まる。
    func testScrollToStopsBelowStickyInsetWithoutStickyChild() throws {
        let rows = (1 ... 40).map { #"{"type": "probe", "id": "r\#($0)", "props": {"text": "行 \#($0)", "height": 100}}"# }
        let document = try JsonUIDocument.parse(Data("""
        {"version": 1, "body": {"type": "scroll", "id": "s", "props": {"width": "fill", "height": "fill", "stickyInset": 50}, "children": [
          {"type": "probe", "props": {"text": "先頭", "height": 50},
           "onAppear": [{"type": "track", "name": "open"}, {"type": "scrollTo", "target": "s", "key": "r30", "animated": false}]},
          \(rows.joined(separator: ","))
        ]}}
        """.utf8))
        let (view, _, frames) = Self.view(document)
        try render(view: view) { window in
            Self.waitUntil(seconds: 4) { (frames.frames["行 30"]?.minY ?? .infinity) < window.bounds.maxY }
            Self.wait(seconds: 1.5)
            let row = try XCTUnwrap(frames.frames["行 30"], "行 30 の枠が無い")
            XCTAssertEqual(row.minY, window.safeAreaInsets.top + 50, accuracy: 0.5, "stickyInset の下に止まらない（\(row)）")
        }
    }

    /// 高さ 0 の子（空の `column`・`height` 0）は、遅延の並びでも場所を取らない（`scrollTo` の印の行の高さを足さない）。
    /// 後の子は、子を全部描いていたときと同じ位置に来る。
    func testZeroHeightChildrenTakeNoSpace() throws {
        let document = try JsonUIDocument.parse(Data("""
        {"version": 1, "body": {"type": "scroll", "id": "s", "props": {"width": "fill", "height": "fill"}, "children": [
          {"type": "column", "props": {"width": "fill", "height": 0}},
          {"type": "probe", "props": {"text": "一つ目", "height": 50}},
          {"type": "column", "children": []},
          {"type": "column", "props": {"height": 0}},
          {"type": "probe", "props": {"text": "二つ目", "height": 50}}
        ]}}
        """.utf8))
        let (view, _, frames) = Self.view(document)
        try render(view: view) { window in
            Self.waitUntil(seconds: 3) { frames.frames["二つ目"] != nil }
            Self.wait(seconds: 0.3)
            let first = try XCTUnwrap(frames.frames["一つ目"], "一つ目の枠が無い")
            let second = try XCTUnwrap(frames.frames["二つ目"], "二つ目の枠が無い")
            XCTAssertEqual(first.minY, window.safeAreaInsets.top, accuracy: 0.25, "先頭の高さ 0 の子が場所を取った（\(first)）")
            XCTAssertEqual(second.minY, first.maxY, accuracy: 0.25, "間の高さ 0 の子が場所を取った（\(first)・\(second)）")
        }
    }

    /// `row` の中で `width` の無い縦の `scroll` は中身の幅（画面の外の子を含めていちばん広い子）を取る。貼り付く子が無ければ
    /// 子を全部描くので、遠くの広い子の幅になる（隣の子がその右に来る）。
    func testScrollHuggingWidthInRowMeasuresFarChildren() throws {
        var rows = (1 ... 39).map { #"{"type": "probe", "props": {"text": "行 \#($0)", "height": 100, "width": 100}}"# }
        rows.append(#"{"type": "probe", "props": {"text": "行 40", "height": 100, "width": 300}}"#)
        let document = try JsonUIDocument.parse(Data("""
        {"version": 1, "body": {"type": "row", "props": {"width": "fill", "height": "fill"}, "children": [
          {"type": "scroll", "props": {"height": "fill"}, "children": [\(rows.joined(separator: ","))]},
          {"type": "probe", "props": {"text": "右", "width": 20, "height": 20}}
        ]}}
        """.utf8))
        let (view, _, frames) = Self.view(document)
        try render(view: view) { window in
            Self.waitUntil(seconds: 3) { frames.frames["右"] != nil }
            Self.wait(seconds: 0.3)
            XCTAssertTrue(frames.built.contains("行 40"), "row の中で幅を取る scroll が子を全部描かない")
            let right = try XCTUnwrap(frames.frames["右"], "隣の子の枠が無い")
            XCTAssertEqual(right.minX, window.safeAreaInsets.left + 300, accuracy: 0.5, "scroll が遠くの広い子の幅を取らない（\(right)）")
        }
    }

    /// probe の部品を登録した [document] の画面と、`track` の記録・probe の枠の記録。
    private static func view(_ document: JsonUIDocument) -> (some View, TrackRecorder, FrameRecorder) {
        let handler = TrackRecorder()
        let frames = FrameRecorder()
        var components = JsonUIComponents()
        components.register("probe") { node in
            let name = node.props.string("text") ?? ""
            frames.built.insert(name)
            return AnyView(GeometryReader { proxy in
                Color.clear.onAppear { frames.frames[name] = proxy.frame(in: .global) }
                    .onChange(of: proxy.frame(in: .global)) { frames.frames[name] = $0 }
            })
        }
        return (JsonUIView(document: document).jsonUIActionHandler(handler).jsonUIComponents(components), handler, frames)
    }

    private func check(sticky: Bool) throws {
        var rows: [String] = []
        for index in 1 ... 40 {
            // 行は、作られたことと窓の中の枠を残す部品（probe）にする。
            let appear = index == 30 ? #", "onAppear": {"type": "track", "name": "r30"}"# : ""
            rows.append(##"{"type": "probe", "id": "r\##(index)", "props": {"text": "行 \##(index)", "height": 100}\##(appear)}"##)
        }
        // 貼り付かない形では sticky を書かない（書けば値によらず遅延の並びになる）。
        // 先頭の見出しが出たら、アプリのハンドラが 1 秒待ってから scrollTo に進む（その間に遠くの子が描かれていないことを見る）。
        let document = try JsonUIDocument.parse(Data("""
        {"version": 1, "body": {"type": "scroll", "id": "s", "props": {"width": "fill", "height": "fill"}, "children": [
          {"type": "probe"\(sticky ? #", "sticky": true"# : ""), "props": {"text": "見出し", "height": 50},
           "onAppear": [{"type": "track", "name": "open"}, {"type": "scrollTo", "target": "s", "key": "r30", "animated": false}]},
          \(rows.joined(separator: ","))
        ]}}
        """.utf8))
        let (view, handler, frames) = Self.view(document)
        try render(view: view) { window in
            Self.waitUntil(seconds: 3) { handler.names.contains("open") }
            XCTAssertEqual(handler.names, ["open"], "開いた直後に遠くの子の onAppear が走った")
            XCTAssertFalse(frames.built.contains("行 30"), "開いた直後に遠くの子を作った（全部の子を描いている）")
            XCTAssertLessThan(frames.built.count, 20, "開いた直後に画面の外の子まで作った（\(frames.built.count) 個）")
            Self.waitUntil(seconds: 4) { handler.names.contains("r30") }
            XCTAssertEqual(handler.names, ["open", "r30"], "scrollTo で画面に入った子の onAppear が走らない")
            Self.wait(seconds: 0.5)
            let row = try XCTUnwrap(frames.frames["行 30"], "行 30 の枠が無い")
            if sticky {
                // 行 30 の上端を、貼り付いた見出しの下端に合わせる。
                let header = try XCTUnwrap(frames.frames["見出し"], "見出しの枠が無い")
                XCTAssertEqual(header.minY, window.safeAreaInsets.top, accuracy: 0.5, "見出しが上端に貼り付いていない（\(header)）")
                XCTAssertEqual(row.minY, header.maxY, accuracy: 0.5, "scrollTo の止まる位置（見出し \(header)・行 \(row)）")
            } else {
                XCTAssertEqual(row.minY, window.safeAreaInsets.top, accuracy: 0.5, "scrollTo の止まる位置（行 \(row)）")
            }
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

    /// [condition] が真になるまで（[seconds] 秒まで）待つ。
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

/// probe の部品を作った文字と、窓の中に描いた枠（文字 → 枠）。
@MainActor
private final class FrameRecorder {
    var built: Set<String> = []
    var frames: [String: CGRect] = [:]
}

/// `track` の名前を順に残す。`open` では 1 秒待ってから返す。
@MainActor
private final class TrackRecorder: JsonUIActionHandler {
    private(set) var names: [String] = []

    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        guard case let .track(name, _) = action, let text = name.stringValue else { return .notHandled }
        names.append(text)
        if text == "open" {
            try? await Task.sleep(nanoseconds: 1_000_000_000)
        }
        return .handled()
    }
}
