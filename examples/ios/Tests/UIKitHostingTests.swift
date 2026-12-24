@testable import SduiExample
import SduiNative
import SwiftUI
import UIKit
import XCTest

/// 既存の UIKit のアプリに sdui-json-native の画面を 1 つ入れる見本（`CampaignHostViewController`）を、本物の
/// `UINavigationController` で確かめる。Android は `EmbeddedCampaignFragmentTest` が同じ JSON（`embedded-campaign.json`）で見る。
@MainActor
final class UIKitHostingTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
        // JSON のボタンを読み上げの操作で押すため、支援の機能が動いていることにする（終わったら戻す）。
        let original = try AccessibilitySwitch.isEnabled()
        try AccessibilitySwitch.setEnabled(true)
        addTeardownBlock { @MainActor in
            try AccessibilitySwitch.setEnabled(original)
        }
    }

    /// 積んだ JSON の画面の `navigation` のタイトルとボタンが UIKit のバーに出て、バーのボタンを押すと JSON の `onTap` が走る。
    /// 画面の中のボタンの `back`（`result` 付き）で、UIKit の履歴が 1 つ戻り、開いた画面に結果が届く。
    func testJsonScreenInUIKitNavigationShowsItsBarAndReturnsTheResult() throws {
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw TestSetupError("窓の場面が無い")
        }
        let window = UIWindow(windowScene: scene)
        let host = CampaignHostViewController()
        let navigation = UINavigationController(rootViewController: host)
        window.rootViewController = navigation
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        host.loadViewIfNeeded()
        XCTAssertEqual(host.resultLabel.text, "まだ応募していません")

        host.openCampaign()
        XCTAssertTrue(wait { navigation.viewControllers.count == 2 && navigation.topViewController?.navigationItem.title == "キャンペーン" },
                      "JSON のタイトルがバーに出ない: \(String(describing: navigation.topViewController?.navigationItem.title))")
        // バーのボタン（共有）を押すと、JSON の onTap（setState）が走って本文が変わる。
        XCTAssertTrue(wait { Self.element(labeled: "共有", in: navigation.navigationBar) != nil }, "バーに「共有」が無い")
        Self.element(labeled: "共有", in: navigation.navigationBar)?.accessibilityActivate()
        XCTAssertTrue(wait { Self.element(labeled: "共有しました", in: window) != nil }, "バーのボタンの onTap が走らない")

        // 画面の中の「応募する」の back（result 付き）で、UIKit の履歴が戻り、結果が開いた画面に届く。
        let apply = try XCTUnwrap(Self.element(labeled: "応募する", in: window), "「応募する」が無い")
        apply.accessibilityActivate()
        XCTAssertTrue(wait { navigation.viewControllers.count == 1 && host.resultLabel.text == "応募しました（winter）" },
                      "back で戻らない・結果が届かない: \(navigation.viewControllers.count) \(String(describing: host.resultLabel.text))")
    }

    private func wait(seconds: TimeInterval = 5, _ condition: () -> Bool) -> Bool {
        let deadline = Date().addingTimeInterval(seconds)
        while Date() < deadline {
            if condition() { return true }
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        return condition()
    }

    static func element(labeled label: String, in root: NSObject) -> NSObject? {
        element(in: root) { $0.accessibilityLabel == label }
    }

    /// 窓の中の、[matches] に当たる読み上げの要素（入れ物の中もたどる）。
    static func element(in root: NSObject, where matches: (NSObject) -> Bool) -> NSObject? {
        var seen: Set<ObjectIdentifier> = []
        var stack: [NSObject] = [root]
        while let node = stack.popLast(), seen.count < 10_000 {
            guard seen.insert(ObjectIdentifier(node)).inserted else { continue }
            if node.isAccessibilityElement, matches(node) { return node }
            if let children = node.accessibilityElements as? [NSObject], !children.isEmpty {
                stack.append(contentsOf: children)
                continue
            }
            let count = node.accessibilityElementCount()
            if count != NSNotFound, count > 0 {
                stack.append(contentsOf: (0 ..< count).compactMap { node.accessibilityElement(at: $0) as? NSObject })
            } else if let view = node as? UIView {
                stack.append(contentsOf: view.subviews)
            }
        }
        return nil
    }
}
