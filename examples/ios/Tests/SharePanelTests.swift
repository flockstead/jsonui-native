import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// パネル（メニュー）の中から「パネルを閉じて（`setState`）共有する（`share`）」と、パネルが閉じた後に共有シートが出て、残る。
/// 閉じるパネルの上に出すと、パネルと一緒に消える。押す操作の代わりに、中身の `onAppear` の列が応答を待ってから閉じる。
@MainActor
final class SharePanelTests: XCTestCase {
    func testSharingAfterClosingABottomPanel() throws { try check(edge: "bottom") }

    func testSharingAfterClosingADrawer() throws { try check(edge: "start") }

    private func check(edge: String) throws {
        let document = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"open": true}, "body": {"type": "column", "children": [
          {"type": "panel", "props": {"bind": "open", "edge": "\(edge)"}, "children": [
            {"type": "text", "props": {"text": "メニュー"}, "onAppear": [
              {"type": "request", "request": {"path": "wait"}},
              {"type": "setState", "path": "open", "value": false},
              {"type": "share", "text": "招待コード 🍵"}
            ]}
          ]}
        ]}}
        """.utf8))
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: SduiView(document: document).sduiDataFetcher(SlowFetcher()))
        window.makeKeyAndVisible()
        defer {
            window.rootViewController?.dismiss(animated: false)
            window.isHidden = true
            window.rootViewController = nil
        }
        let deadline = Date().addingTimeInterval(15)
        while !Self.shares(window.rootViewController), Date() < deadline { Self.wait(0.05) }
        XCTAssertTrue(Self.shares(window.rootViewController), "共有シートが出ない（\(edge)）")
        // パネルが閉じ終わっても残る。
        Self.wait(1.5)
        XCTAssertTrue(Self.shares(window.rootViewController), "共有シートがパネルと一緒に消えた（\(edge)）")
        XCTAssertTrue(
            window.rootViewController?.presentedViewController is UIActivityViewController, "パネルが閉じずに残った（\(edge)）"
        )
    }

    private static func shares(_ controller: UIViewController?) -> Bool {
        var next = controller?.presentedViewController
        while let presented = next {
            if presented is UIActivityViewController { return !presented.isBeingDismissed }
            next = presented.presentedViewController
        }
        return false
    }

    private static func wait(_ seconds: TimeInterval) {
        RunLoop.main.run(until: Date().addingTimeInterval(seconds))
    }
}

/// パネルが開き終わるまで待ってから返す。
private struct SlowFetcher: SduiDataFetcher {
    func fetch(_ request: JsonValue) async throws -> JsonValue {
        try await Task.sleep(for: .seconds(1))
        return "ok"
    }
}
