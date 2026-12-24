import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// バーの左のボタン（`navigation.leadingActions`）と題の画像（`navigation.titleImage`）を、本物のバーで確かめる（仕様 1.4 節）。
/// Android は `SduiTopAppBarTest` が同じ形で見る。
@MainActor
final class NavigationBarPartsTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
        // バーのボタンを読み上げの木から探すため、支援の機能が動いていることにする（終わったら戻す）。
        let original = try AccessibilitySwitch.isEnabled()
        try AccessibilitySwitch.setEnabled(true)
        addTeardownBlock { @MainActor in
            try AccessibilitySwitch.setEnabled(original)
        }
    }

    /// 積んだ画面では OS の戻るボタンが左端に残り、左のボタン・題の画像・右のボタンの順に並ぶ。画像は高さ 32・比のとおりで真ん中。
    /// 左のボタンを押すと、その `onTap` が走る。
    func testPushedScreenKeepsTheBackButtonBeforeTheLeadingActions() throws {
        try open(presentation: "push") { window, bar in
            XCTAssertTrue(self.wait { bar()?.backItem != nil && bar()?.topItem?.hidesBackButton == false }, "戻るボタンが無い")
            let back = try XCTUnwrap(bar().flatMap { Self.leftmostButton(in: $0) }, "左端のボタンが無い")
            XCTAssertNotEqual(back.accessibilityLabel, "メニュー", "戻るボタンが左端に残らない")
            try self.checkOrder(after: back, bar: bar)
            Self.element("メニュー", in: bar())?.accessibilityActivate()
            XCTAssertTrue(self.wait { Self.element("n=5", in: window) != nil }, "左のボタンの onTap が走らない")
        }
    }

    /// モーダルの最初の画面では、閉じるボタン（×）が左端で、左のボタンはその右。
    func testModalKeepsTheCloseButtonBeforeTheLeadingActions() throws {
        try open(presentation: "modal") { _, bar in
            let close = try XCTUnwrap(bar().flatMap { Self.leftmostButton(in: $0) }, "左端のボタンが無い")
            XCTAssertNotEqual(close.accessibilityLabel, "メニュー", "閉じるボタンが左端に残らない")
            try self.checkOrder(after: close, bar: bar)
        }
    }

    private func checkOrder(after first: NSObject, bar: () -> UINavigationBar?) throws {
        let menu = try XCTUnwrap(Self.element("メニュー", in: bar()), "左のボタンが無い").accessibilityFrame
        let image = try XCTUnwrap(Self.element("みどり書店", in: bar()), "題の画像が無い").accessibilityFrame
        let cart = try XCTUnwrap(Self.element("カート", in: bar()), "右のボタンが無い").accessibilityFrame
        XCTAssertLessThan(first.accessibilityFrame.midX, menu.midX)
        XCTAssertLessThan(menu.midX, image.minX)
        XCTAssertLessThan(image.maxX, cart.midX)
        XCTAssertEqual(image.height, 32, accuracy: 1)
        XCTAssertEqual(image.width, 96, accuracy: 1)
        let frame = try XCTUnwrap(bar().map { $0.convert($0.bounds, to: nil) })
        XCTAssertEqual(image.midX, frame.midX, accuracy: 2)
    }

    private func open(presentation: String, check: (UIWindow, () -> UINavigationBar?) throws -> Void) throws {
        let home = try SduiDocument.parse(Data("""
        {"version": 1, "navigation": {"title": "一覧"}, "body": {"type": "column", "children": [{"type": "text", "props": {"text": "一覧の画面"}}],
         "onAppear": {"type": "navigate", "route": "shop", "presentation": "\(presentation)"}}}
        """.utf8))
        let shop = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"n": 0},
         "navigation": {"title": "みどり書店", "titleImage": {"url": "https://cdn.example.com/logo.png", "aspectRatio": 3},
           "leadingActions": [{"id": "menu", "label": "メニュー", "icon": "menu", "onTap": {"type": "setState", "path": "n", "value": 5}}],
           "actions": [{"id": "cart", "label": "カート", "icon": "cart"}]},
         "body": {"type": "text", "props": {"text": "n=${state.n}"}}}
        """.utf8))
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(
            rootView: SduiNavigationHost(root: "home") { entry, _ in
                SduiView(document: entry.route == "home" ? home : shop)
            }
            .sduiImageProvider { _ in AnyView(Color.green) }
        )
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        // 今いちばん上に出ているバー（モーダルなら、出した画面のバー）。
        let bar: () -> UINavigationBar? = {
            var top = window.rootViewController
            while let next = top?.presentedViewController { top = next }
            return top.flatMap { Self.bar(in: $0.view) }
        }
        XCTAssertTrue(wait { Self.element("メニュー", in: bar()) != nil && Self.element("カート", in: bar()) != nil }, "開いた画面のバーが出ない（\(presentation)）")
        // 開く動きが終わるのを待つ（動いている間は場所が決まらない）。
        RunLoop.main.run(until: Date().addingTimeInterval(1))
        try check(window, bar)
    }

    private static func bar(in root: UIView) -> UINavigationBar? {
        if let bar = root as? UINavigationBar { return bar }
        for child in root.subviews { if let found = bar(in: child) { return found } }
        return nil
    }

    private static func element(_ label: String, in root: NSObject?) -> NSObject? {
        root.flatMap { UIKitHostingTests.element(labeled: label, in: $0) }
    }

    /// 読み上げの木の中で、いちばん左にあるボタン。
    private static func leftmostButton(in root: NSObject) -> NSObject? {
        var seen: Set<ObjectIdentifier> = []
        var stack: [NSObject] = [root]
        var found: [NSObject] = []
        while let node = stack.popLast(), seen.count < 10_000 {
            guard seen.insert(ObjectIdentifier(node)).inserted else { continue }
            if node.isAccessibilityElement {
                if node.accessibilityTraits.contains(.button), node.accessibilityFrame.width > 0 { found.append(node) }
                continue
            }
            if let children = node.accessibilityElements as? [NSObject], !children.isEmpty {
                stack.append(contentsOf: children)
            } else if let view = node as? UIView {
                stack.append(contentsOf: view.subviews.filter { !$0.isHidden && $0.alpha > 0 })
            }
        }
        return found.min { $0.accessibilityFrame.minX < $1.accessibilityFrame.minX }
    }

    private func wait(seconds: TimeInterval = 8, _ condition: () -> Bool) -> Bool {
        let deadline = Date().addingTimeInterval(seconds)
        while Date() < deadline {
            if condition() { return true }
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        return condition()
    }
}
