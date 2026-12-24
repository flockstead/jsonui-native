@testable import SduiExample
import SwiftUI
import UIKit
import XCTest

/// 利用ガイドの「1 画面の完成形」（`docs/guide/complete-example.md`）のコードが、そのまま動くこと。Android は `GuideCoffeeScreenTest`。
@MainActor
final class GuideCoffeeScreenTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
        // JSON のボタンを読み上げの操作で押すため、支援の機能が動いていることにする（終わったら戻す）。
        let original = try AccessibilitySwitch.isEnabled()
        try AccessibilitySwitch.setEnabled(true)
        addTeardownBlock { @MainActor in
            try AccessibilitySwitch.setEnabled(original)
        }
    }

    func testShowsTheProductAndAddsItToTheCart() throws {
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw TestSetupError("窓の場面が無い")
        }
        let window = UIWindow(windowScene: scene)
        let root = UIHostingController(rootView: GuideCoffeeScreen(productId: "p-1"))
        window.rootViewController = root
        window.makeKeyAndVisible()
        defer {
            root.dismiss(animated: false)
            window.isHidden = true
            window.rootViewController = nil
        }
        // 取ってきた値が出る。
        for label in ["深煎りブレンド", "¥680"] {
            XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 20) { UIKitHostingTests.element(labeled: label, in: window) != nil }, "「\(label)」が出ない")
        }
        // 押すと request が走り、その結果がアプリの知らせに届く。
        try XCTUnwrap(UIKitHostingTests.element(labeled: "カートに入れる", in: window)).accessibilityActivate()
        XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 20) {
            (root.presentedViewController as? UIAlertController)?.title == "カートに入れました（1 点）"
        }, "知らせが出ない")
    }
}
