import XCTest

/// 見本の画面を何台かに分けても、抜けも重なりも無いこと（``ScreenshotShard``）。
final class ScreenshotShardTests: XCTestCase {
    func testEveryItemBelongsToExactlyOneShard() {
        for total in [0, 1, 3, 4, 5, 157] {
            for count in 1...6 {
                let shares = (0..<count).map { ScreenshotShard.share(Array(0..<total), ($0, count)) }
                XCTAssertEqual(shares.flatMap { $0 }.sorted(), Array(0..<total), "\(total) 個を \(count) 台に分ける")
                let sizes = shares.map(\.count)
                XCTAssertLessThanOrEqual((sizes.max() ?? 0) - (sizes.min() ?? 0), 1)
            }
        }
    }

    func testUnreadableShardRunsEverything() {
        XCTAssertTrue(ScreenshotShard.parse("1/4") == (1, 4))
        for text in [nil, "", "4/4", "-1/4", "0/0", "1", "a/b", "1/4/2"] {
            XCTAssertTrue(ScreenshotShard.parse(text) == (0, 1), text ?? "nil")
        }
    }
}
