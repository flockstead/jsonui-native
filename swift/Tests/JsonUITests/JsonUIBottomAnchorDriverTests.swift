#if canImport(SwiftUI)
import JsonUICore
import XCTest
@testable import JsonUI

/// 下から並べる縦の `list`（仕様 14.1 節）で、SwiftUI から届く材料をコアへ渡し、動かし方に直す型。
/// 何をするかはコアの表（`schema/samples/lists/bottom-anchor.json`）で確かめるので、ここでは材料の振り分け
/// （見える高さ・末尾の項目の高さ・項目の変化だけが layout、ユーザーのスクロールとプログラムの動きの終わりだけが scrolled）と、
/// アニメーションの有無を見る。
final class JsonUIBottomAnchorDriverTests: XCTestCase {
    private typealias Geometry = JsonUIBottomAnchorDriver.Geometry

    /// 項目 20 個（高さ 60）を、高さ 300 の枠で下端まで送った形。
    private let bottom = Geometry(offset: 900, content: 1200, viewport: 300)

    /// iOS 18 以降（スクロールの段階が分かる）で、下端に開いた形。
    private func appeared() -> JsonUIBottomAnchorDriver {
        var driver = JsonUIBottomAnchorDriver()
        XCTAssertNil(driver.scrollPhase(user: false, touching: false, animating: false, now: 0))
        XCTAssertEqual(driver.entries(last: "19", count: 20, now: 0), .scroll(animated: false))
        // 初めて測った形で、もう一度下端に付ける（形を知らずに動かした分を正す）。
        XCTAssertEqual(driver.measured(bottom, now: 0.01), .scroll(animated: false))
        XCTAssertNil(driver.lastRow(key: "19", height: 60, now: 0.2))
        return driver
    }

    /// ユーザーが指で `offset` まで動かして離した（段階が分かるとき）。
    private func userScroll(_ driver: inout JsonUIBottomAnchorDriver, to geometry: Geometry, now: Double) {
        XCTAssertNil(driver.scrollPhase(user: true, touching: true, animating: false, now: now))
        XCTAssertNil(driver.measured(geometry, now: now + 0.01))
        XCTAssertNil(driver.scrollPhase(user: false, touching: false, animating: false, now: now + 0.02))
    }

    func testOpensAtTheBottomWithoutAnimation() {
        var driver = JsonUIBottomAnchorDriver()
        // 形を測る前に項目が並んでも、下端へ（アニメーションなし）。
        XCTAssertEqual(driver.entries(last: "19", count: 20, now: 0), .scroll(animated: false))
        // 項目が無い間は動かさない。
        var empty = JsonUIBottomAnchorDriver()
        XCTAssertNil(empty.entries(last: nil, count: 0, now: 0))
        XCTAssertNil(empty.measured(bottom, now: 0))
    }

    func testAppendAtTheBottomAnimatesAndGrowthDuringItWaitsUntilTheEnd() {
        var driver = appeared()
        XCTAssertEqual(driver.entries(last: "20", count: 21, now: 1), .scroll(animated: true))
        // 足した項目の最初の高さでは動かさない（項目の変化で動かした）。
        XCTAssertNil(driver.lastRow(key: "20", height: 60, now: 1.01))
        // アニメーションの途中で伸びた（ストリーミングで 1 文字ずつ伸びる）: 伸びるたびには動かし直さない。
        XCTAssertNil(driver.lastRow(key: "20", height: 80, now: 1.05))
        XCTAssertNil(driver.lastRow(key: "20", height: 100, now: 1.1))
        XCTAssertNil(driver.measured(Geometry(offset: 960, content: 1300, viewport: 300), now: 1.12))
        // アニメーションが終わったら、1 回だけアニメーションなしで付け直す。
        XCTAssertEqual(driver.tick(now: 1.5), .scroll(animated: false))
        XCTAssertNil(driver.tick(now: 1.6))
        // その後に伸びたら（同じ項目）、アニメーションなしで付けたまま。
        XCTAssertEqual(driver.lastRow(key: "20", height: 140, now: 3), .scroll(animated: false))
    }

