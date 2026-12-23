#if canImport(SwiftUI)
import XCTest
@testable import JsonUI

/// スクロールの実の形から、動いた量と動かせる最大を決める関数（``JsonUIScrollExtent/from``）のテスト（#471）。
/// 値は、上下にバーのある画面（上の余白 64・下の余白 83・見えている高さ 784.33・中身の高さ 1304）で測ったもの。
final class JsonUIScrollExtentTests: XCTestCase {
    private func extent(_ contentOffset: Double, height: Double = 1304, visible: Double = 784.33) -> JsonUIScrollExtent? {
        .from(contentOffset: contentOffset, contentHeight: height, insetTop: 64, insetBottom: 83, visibleHeight: visible)
    }

    func testAtRestOffsetIsZero() throws {
        // 止まっているとき contentOffset は上の余白の分だけ負。動いた量は 0。
        XCTAssertEqual(try XCTUnwrap(extent(-64)).offset, 0, accuracy: 1e-9)
    }

    func testMaxOffsetIsReachedAtTheEnd() throws {
        // 末尾まで動かしたとき（contentOffset = 中身 + 下の余白 − 見えている高さ）、動いた量が最大と同じになる。
        let end = try XCTUnwrap(extent(1304 + 83 - 784.33))
        XCTAssertEqual(end.maxOffset, 1304 + 64 + 83 - 784.33, accuracy: 1e-9)
        XCTAssertEqual(end.offset, end.maxOffset, accuracy: 1e-9)
    }

    func testContentShorterThanViewportCannotMove() throws {
        XCTAssertEqual(extent(-64, height: 300)?.maxOffset, 0)
        // ちょうど収まる（中身 + 余白 = 見えている高さ）ときも 0。1pt はみ出すと 1。
        XCTAssertEqual(try XCTUnwrap(extent(-64, height: 784.33 - 147)).maxOffset, 0, accuracy: 1e-9)
        XCTAssertEqual(try XCTUnwrap(extent(-64, height: 784.33 - 146)).maxOffset, 1, accuracy: 1e-9)
    }

    func testEmptyContentAndEmptyViewport() {
        // 見えている高さが 0 以下（まだ置かれていない）なら nil（今までの式に任せる）。1pt でもあれば測る。
        XCTAssertNil(extent(0, height: 0, visible: 0))
        XCTAssertNil(extent(0, visible: -1))
        XCTAssertEqual(extent(-64, height: 0, visible: 1)?.maxOffset, 146)
        XCTAssertEqual(
            JsonUIScrollExtent.from(contentOffset: 0, contentHeight: 0, insetTop: 0, insetBottom: 0, visibleHeight: 1),
            JsonUIScrollExtent(offset: 0, maxOffset: 0)
        )
    }
}
#endif
