import XCTest
@testable import JsonUI
@testable import JsonUICore

/// 貼り付く子のある縦の `scroll` で `scrollTo` の止める位置を決める純粋な関数（``JsonUIStickyStop``）のテスト（#470）。
final class JsonUIStickyStopTests: XCTestCase {
    /// 0: 見出しの無いかたまりの子、1: 見出し（子 2・3）、4: 子の無い見出し、5: 見出し（子 6）。
    private let sections = [
        JsonUIScrollSection(header: nil, rows: [0]),
        JsonUIScrollSection(header: 1, rows: [2, 3]),
        JsonUIScrollSection(header: 4, rows: []),
        JsonUIScrollSection(header: 5, rows: [6]),
    ]

    private func stop(_ index: Int, inset: Double = 10, heights: [Int: Double] = [1: 40, 4: 30, 5: 50]) -> JsonUIStickyStop {
        JsonUIStickyStop.target(of: index, sections: sections, inset: inset, headerHeights: heights)
    }

    func testHeaderWithRowsGoesToFirstRowBelowInsetAndHeader() {
        XCTAssertEqual(stop(1), JsonUIStickyStop(index: 2, offset: 50))
        XCTAssertEqual(stop(5), JsonUIStickyStop(index: 6, offset: 60))
    }

    func testRowStopsBelowItsHeader() {
        XCTAssertEqual(stop(2), JsonUIStickyStop(index: 2, offset: 50))
        XCTAssertEqual(stop(3), JsonUIStickyStop(index: 3, offset: 50))
        XCTAssertEqual(stop(6), JsonUIStickyStop(index: 6, offset: 60))
    }

    /// 子の無い見出しも、`stickyInset` だけ手前に止める（見出しの高さは足さない。仕様 9 節。Compose と同じ。#529）。
    func testHeaderWithoutRowsStopsAtInset() {
        XCTAssertEqual(stop(4), JsonUIStickyStop(index: 4, offset: 10))
        XCTAssertEqual(stop(4, inset: 0), JsonUIStickyStop(index: 4, offset: 0))
    }

    /// 子の無い見出しへ動かした後、見出しが固定のヘッダー（高さ `stickyInset`）の裏に隠れない（#529）。止めた位置のとき、
    /// OS の並びは見出し 4 を `stop.offset`、すぐ下の見出し 5 を `stop.offset + 30` に置く。コアの `stickyShifts` で見出し 4 を
    /// 描く位置を求めると、固定のヘッダーの下端より下にある。
    func testHeaderWithoutRowsIsDrawnBelowTheFixedHeaderAfterScrollingToIt() {
        let inset = 40.0
        let stop = stop(4, inset: inset)
        XCTAssertEqual(stop.index, 4)
        let top = stop.offset
        let frames: [Int: JsonUIScrollSpy.Frame] = [
            4: .init(top: top, bottom: top + 30),
            5: .init(top: top + 30, bottom: top + 80),
            6: .init(top: top + 80, bottom: top + 180),
        ]
        let shifts = JsonUIScrollSection.stickyShifts(headers: [1, 4, 5], frames: frames, inset: inset)
        let drawnTop = top + (shifts[4] ?? 0)
        XCTAssertGreaterThanOrEqual(drawnTop, inset, "見出し 4 の上端 \(drawnTop) が固定のヘッダーの下端 \(inset) より上（裏に潜る）")
    }

    /// 見出しそのものへ動かすときは、見出しの高さで `anchor` を出す（上端が表示域の上端から止める長さに来る）。
    func testAnchorForATargetTallerThanTheMarker() {
        // 枠 130・見出し 30: 上端は y × 100 に来る。
        XCTAssertEqual(JsonUIStickyStop.anchorY(offset: 25, viewport: 130, height: 30), 0.25)
        XCTAssertEqual(JsonUIStickyStop.anchorY(offset: 10, viewport: 30, height: 30), 0)
        XCTAssertEqual(JsonUIStickyStop.anchorY(offset: 200, viewport: 130, height: 30), 1)
    }

