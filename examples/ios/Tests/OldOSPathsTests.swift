import Foundation
import XCTest

/// 古い iOS 向けの分岐を通す指定（`SDUI_OLD_OS_PATHS`。``SduiOldOS``）がテストまで届いた印を残す。届いていないと、新しい iOS の側だけを
/// 通って緑になる。`scripts/ci-ios-device.sh` が印（`old-os.txt`）の有無を見て、無ければ落とす。
final class OldOSPathsTests: XCTestCase {
    func testNotesThatTheOldPathsAreForced() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["SDUI_OLD_OS_PATHS"] == "1", "古い iOS の分岐を通す run だけ")
        ScreenshotFile.appendNote("old-os.txt", "forced")
    }
}