    /// 前に項目が入っても位置を保つ処理が、下端へ動かすほうに任せるか（下端に付いていて、触っておらず、プログラムで動かしていない）。
    func testFollowsEntriesOnlyWhenAttachedIdleAndNotMovedByProgram() {
        var driver = appeared()
        XCTAssertTrue(driver.followsEntries(now: 1))
        // 指で触っている間は、下端にいても動かさない（位置を保つほうが動かす）。
        driver.dragging(true)
        XCTAssertFalse(driver.followsEntries(now: 1))
        driver.dragging(false)
        // JSON の scrollTo で先頭へ動かしている間は、下端にいるとみなしたままでも任せない（動き終わりに止まった位置で決める）。
        let until = driver.programmaticMove(animated: false, now: 2)
        XCTAssertFalse(driver.followsEntries(now: 2.01))
        XCTAssertTrue(driver.followsEntries(now: until + 0.01))
        // 上へ戻して読んでいる間は任せない。
        userScroll(&driver, to: Geometry(offset: 0, content: 1200, viewport: 300), now: 3)
        XCTAssertFalse(driver.followsEntries(now: 4))
    }

    func testContentLengthAloneDoesNotLayout() {
        var driver = appeared()
        // 上の方の項目の高さを見積もり直して、中身の長さだけが変わった（ユーザーが上へ読んでいる途中など）。動かさない。
        XCTAssertNil(driver.measured(Geometry(offset: 900, content: 1500, viewport: 300), now: 2))
        XCTAssertNil(driver.measured(Geometry(offset: 900, content: 1100, viewport: 300), now: 2.5))
        // 分からない（iOS 16・17）ときも同じ。
        var fallback = JsonUIBottomAnchorDriver()
        _ = fallback.entries(last: "19", count: 20, now: 0)
        _ = fallback.measured(bottom, now: 0.01)
        XCTAssertNil(fallback.measured(Geometry(offset: 900, content: 1500, viewport: 300), now: 2))
    }

    func testViewportShrinkKeepsTheBottomWithoutAnimation() {
        var driver = appeared()
        // キーボードが出た（見える高さが縮み、余白も増える。ユーザーのスクロールではない）。
        XCTAssertEqual(
            driver.measured(Geometry(offset: 900, content: 1536, viewport: 300, insets: 336), now: 2),
            .scroll(animated: false)
        )
        var shrink = appeared()
        XCTAssertEqual(shrink.measured(Geometry(offset: 900, content: 1200, viewport: 200), now: 2), .scroll(animated: false))
        // 分からない（iOS 16・17）ときも、見える高さの変化に伴う位置の変化はユーザーのものとしない。
        var fallback = JsonUIBottomAnchorDriver()
        _ = fallback.entries(last: "19", count: 20, now: 0)
        _ = fallback.measured(bottom, now: 0.01)
        XCTAssertEqual(
            fallback.measured(Geometry(offset: 880, content: 1200, viewport: 200), now: 2),
            .scroll(animated: false)
        )
        XCTAssertTrue(fallback.anchor.atBottom)
    }

    func testUserScrollUpStopsFollowing() {
        var driver = appeared()
        userScroll(&driver, to: Geometry(offset: 700, content: 1200, viewport: 300), now: 2)
        XCTAssertFalse(driver.anchor.atBottom)
        XCTAssertNil(driver.entries(last: "20", count: 21, now: 3))
        XCTAssertNil(driver.lastRow(key: "20", height: 60, now: 3.01))
        XCTAssertNil(driver.lastRow(key: "20", height: 90, now: 3.1))
        // 下端へ戻したら、また付ける。
        userScroll(&driver, to: Geometry(offset: 985, content: 1290, viewport: 300), now: 4)
        XCTAssertEqual(driver.entries(last: "21", count: 22, now: 5), .scroll(animated: true))
    }