    func testRowWithoutHeaderStopsBelowInsetOnly() {
        XCTAssertEqual(stop(0), JsonUIStickyStop(index: 0, offset: 10))
        XCTAssertEqual(stop(0, inset: 0), JsonUIStickyStop(index: 0, offset: 0))
    }

    func testIndexNotInSectionsGoesToItselfAtTop() {
        XCTAssertEqual(stop(7), JsonUIStickyStop(index: 7, offset: 0))
        XCTAssertEqual(stop(-1), JsonUIStickyStop(index: -1, offset: 0))
        XCTAssertEqual(
            JsonUIStickyStop.target(of: 0, sections: [], inset: 10, headerHeights: [:]), JsonUIStickyStop(index: 0, offset: 0)
        )
    }

    func testUnmeasuredHeaderUsesTallestMeasuredHeader() {
        // 見出し 5 は描いていない（測れていない）。測れた中で最も高い 40 を使う。
        XCTAssertEqual(stop(6, heights: [1: 40, 4: 30]), JsonUIStickyStop(index: 6, offset: 50))
        XCTAssertEqual(stop(5, heights: [1: 40, 4: 30]), JsonUIStickyStop(index: 6, offset: 50))
    }

    func testNoMeasuredHeaderUsesZero() {
        XCTAssertEqual(stop(2, heights: [:]), JsonUIStickyStop(index: 2, offset: 10))
        XCTAssertEqual(stop(1, inset: 0, heights: [:]), JsonUIStickyStop(index: 2, offset: 0))
    }

    func testAnchorYForSmallViewports() {
        // 印の高さ 1pt で式を確かめる。枠が印より高くなければ上端。
        XCTAssertEqual(JsonUIStickyStop.anchorY(offset: 10, viewport: 0, height: 1), 0)
        XCTAssertEqual(JsonUIStickyStop.anchorY(offset: 10, viewport: 1, height: 1), 0)
        // 枠 2pt なら止められる長さは 1pt。それより長ければ下端。
        XCTAssertEqual(JsonUIStickyStop.anchorY(offset: 10, viewport: 2, height: 1), 1)
        XCTAssertEqual(JsonUIStickyStop.anchorY(offset: 0.5, viewport: 2, height: 1), 0.5)
        // 既定の印（1/64pt）では、枠が 1/64pt 以下なら上端。
        XCTAssertEqual(JsonUIStickyStop.anchorY(offset: 10, viewport: JsonUIStickyStop.markerHeight), 0)
    }

    func testAnchorYForOffsets() {
        // 印 1pt・枠 101pt なら止められる長さ（room）は 100pt。
        XCTAssertEqual(JsonUIStickyStop.anchorY(offset: 0, viewport: 101, height: 1), 0)
        XCTAssertEqual(JsonUIStickyStop.anchorY(offset: -5, viewport: 101, height: 1), 0)
        XCTAssertEqual(JsonUIStickyStop.anchorY(offset: 25, viewport: 101, height: 1), 0.25)
        XCTAssertEqual(JsonUIStickyStop.anchorY(offset: 100, viewport: 101, height: 1), 1)
        XCTAssertEqual(JsonUIStickyStop.anchorY(offset: 101, viewport: 101, height: 1), 1)
        // 既定の印（1/64pt）・枠 100.015625pt なら room は 100pt（2 進で割り切れる）。
        XCTAssertEqual(JsonUIStickyStop.anchorY(offset: 25, viewport: 100 + JsonUIStickyStop.markerHeight), 0.25)
    }

    func testAnchorYPlacesMarkerTopAtOffset() {
        // anchor は印の中の点を枠の同じ割合の点に合わせるので、印の上端は y × (枠 − 印) に来る。
        let viewport = 700.0
        let offset = 57.0
        let y = JsonUIStickyStop.anchorY(offset: offset, viewport: viewport)
        let markerTop = y * viewport - y * JsonUIStickyStop.markerHeight
        XCTAssertEqual(markerTop, offset, accuracy: 1e-9)
    }
}
