#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import SduiNative
@testable import SduiNativeCore

/// 式を評価する場所ごとに読める値（共有の表 `schema/samples/scopes/render.json`）。コアの表は評価器に範囲を渡した後を確かめるので、
/// ここではレンダラが場所ごとに正しい範囲を渡していることを、画面を描いて確かめる。Compose の `SduiScopeRenderTest` と同じ表。
@MainActor
final class SduiScopeRenderTests: XCTestCase {
    func testEveryPlaceReadsItsScope() async throws {
        #if os(macOS)
        let file = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("schema/samples/scopes/render.json")
        let table = try JsonValue.parse(Data(contentsOf: file))
        let document = try SduiDocument.parse(XCTUnwrap(table["document"]))
        let log = Log()
        var components = SduiComponents()
        components.register("probe") { node in
            // 取得を待つ間は描かれず、描き直しでは同じ値になるので、props は 1 回だけ数える。
            let line = "props \(JsonValue.object(node.props.values).canonicalJSON)"
            if !log.contains(line) { log.lines.append(line) }
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        let view = SduiView(document: document, env: table["env"] ?? .null)
            .sduiComponents(components).sduiDataFetcher(Echo()).sduiActionHandler(Recorder(log: log))
        let hosting = NSHostingView(rootView: AnyView(view))
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 480), styleMask: [.titled], backing: .buffered, defer: false)
        // close() で窓を解放させない（ARC が持つ窓を二重に解放して落ちる）。
        window.isReleasedWhenClosed = false
        window.contentView = hosting
        window.orderFront(nil)
        defer { window.close() }

        let expected = (table["expect"]?.arrayValue ?? []).map { "\($0["name"]?.stringValue ?? "?") \($0["params"]?.canonicalJSON ?? "")" }
        let deadline = ContinuousClock.now + .seconds(5)
        while log.lines.count < expected.count, ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        // 余分に走るものも見る。
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(sorted(log.lines), sorted(expected))
        #endif
    }

    /// 並び順を問わずに、コードポイントの並びで比べる（String の == は NFC と NFD を同じとみなす）。
    private func sorted(_ lines: [String]) -> [String] {
        lines.map { $0.unicodeScalars.map { $0.escaped(asASCII: true) }.joined() }.sorted()
    }

    @MainActor
    private final class Log {
        var lines: [String] = []

        func contains(_ line: String) -> Bool {
            lines.contains { $0.unicodeScalars.elementsEqual(line.unicodeScalars) }
        }
    }

    private struct Echo: SduiDataFetcher {
        func fetch(_ request: JsonValue) async throws -> JsonValue { request }
    }

    @MainActor
    private final class Recorder: SduiActionHandler {
        let log: Log
        init(log: Log) { self.log = log }

        func handle(_ action: SduiAction) async -> SduiActionResult {
            if case let .custom(name, params, _, _) = action { log.lines.append("\(name) \(params.canonicalJSON)") }
            return .handled()
        }
    }
}
#endif