    func testScrollToTopStopsFollowingAndScrollToBottomFollowsAgain() {
        var driver = appeared()
        // JSON の scrollTo で上端へ（アニメーションあり）。動いている間の位置は渡さず、項目が来ても動かさない。
        let until = driver.programmaticMove(animated: true, now: 2)
        XCTAssertNil(driver.measured(Geometry(offset: 400, content: 1200, viewport: 300), now: 2.1))
        XCTAssertTrue(driver.anchor.atBottom)
        XCTAssertNil(driver.entries(last: "20", count: 21, now: 2.2))
        XCTAssertNil(driver.measured(Geometry(offset: 0, content: 1260, viewport: 300), now: 2.3))
        XCTAssertNil(driver.tick(now: 2.31))
        // 動き終わったら、止まった位置（上端）を 1 回だけ渡す。下端にいないので、保留した layout も動かさない。
        XCTAssertNil(driver.tick(now: until))
        XCTAssertFalse(driver.anchor.atBottom)
        XCTAssertNil(driver.entries(last: "21", count: 22, now: 3))
        // scrollTo で下端へ（アニメーションなし）。止まった位置が下端なので、次の項目から追い直す。
        let back = driver.programmaticMove(animated: false, now: 4)
        XCTAssertNil(driver.measured(Geometry(offset: 1020, content: 1320, viewport: 300), now: 4.01))
        XCTAssertNil(driver.tick(now: back))
        XCTAssertTrue(driver.anchor.atBottom)
        XCTAssertEqual(driver.entries(last: "22", count: 23, now: 5), .scroll(animated: true))
    }

    func testSystemAnimationFeedsItsEndPosition() {
        // ステータスバーのタップ（ここで動かしていないアニメーション）で上端へ: 止まった位置で追うのをやめる。
        var driver = appeared()
        XCTAssertNil(driver.scrollPhase(user: false, touching: false, animating: true, now: 2))
        XCTAssertNil(driver.measured(Geometry(offset: 0, content: 1200, viewport: 300), now: 2.2))
        XCTAssertNil(driver.entries(last: "20", count: 21, now: 2.3))
        XCTAssertTrue(driver.anchor.atBottom)
        XCTAssertNil(driver.scrollPhase(user: false, touching: false, animating: false, now: 2.4))
        XCTAssertFalse(driver.anchor.atBottom)
        XCTAssertNil(driver.entries(last: "21", count: 22, now: 3))
        // ここで動かしたアニメーションの段階は、プログラムの動きとしない（追い続ける）。
        var own = appeared()
        XCTAssertEqual(own.entries(last: "20", count: 21, now: 1), .scroll(animated: true))
        XCTAssertNil(own.scrollPhase(user: false, touching: false, animating: true, now: 1.01))
        XCTAssertNil(own.measured(Geometry(offset: 960, content: 1260, viewport: 300), now: 1.2))
        XCTAssertNil(own.scrollPhase(user: false, touching: false, animating: false, now: 1.3))
        XCTAssertTrue(own.anchor.atBottom)
    }

    func testFallbackTreatsOffsetChangesAsUserScrollsExceptRightAfterAMove() {
        // 分からない（iOS 16・17）とき: ここで動かした直後の位置の変化は渡さず、その後の変化はユーザーのものとする。
        var fallback = JsonUIBottomAnchorDriver()
        _ = fallback.entries(last: "19", count: 20, now: 0)
        _ = fallback.measured(Geometry(offset: 0, content: 1200, viewport: 300), now: 0.01)
        XCTAssertNil(fallback.measured(bottom, now: 0.05))
        XCTAssertTrue(fallback.anchor.atBottom)
        XCTAssertNil(fallback.measured(Geometry(offset: 600, content: 1200, viewport: 300), now: 1))
        XCTAssertFalse(fallback.anchor.atBottom)
    }

    func testTouchingHoldsThePosition() {
        var driver = appeared()
        XCTAssertNil(driver.scrollPhase(user: true, touching: true, animating: false, now: 2))
        // 下端にいるまま少し引いている間に項目が来ても、動かさない。
        XCTAssertNil(driver.measured(Geometry(offset: 890, content: 1200, viewport: 300), now: 2))
        XCTAssertNil(driver.entries(last: "20", count: 21, now: 2.1))
        XCTAssertNil(driver.lastRow(key: "20", height: 60, now: 2.2))
        XCTAssertNil(driver.measured(Geometry(offset: 890, content: 1260, viewport: 300), now: 2.3))
        XCTAssertNil(driver.scrollPhase(user: false, touching: false, animating: false, now: 2.5))
        // 離した後は下端から離れているので、次の項目も追わない。
        XCTAssertNil(driver.entries(last: "21", count: 22, now: 3))
    }

