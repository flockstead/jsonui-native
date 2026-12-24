import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// UIKit のアプリが `UIHostingController` で載せた画面でも、前面にいる間は `env.now` が進む。
/// この形の画面には SwiftUI の `scenePhase` が届かない。動画の自動再生は `PagerVideoDeviceTests` が同じ形で見る。
@MainActor
final class UIKitForegroundTests: XCTestCase {
    /// 画面の式 `seen(env.now)` が受け取った時刻。
    private final class Seen: @unchecked Sendable {
        private let lock = NSLock()
        private var stored: Set<Double> = []
        var count: Int { lock.withLock { stored.count } }
        func insert(_ value: Double) { lock.withLock { _ = stored.insert(value) } }
    }

    func testNowAdvancesOnlyWhileTheSceneIsActive() throws {
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let document = try SduiDocument.parse(Data("""
        {"version": 1, "body": {"type": "text", "props": {"text": "${seen(env.now)}"}}}
        """.utf8))
        let seen = Seen()
        let function = SduiFunction("seen") { arguments in
            seen.insert(arguments.first?.numberValue ?? 0)
            return "見た"
        }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: SduiView(document: document).sduiFunctions(SduiFunctions([function])))
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        // 最初の描画と、出たとき・前面と分かったときに入れ直す分（刻みではない）を超えるまで待つ。
        XCTAssertTrue(wait(seconds: 10) { seen.count >= 6 }, "env.now が進まない: \(seen.count) 通り")

        // 前面を離れる知らせで止まる（本当に離れるとテストも止まるので、知らせだけを送る）。
        NotificationCenter.default.post(name: UIScene.willDeactivateNotification, object: scene)
        RunLoop.main.run(until: Date().addingTimeInterval(0.5))
        let stopped = seen.count
        RunLoop.main.run(until: Date().addingTimeInterval(2.5))
        XCTAssertEqual(seen.count, stopped, "前面を離れても env.now が進む")

        NotificationCenter.default.post(name: UIScene.didActivateNotification, object: scene)
        XCTAssertTrue(wait(seconds: 5) { seen.count >= stopped + 3 }, "前面に戻っても env.now が進まない")
    }

    private func wait(seconds: TimeInterval, _ condition: () -> Bool) -> Bool {
        let deadline = Date().addingTimeInterval(seconds)
        while Date() < deadline {
            if condition() { return true }
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        return condition()
    }
}
