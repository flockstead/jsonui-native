import Foundation
import SduiNative
@testable import SduiExample
import XCTest

/// 公開画面の `env`（``publishedEnv(_:now:counts:)``）。Android の `ScreenEnvTest` と同じことを確かめる。
/// 見本の画面の `reloadOn` が見張る `env` の値は、アプリが画面の `env` に入れていないと変わらず、取り直さない
/// （#792：カートのタブの裏で `env.cartCount` が変わっても、カートが空のままだった）。
final class ScreenEnvTests: XCTestCase {
    func testCartCountIsInTheScreenEnv() {
        XCTAssertEqual(publishedEnv(.null, counts: AppCounts(cartCount: 2))["cartCount"], .number(2))
        XCTAssertEqual(publishedEnv(.null)["cartCount"], .number(0))
    }
}