    @MainActor
    func testEmptiedThenRefilledOpensAtTheBottomWithoutAnimation() {
        let box = JsonUIBottomAnchorBox()
        var moves: [Bool] = []
        box.scroll = { moves.append($0) }
        box.update { driver, now in driver.entries(last: "19", count: 20, now: now) }
        box.update { driver, now in driver.measured(self.bottom, now: now) }
        XCTAssertEqual(moves, [false, false])
        // 項目が無くなった（並びが消え、箱を空に戻す）。
        box.update { driver, now in driver.entries(last: nil, count: 0, now: now) }
        box.reset()
        XCTAssertNil(box.driver.geometry)
        // また並んだら、初めてと同じく下端へアニメーションなしで。
        box.update { driver, now in driver.entries(last: "19", count: 20, now: now) }
        XCTAssertEqual(moves, [false, false, false])
    }

    // MARK: - 開いたときの先頭の判定（onStartReached）

    /// 下端へ合わせ終えるまでは止める: 項目が来る前・動かした分が届く前・届いた形がまだ上端にあるとき。
    func testHoldsStartUntilPlacedAtTheBottom() {
        var driver = JsonUIBottomAnchorDriver()
        XCTAssertTrue(driver.holdsStart(now: 0))
        XCTAssertEqual(driver.entries(last: "19", count: 20, now: 0), .scroll(animated: false))
        XCTAssertTrue(driver.holdsStart(now: 0.05))
        // 動かす前の形（上端）が届いた: 下端へ付け直す。まだ止める。
        XCTAssertEqual(driver.measured(Geometry(offset: 0, content: 1200, viewport: 300), now: 0.06), .scroll(animated: false))
        XCTAssertTrue(driver.holdsStart(now: 0.1))
        // 動かした分が届き終わる前の下端の形は数えない（cap-1）。
        XCTAssertNil(driver.measured(bottom, now: 0.15))
        XCTAssertTrue(driver.holdsStart(now: 0.15))
        // 届き終わった後に確かめると、合わせ終えた（cap）。
        XCTAssertNil(driver.tick(now: 0.16))
        XCTAssertFalse(driver.holdsStart(now: 0.16))
        // 一度合わせ終えたら、上へスクロールしても止めない。
        userScroll(&driver, to: Geometry(offset: 0, content: 1200, viewport: 300), now: 1)
        XCTAssertFalse(driver.holdsStart(now: 1.1))
    }

    /// 見える高さが 0 の形は、下端にあっても数えない（窓に置かれる前の形）。
    func testZeroViewportDoesNotCountAsPlaced() {
        var driver = JsonUIBottomAnchorDriver()
        XCTAssertEqual(driver.entries(last: "19", count: 20, now: 0), .scroll(animated: false))
        _ = driver.measured(Geometry(offset: 0, content: 0, viewport: 0), now: 0.2)
        XCTAssertTrue(driver.holdsStart(now: 0.2))
    }

    /// 下端に合わせ終えたと測れなくても、初めて動かしてから placementLimit たてば止めない（境界は >=）。
    func testPlacementLimitLiftsTheHold() {
        var driver = JsonUIBottomAnchorDriver()
        XCTAssertEqual(driver.entries(last: "19", count: 20, now: 1), .scroll(animated: false))
        let limit = 1 + JsonUIBottomAnchorDriver.placementLimit
        XCTAssertTrue(driver.holdsStart(now: limit - 0.001))
        XCTAssertFalse(driver.holdsStart(now: limit))
        XCTAssertNil(driver.tick(now: limit))
        XCTAssertFalse(driver.holdsStart(now: limit + 1))
    }

    /// 中身が枠より短い（先頭まで見えている）なら、届いた形で合わせ終え、先頭の判定を始める。
    func testShortListIsPlacedRightAway() {
        var driver = JsonUIBottomAnchorDriver()
        XCTAssertEqual(driver.entries(last: "2", count: 3, now: 0), .scroll(animated: false))
        _ = driver.measured(Geometry(offset: 0, content: 180, viewport: 300), now: 0.01)
        XCTAssertNil(driver.tick(now: 0.2))
        XCTAssertFalse(driver.holdsStart(now: 0.2))
    }
}
#endif
