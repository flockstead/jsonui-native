import XCTest

/// ``BandCheck`` の判定（純粋な関数）。
final class BandCheckTests: XCTestCase {
    /// 幅 10、上の [band] 行を [bandColor]、その下を [below] で塗った絵（高さ 20）。帯の 1 行目の先頭 3 画素に状態バーの文字（黒）を置く。
    private func pixels(band: Int, bandColor: UInt32, below: UInt32) -> ScreenshotFile.Pixels {
        var bytes: [UInt8] = []
        for y in 0..<20 {
            for x in 0..<10 {
                let c: UInt32 = y == 0 && x < 3 ? 0x000000 : y < band ? bandColor : below
                bytes += [UInt8(c >> 16 & 0xFF), UInt8(c >> 8 & 0xFF), UInt8(c & 0xFF), 0xFF]
            }
        }
        return ScreenshotFile.Pixels(width: 10, height: 20, bytes: bytes)
    }

    /// #710 の形：帯は地の白、その下はすりガラスの見出し（灰色がかる。差 10 前後）。
    func testStepUnderStatusBarIsReported() {
        let found = BandCheck.check(pixels(band: 6, bandColor: 0xFFFFFF, below: 0xF2F2F5), bandHeight: 6)
        XCTAssertEqual(found.count, 1)
        XCTAssertTrue(found.first?.hasPrefix("状態バーの帯の段差: 帯 #FFFFFF、すぐ下 #F2F2F5") == true, "\(found)")
    }

    /// 見出しを帯まで塗った（直した後）：帯とすぐ下が同じ色なら通る。状態バーの文字は帯の色に数えない。
    func testSameColorPasses() {
        XCTAssertEqual(BandCheck.check(pixels(band: 6, bandColor: 0xF2F2F5, below: 0xF2F2F5), bandHeight: 6), [])
    }

    /// 差の境界（``BandCheck/maxStep`` = 4。4 は通り、5 で段差）。
    func testStepBoundary() {
        XCTAssertEqual(BandCheck.check(pixels(band: 6, bandColor: 0xFFFFFF, below: 0xFBFFFF), bandHeight: 6), [])
        XCTAssertEqual(BandCheck.check(pixels(band: 6, bandColor: 0xFFFFFF, below: 0xFAFFFF), bandHeight: 6).count, 1)
    }

    /// 帯の無い窓・帯の下に見る行が足りない絵は見ない。
    func testUndecidableWindowsAreSkipped() {
        let image = pixels(band: 6, bandColor: 0xFFFFFF, below: 0x000000)
        XCTAssertEqual(BandCheck.check(image, bandHeight: 0), [])
        XCTAssertEqual(BandCheck.check(image, bandHeight: 17), [])
    }

    /// 帯まで塗るつもりのノードだけを見る：すりガラスを指定無しで置いた・帯まで塗る指定を書いた。ただの色の見出しは見ない。
    func testOnlyHeadersMeantToPaintTheBandAreChecked() {
        XCTAssertNotNil(BandCheck.reason(["material": "thick"]))
        XCTAssertNotNil(BandCheck.reason(["material": "thick", "backgroundIgnoresSafeArea": "top"]))
        XCTAssertNotNil(BandCheck.reason(["background": "#FF5A1F", "backgroundIgnoresSafeArea": "all"]))
        XCTAssertNil(BandCheck.reason(["background": "#1F1F1F"]))
        XCTAssertNil(BandCheck.reason(["background": "#1F1F1F", "backgroundIgnoresSafeArea": "bottom"]))
    }

    /// 場所（`body.children.0`）から画面の JSON の props を引く。引けなければ nil。
    func testPropsAreFoundByLocation() {
        let screen: NSDictionary = ["body": ["type": "column", "children": [["type": "column", "props": ["material": "thick"]]]]]
        XCTAssertEqual(BandCheck.props(at: "body.children.0", in: screen)?["material"] as? String, "thick")
        XCTAssertNil(BandCheck.props(at: "body.children.1", in: screen))
        XCTAssertNil(BandCheck.props(at: "body", in: screen))
    }
}
