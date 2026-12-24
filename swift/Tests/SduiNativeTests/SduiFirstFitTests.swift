#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import SduiNative
@testable import SduiNativeCore

/// `firstFit`（仕様 13 節）が描かなかった子は、出たことにならない（`onAppear`・`data` の取得・締め切り）。
/// どれを描くかは共有の表 `schema/samples/layout/frames.json`。Compose の `SduiFirstFitTest` と同じ画面。
@MainActor
final class SduiFirstFitTests: XCTestCase {
    private func candidate(_ name: String, _ width: Int) -> String {
        """
        {"type":"column","props":{"width":\(width)},
         "data":{"\(name)":{"request":{"name":"\(name)"}}},
         "onAppear":[{"type":"custom","name":"appear:\(name)"}],
         "onDisappear":[{"type":"custom","name":"disappear:\(name)"}],
         "children":[{"type":"text","props":{"text":"\(name)"},
           "expiresAt":1,"onExpire":[{"type":"custom","name":"expire:\(name)"}]}]}
        """
    }

    func testOnlyTheOneDrawnAppears() async throws {
        #if os(macOS)
        let document = try SduiDocument.parse(
            #"{"body":{"type":"firstFit","children":["# + [candidate("wide", 200), candidate("narrow", 100), candidate("last", 40)].joined(separator: ",") + "]}}"
        )
        XCTAssertEqual(document.issues, [])
        let log = Log()
        func screen(_ width: CGFloat) -> AnyView {
            AnyView(SduiView(document: document).sduiDataFetcher(Fetcher(log: log)).sduiActionHandler(Recorder(log: log)).frame(width: width))
        }
        let hosting = NSHostingView(rootView: screen(150))
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 480), styleMask: [.titled], backing: .buffered, defer: false)
        // close() で窓を解放させない（ARC が持つ窓を二重に解放して落ちる）。
        window.isReleasedWhenClosed = false
        window.contentView = hosting
        window.orderFront(nil)
        defer { window.close() }
        try await expect(["appear:narrow", "expire:narrow", "fetch:narrow"], log)

        // 広くなったら、入るようになった前の子に替わる。
        log.lines = []
        hosting.rootView = screen(250)
        try await expect(["appear:wide", "disappear:narrow", "expire:wide", "fetch:wide"], log)
        #endif
    }

    private func expect(_ expected: [String], _ log: Log, line: UInt = #line) async throws {
        let deadline = ContinuousClock.now + .seconds(5)
        while log.lines.count < expected.count, ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        // 余分に走るものも見る。
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(log.lines.sorted(), expected, line: line)
    }

    @MainActor
    private final class Log {
        var lines: [String] = []
    }

    private struct Fetcher: SduiDataFetcher {
        let log: Log

        func fetch(_ request: JsonValue) async throws -> JsonValue {
            await MainActor.run { log.lines.append("fetch:\(request["name"]?.stringValue ?? "?")") }
            return request
        }
    }

    @MainActor
    private final class Recorder: SduiActionHandler {
        let log: Log
        init(log: Log) { self.log = log }

        func handle(_ action: SduiAction) async -> SduiActionResult {
            if case let .custom(name, _, _, _) = action { log.lines.append(name) }
            return .handled()
        }
    }
}
#endif
