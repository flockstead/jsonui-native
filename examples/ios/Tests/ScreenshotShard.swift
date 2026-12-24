import Foundation
import XCTest

/// 見本の画面のテスト（``SampleScreenshotTests``）を、何台かのシミュレータに分けて同時に回すときの、この run の受け持ち。
///
/// `scripts/ci-ios-screenshots.sh` が、同じテストを台数分だけ起こし、`SDUI_SCREENSHOT_SHARD=<何台目（0 から）>/<台数>` を渡す。
/// 渡されなければ 1 台で全部を回す（Xcode から回すとき）。
///
/// 分けたせいで描かない画面が出ないように、描くはずの画面を全部 `all.txt` に書き出す。台本が、どの台も同じ一覧を持ち、
/// 描いて検査した画面（`drawn.txt`）を合わせると一覧と同じになることを確かめ、足りなければ落とす。
enum ScreenshotShard {
    static let current = parse(ProcessInfo.processInfo.environment["SDUI_SCREENSHOT_SHARD"])

    /// `1/4` を読む。無い・読めないときは全部を受け持つ（読み違いで検査を減らさない）。
    static func parse(_ text: String?) -> (index: Int, count: Int) {
        let parts = (text ?? "").split(separator: "/", omittingEmptySubsequences: false).map { Int($0) }
        guard parts.count == 2, let index = parts[0], let count = parts[1], count > 0, index >= 0, index < count else { return (0, 1) }
        return (index, count)
    }

    /// `items` のうち `shard` が受け持つもの（1 つおきに配る。近い画面は重さが似ているので、かたまりで分けるより揃う）。
    static func share<T>(_ items: [T], _ shard: (index: Int, count: Int)) -> [T] {
        items.enumerated().filter { $0.offset % shard.count == shard.index }.map(\.element)
    }

    /// 描く画面 `all` のうち、この run が受け持つもの。
    static func mine(_ all: [SampleCase]) -> [SampleCase] {
        ScreenshotFile.appendNote("all.txt", all.map { "\($0.app)/\($0)" }.joined(separator: "\n"))
        return share(all, current)
    }

    /// 受け持ちの画面を描いて検査し終えた。
    static func drew(_ sample: SampleCase) {
        ScreenshotFile.appendNote("drawn.txt", "\(sample.app)/\(sample)")
    }

    /// 画面ごとに分けないテストを、`number` 番目の台だけで回す（台数で割った余り。どの台数でも、ちょうど 1 台が回す）。
    static func only(on number: Int) throws {
        try XCTSkipUnless(number % current.count == current.index, "別のシミュレータが回す")
    }
}
