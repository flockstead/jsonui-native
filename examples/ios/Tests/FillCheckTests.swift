import XCTest

/// ``FillCheck`` の判定（純粋な関数。Android の `FillCheckTest` と同じ例）。
final class FillCheckTests: XCTestCase {
    private let ground: UInt32 = 0x121212
    private let swatch = CGRect(x: 15, y: 15, width: 10, height: 10)

    /// 40 × 40 を地 [ground] で塗り、[swatch]（10 × 10）の中を [fill]、縁の 1 画素を [border] で塗った絵。[visible] 個までの縁だけ塗る。
    private func pixels(_ fill: UInt32, border: UInt32, visible: Int = .max) -> ScreenshotFile.Pixels {
        var bytes: [UInt8] = []
        var drawn = 0
        for i in 0..<1600 {
            let x = i % 40
            let y = i / 40
            let c: UInt32
            if !(15..<25).contains(x) || !(15..<25).contains(y) {
                c = ground
            } else if (x == 15 || x == 24 || y == 15 || y == 24) && drawn < visible {
                c = border
                drawn += 1
            } else {
                c = fill
            }
            bytes += [UInt8(c >> 16 & 0xFF), UInt8(c >> 8 & 0xFF), UInt8(c & 0xFF), 0xFF]
        }
        return ScreenshotFile.Pixels(width: 40, height: 40, bytes: bytes)
    }

    private func node(_ location: String, _ bounds: CGRect, fill: UInt32? = 0x1F1F1F, alpha: Double = 1, type: String = "column") -> ContrastCheck.Node {
        ContrastCheck.Node(location: location, type: type, bounds: bounds, fill: fill.map { ContrastCheck.Ink(rgb: $0, alpha: alpha) }, id: location)
    }

    private func check(_ image: ScreenshotFile.Pixels, bounds: CGRect? = nil) -> [String] {
        FillCheck.check([node("swatch", bounds ?? swatch)], pixels: image, scale: 1)
    }

    /// #763 の形：ダークで黒の色の丸（#1F1F1F）の縁を `@color/shopLine`（#333333）で描き、地 #121212 に溶けた。
    func testDarkSwatchWithDarkBorderIsReported() {
        let found = check(pixels(0x1F1F1F, border: 0x333333))
        XCTAssertEqual(found.count, 1)
        XCTAssertTrue(found.first?.hasPrefix("地に溶けた塗り: column #swatch（地 #121212") == true, "\(found)")
    }

    /// 直した後（縁を `@color/shopSub` の #A6A6A6）：塗りが溶けても縁で見分けられる。
    func testDarkSwatchWithGrayBorderPasses() {
        XCTAssertEqual(check(pixels(0x1F1F1F, border: 0xA6A6A6)), [])
    }

    func testBrightFillPasses() {
        XCTAssertEqual(check(pixels(0xE0455A, border: 0xE0455A)), [])
    }

    /// 見分けられる画素の割合の境界（``ContrastCheck/minVisibleShare`` = 10%。100 画素の 9・10 個）。
    func testVisibleShareBoundary() {
        XCTAssertEqual(check(pixels(ground, border: 0xFFFFFF, visible: 9)).count, 1)
        XCTAssertEqual(check(pixels(ground, border: 0xFFFFFF, visible: 10)).count, 0)
    }

    /// 小さすぎる箱と、輪が取れない箱（絵いっぱい）は見ない。
    func testUndecidableFillsAreSkipped() {
        XCTAssertEqual(check(pixels(ground, border: ground), bounds: CGRect(x: 15, y: 15, width: 4, height: 5)), [])
        let full = ScreenshotFile.Pixels(width: 10, height: 10, bytes: Array(repeating: 0x12, count: 400))
        XCTAssertNil(FillCheck.visibleShare(full, in: CGRect(x: 0, y: 0, width: 10, height: 10)))
    }

    /// 見るのは、中にノードの無い 1 色の不透明な塗りの箱（column・row・stack）だけ（文字の地の塗り・カード・半透明・塗りの無い箱・画像の上・パネルのある画面は見ない）。
    func testOnlyOpaqueLeafFillsAreChecked() {
        let melted = pixels(ground, border: ground)
        let card = node("card", CGRect(x: 0, y: 0, width: 40, height: 40))
        let inner = node("inner", CGRect(x: 2, y: 2, width: 8, height: 8), fill: nil)
        let clear = node("clear", swatch, alpha: 0)
        let plain = node("plain", swatch, fill: nil)
        XCTAssertEqual(FillCheck.check([card, inner, clear, plain], pixels: melted, scale: 1), [])
        let dot = node("dot", swatch)
        XCTAssertEqual(FillCheck.check([dot], pixels: melted, scale: 1).count, 1)
        XCTAssertEqual(FillCheck.check([node("chip", swatch, type: "text")], pixels: melted, scale: 1), [])
        XCTAssertEqual(FillCheck.check([dot, node("photo", CGRect(x: 10, y: 10, width: 20, height: 20), fill: nil, type: "image")], pixels: melted, scale: 1).count, 0)
        XCTAssertEqual(FillCheck.check([dot, node("sheet", .zero, fill: nil, type: "panel")], pixels: melted, scale: 1), [])
    }
}
