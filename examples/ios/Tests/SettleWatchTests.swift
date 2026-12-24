import XCTest

/// 落ち着いたかの見張り（``SettleWatch``）が、動いている途中を落ち着いたと見ないこと。
final class SettleWatchTests: XCTestCase {
    /// `pictures` を 1 回ごとに見える絵として回し、落ち着いたと見た回（1 から）を返す。
    private func settledTurn(_ pictures: [Int]) -> Int? {
        var watch = SettleWatch<Int>()
        for (index, picture) in pictures.enumerated() where watch.turn() {
            if watch.shot(picture, same: ==) { return index + 1 }
        }
        return nil
    }

    func testStillPictureSettlesAtTheSecondShot() {
        XCTAssertEqual(settledTurn(Array(repeating: 1, count: 20)), 9)
    }

    func testChangeBetweenTheFirstShotsNeedsThreeEqualShots() {
        // 3 回目に 1 枚目、9 回目に 2 枚目。8 回目に変わったら、9・12・15 回目の 3 枚が同じになって落ち着く。
        XCTAssertEqual(settledTurn(Array(repeating: 1, count: 7) + Array(repeating: 2, count: 20)), 15)
    }

    func testMovingPictureNeverSettles() {
        XCTAssertNil(settledTurn(Array(1...100)))
        // 0.15 秒ごとに行き来する絵（明滅）は、隣どうしが違うので落ち着かない。
        XCTAssertNil(settledTurn((0..<100).map { $0 / 3 % 2 + ($0 < 3 ? 5 : 0) }))
    }

    func testNothingIsTakenBeforeTheFirstWait() {
        XCTAssertNil(settledTurn([]))
        XCTAssertNil(settledTurn(Array(repeating: 1, count: 8)))
    }
}
