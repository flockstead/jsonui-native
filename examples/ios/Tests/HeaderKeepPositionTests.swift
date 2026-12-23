import JsonUI
import SwiftUI
import UIKit
import XCTest

/// `list` の頭（`header`）が見えている間に `onStartReached` で前へ項目を足しても、頭の次に見えていた項目の位置を保つ
/// （頭と足した項目は上の枠の外へ出る。仕様 14.1 節。#761。grid は #807）。Android は `JsonUIKeepPositionTest` が同じ形の JSON で見る。
@MainActor
final class HeaderKeepPositionTests: XCTestCase {
    func testPrependingWhileTheHeaderShowsKeepsTheItemBelowIt() throws {
        try check(header: true)
    }

    /// 頭の無い list で、先頭の項目が上端にあるときも同じ（上端にいる間は SwiftUI がスクロール量 0 を保つので、戻す）。
    func testPrependingAtTheTopKeepsTheFirstItem() throws {
        try check(header: false)
    }

    /// 3 列の grid でも同じ（#807）。足した 10 項目は列の数の倍数でないので、項目 0 は 2 列目に移り、同じ行の 1 列目に項目 -1 が並ぶ。
    func testPrependingWhileTheGridHeaderShowsKeepsTheItemBelowIt() throws {
        try check(header: true, columns: 3)
    }

    func testPrependingAtTheTopOfAGridKeepsTheFirstItem() throws {
        try check(header: false, columns: 3)
    }

    private func check(header: Bool, columns: Int? = nil) throws {
        let head = header ? #""header": {"type": "probe", "props": {"text": "頭", "height": 40}},"# : ""
        let offset: CGFloat = header ? 40 : 0
        // grid は 1 行に並ぶぶん短いので、窓（全画面）より長くなるよう項目を増やす（スクロールしないと位置を戻せない）。
        let items = (0 ..< (columns == nil ? 20 : 60)).map { #"{"id": \#($0)}"# }.joined(separator: ",")
        let older = (-10 ... -1).map { #"{"id": \#($0)}"# }.joined(separator: ",")
        let kind = columns.map { #""type": "grid", "id": "list", "props": {"columns": \#($0), "# } ?? #""type": "list", "id": "list", "props": {"#
        let document = try JsonUIDocument.parse(Data("""
        {"version": 1, "state": {"items": [\(items)], "older": [\(older)], "loaded": false},
         "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
           {"type": "probe", "props": {"text": "目印", "height": 20}},
           {\(kind)"items": "${state.items}", "key": "id", "width": "fill", "height": "fill"},
            "onStartReached": [{"type": "if", "condition": "${!state.loaded}", "then": [
              {"type": "setState", "path": "items", "value": "${concat(state.older, state.items)}"},
              {"type": "setState", "path": "loaded", "value": true},
              {"type": "track", "name": "loaded"}
            ]}],
            \(head)
            "template": {"type": "probe", "props": {"text": "項目 ${item.id}", "height": 60}}}
         ]}}
        """.utf8))
        let frames = FrameRecorder()
        let handler = TrackRecorder()
        var components = JsonUIComponents()
        components.register("probe") { node in
            let name = node.props.string("text") ?? ""
            return AnyView(Probe(name: name, frames: frames))
        }
        let view = JsonUIView(document: document).jsonUIActionHandler(handler).jsonUIComponents(components)
        try render(view: view) { window in
            Self.waitUntil(seconds: 4) { handler.names.contains("loaded") }
            Self.wait(seconds: 0.5)
            XCTAssertEqual(handler.names, ["loaded"], "onStartReached が走らない")
            let mark = try XCTUnwrap(frames.frames["目印"], "目印の枠が無い")
            let first = try XCTUnwrap(frames.frames["項目 0"], "項目 0 の枠が無い")
            // 項目 0 は、頭（40）の下の位置（頭が無ければ list の上端）のまま。
            XCTAssertEqual(first.minY, mark.maxY + offset, accuracy: 1, "見ていた項目の位置が変わった（目印 \(mark)・項目 0 \(first)）")
            let visible = { (name: String) -> Bool in frames.frames[name].map { $0.maxY > mark.maxY + 0.5 } ?? false }
            if header { XCTAssertFalse(visible("頭"), "頭が上へ押し出されない") }
            if columns != nil {
                let beside = try XCTUnwrap(frames.frames["項目 -1"], "項目 -1 の枠が無い")
                XCTAssertEqual(beside.minY, first.minY, accuracy: 1, "項目 -1 が項目 0 と同じ行に無い")
                XCTAssertLessThan(beside.minX, first.minX, "項目 -1 が項目 0 の前の列に無い")
            }
            // grid は 1 行に 3 つ並ぶので、項目 0 の 1 つ上の行（項目 -4〜-2）は頭の場所に半分見える。その上の行を見る。
            let hidden = columns == nil ? "項目 -2" : "項目 -5"
            XCTAssertFalse(visible(hidden), "前に足した項目が見えている")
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

/// probe の部品の窓の中の枠（文字 → 枠。消えたら外す）。
@MainActor
private final class FrameRecorder {
    var frames: [String: CGRect] = [:]
    /// 枠を書いた probe（grid で列が替わると、新しい probe が出てから古い probe が消えることがあるので、書いた本人の時だけ外す）。
    var owners: [String: UUID] = [:]

    func set(_ name: String, _ frame: CGRect, by owner: UUID) {
        // 別の probe が持っている間は書かない（消える前の古い probe の遅れた書き込みで、新しい枠を上書きしない）。
        if let current = owners[name], current != owner { return }
        frames[name] = frame
        owners[name] = owner
    }

    func remove(_ name: String, by owner: UUID) {
        guard owners[name] == owner else { return }
        frames[name] = nil
        owners[name] = nil
    }
}

/// 窓の中の枠を [FrameRecorder] に書く部品。
private struct Probe: View {
    let name: String
    let frames: FrameRecorder
    @State private var token = UUID()

    var body: some View {
        GeometryReader { proxy in
            Color.clear.onAppear { frames.set(name, proxy.frame(in: .global), by: token) }
                .onChange(of: proxy.frame(in: .global)) { frames.set(name, $0, by: token) }
                .onDisappear { frames.remove(name, by: token) }
        }
    }
}

/// `track` の名前を順に残す。
@MainActor
private final class TrackRecorder: JsonUIActionHandler {
    private(set) var names: [String] = []

    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        guard case let .track(name, _) = action, let text = name.stringValue else { return .notHandled }
        names.append(text)
        return .handled()
    }
}
