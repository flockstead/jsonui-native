#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import SduiNative
@testable import SduiNativeCore

/// 画面の `body` が最初は何も描かなくても、画面の `data` の取得が始まること。Compose の `SduiHiddenRootTest` と同じ画面。
@MainActor
final class SduiHiddenRootTests: XCTestCase {
    func testAScreenWhoseBodyWaitsForItsDataStillFetches() async throws {
        try await drawsAfterFetch(#"""
        {"data":{"s":{"request":{"path":"/s"}}},
         "body":{"type":"probe","visible":"${data.s.status == 'success'}"}}
        """#)
    }

    func testAComponentThatWaitsForTheDataStillFetches() async throws {
        try await drawsAfterFetch(#"""
        {"data":{"s":{"request":{"path":"/s"}}},
         "components":{"card":{"body":{"type":"probe"}}},
         "body":{"type":"@component/card","visible":"${data.s.status == 'success'}"}}
        """#)
    }

    func testAnAsyncWithNothingToDrawWhileLoadingStillFetches() async throws {
        try await drawsAfterFetch(#"""
        {"data":{"s":{"request":{"path":"/s"}}},
         "body":{"type":"async","source":"s","loading":{"type":"probe","visible":false},"content":{"type":"probe"}}}
        """#)
    }

    func testAListWithNoItemsYetStillFetches() async throws {
        try await drawsAfterFetch(#"""
        {"data":{"s":{"request":{"items":["a"]}}},
         "body":{"type":"list","props":{"items":"${data.s.value.items}"},"template":{"type":"probe"}}}
        """#)
    }

    private func drawsAfterFetch(_ json: String, line: UInt = #line) async throws {
        #if os(macOS)
        let document = try SduiDocument.parse(json)
        XCTAssertEqual(document.issues, [], line: line)
        let drawn = Drawn()
        var components = SduiComponents()
        components.register("probe") { _ in
            drawn.count += 1
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        let view = SduiView(document: document).sduiComponents(components).sduiDataFetcher(Echo())
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 480), styleMask: [.titled], backing: .buffered, defer: false)
        // close() で窓を解放させない（ARC が持つ窓を二重に解放して落ちる）。
        window.isReleasedWhenClosed = false
        window.contentView = NSHostingView(rootView: AnyView(view))
        window.orderFront(nil)
        defer { window.close() }
        let deadline = ContinuousClock.now + .seconds(5)
        while drawn.count == 0, ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        XCTAssertGreaterThan(drawn.count, 0, "the data was never fetched", line: line)
        #endif
    }

    @MainActor
    private final class Drawn {
        var count = 0
    }

    private struct Echo: SduiDataFetcher {
        func fetch(_ request: JsonValue) async throws -> JsonValue { request }
    }
}
#endif
