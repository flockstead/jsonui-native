import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// 画面の中のパネルから別のタブへ移ったら、パネルを新しいタブの上に残さない。閉じずに移ったなら、そのタブに戻ると開き直す
/// （仕様 13 節）。Android は `SduiScreenVisibilityTest` の `panelDoesNotStayOverAnotherTab` が同じ形で見る。
@MainActor
final class TabPanelTests: XCTestCase {
    func testBottomPanelDoesNotStayOverAnotherTab() throws { try check(edge: "bottom") }

    func testDrawerDoesNotStayOverAnotherTab() throws { try check(edge: "start") }

    private func check(edge: String) throws {
        let app = try SduiAppDocument.parse(Data("""
        {"version": 1, "tabs": [
          {"id": "a", "label": "A", "icon": "house", "route": "a"}, {"id": "b", "label": "B", "icon": "house", "route": "b"}
        ]}
        """.utf8))
        let document = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"open": true}, "body": {"type": "column", "children": [
          {"type": "text", "props": {"text": "画面"}},
          {"type": "panel", "props": {"bind": "open", "edge": "\(edge)"}, "onDismiss": {"type": "track", "name": "dismiss"},
           "children": [{"type": "text", "props": {"text": "メニュー"}}]}
        ]}}
        """.utf8))
        let other = try SduiDocument.parse(Data(#"{"version": 1, "body": {"type": "text", "props": {"text": "別の画面"}}}"#.utf8))
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let recorder = PanelRecorder()
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: SduiTabHost(app: app) { entry, nav in
            let _ = recorder.keep(nav)
            SduiView(document: entry.route == "a" ? document : other)
        }.sduiActionHandler(recorder))
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        XCTAssertTrue(waitUntil { Self.presents(window.rootViewController) }, "パネルが開かない（\(edge)）")
        let nav = try XCTUnwrap(recorder.navigator)
        // 2 回往復する（1 回目の閉じ終わりの合図が、2 回目に紛れない）。
        for round in 1...2 {
            XCTAssertTrue(nav.navigate("b", presentation: .root))
            XCTAssertTrue(waitUntil { !Self.presents(window.rootViewController) }, "パネルが新しいタブの上に残った（\(edge)、\(round) 回目）")
            XCTAssertTrue(nav.navigate("a", presentation: .root))
            XCTAssertTrue(waitUntil { Self.presents(window.rootViewController) }, "戻ったときにパネルが開き直さない（\(edge)、\(round) 回目）")
            // 遅れて届く合図で閉じない。
            RunLoop.main.run(until: Date().addingTimeInterval(1.2))
            XCTAssertTrue(Self.presents(window.rootViewController), "開き直したパネルが閉じた（\(edge)、\(round) 回目）")
        }
        XCTAssertEqual(recorder.names, [], "利用者が閉じていないのに onDismiss が走った（\(edge)）")
    }

    /// 閉じる動きの途中で開き直しても、パネルが出て、利用者が閉じたことにならない。
    func testBottomPanelReopensWhileClosing() throws {
        let document = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"open": true}, "body": {"type": "column", "onAppear": [
          {"type": "request", "request": {"seconds": 1}}, {"type": "setState", "path": "open", "value": false},
          {"type": "request", "request": {"seconds": 0.1}}, {"type": "setState", "path": "open", "value": true},
          {"type": "track", "name": "reopened"}
        ], "children": [
          {"type": "panel", "props": {"bind": "open"}, "onDismiss": {"type": "track", "name": "dismiss"},
           "children": [{"type": "text", "props": {"text": "メニュー"}}]}
        ]}}
        """.utf8))
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let recorder = PanelRecorder()
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(
            rootView: SduiView(document: document).sduiActionHandler(recorder).sduiDataFetcher(WaitingFetcher())
        )
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        XCTAssertTrue(waitUntil { recorder.names.contains("reopened") }, "列が終わらない")
        RunLoop.main.run(until: Date().addingTimeInterval(2.5))
        XCTAssertTrue(Self.presents(window.rootViewController), "閉じる途中で開き直したパネルが出ない")
        XCTAssertEqual(recorder.names, ["reopened"])
    }

    /// 重ねた画面（シート・全画面の重ね）を出しているか。
    private static func presents(_ controller: UIViewController?) -> Bool {
        guard let controller else { return false }
        return controller.presentedViewController != nil || controller.children.contains { presents($0) }
    }

    private func waitUntil(_ condition: () -> Bool) -> Bool {
        let deadline = Date().addingTimeInterval(10)
        while !condition(), Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        return condition()
    }
}

/// `track` の名前を届いた順に残す。画面に渡った navigator も覚える。
@MainActor
private final class PanelRecorder: SduiActionHandler {
    private(set) var names: [String] = []
    private(set) var navigator: SduiNavigator?

    func keep(_ navigator: SduiNavigator) { self.navigator = navigator }

    func handle(_ action: SduiAction) async -> SduiActionResult {
        guard case let .track(name, _) = action, let text = name.stringValue else { return .notHandled }
        names.append(text)
        return .handled()
    }
}

/// `seconds` だけ待ってから返す。
private struct WaitingFetcher: SduiDataFetcher {
    func fetch(_ request: JsonValue) async throws -> JsonValue {
        try await Task.sleep(for: .seconds(request["seconds"]?.numberValue ?? 0))
        return "ok"
    }
}
