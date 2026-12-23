import Foundation
import XCTest

/// 動きを止めないシミュレータでしか確かめられないもの（本物のキーボード・スクロールのフレームの時間・動画の再生）を確かめる（#1119。
/// Android の `examples/android/src/androidTest` と同じ役目）。確かめることごとに、ファイルを分けて extension に書く。
///
/// スクショのテスト（``SampleScreenshotTests``）とは別に、動きを止めない形で回す（`scripts/ci-ios-device.sh`。
/// スクショの run は「視差効果を減らす」と `JSONUI_PAUSE_ANIMATIONS` で流れる帯などを止めるので、フレームの重さが分からない）。
/// スクショの run（`scripts/ci-ios-screenshots.sh`）はこのクラスを飛ばす。
///
/// シートは OS のシート（`UISheetPresentationController`）が状態バー・ホームの印との間を決めるので、ここでは見ない
/// （Android の #767・#771・#778 のような、ライブラリが位置を決める崩れが iOS には無い）。
@MainActor
final class DeviceFlowTests: XCTestCase {
    /// [value] が `nil` でなくなるまで（[seconds] 秒まで）待つ。
    static func waitFor<T>(seconds: TimeInterval, _ value: () -> T?) -> T? {
        let deadline = Date().addingTimeInterval(seconds)
        while Date() < deadline {
            if let found = value() { return found }
            wait(seconds: 0.05)
        }
        return value()
    }

    /// [condition] が真になるまで（[seconds] 秒まで）待つ。真になったか。
    @discardableResult
    static func waitUntil(seconds: TimeInterval, _ condition: () -> Bool) -> Bool {
        waitFor(seconds: seconds) { condition() ? true : nil } ?? false
    }

    static func wait(seconds: TimeInterval) {
        RunLoop.main.run(until: Date().addingTimeInterval(seconds))
    }
}
