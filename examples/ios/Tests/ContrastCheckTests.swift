import XCTest

/// ``ContrastCheck`` の判定（純粋な関数。Android の `ContrastCheckTest` と同じ例）。
final class ContrastCheckTests: XCTestCase {
    private let white: UInt32 = 0xFFFFFF
    private let nearWhite: UInt32 = 0xF2F2F2
    private let black: UInt32 = 0x000000

    /// 40 × 20 を [fill] で塗り、先頭の [ink] 個の画素だけ [inkColor] にした絵。
    private func pixels(_ fill: UInt32, ink: Int = 0, inkColor: UInt32 = 0) -> ScreenshotFile.Pixels {
        var bytes: [UInt8] = []
        for i in 0..<800 {
            let c = i < ink ? inkColor : fill
            bytes += [UInt8(c >> 16 & 0xFF), UInt8(c >> 8 & 0xFF), UInt8(c & 0xFF), 0xFF]
        }
        return ScreenshotFile.Pixels(width: 40, height: 20, bytes: bytes)
    }

    private func text(_ label: String, _ rgb: UInt32?, alpha: Double = 1, bounds: CGRect = CGRect(x: 0, y: 0, width: 40, height: 20)) -> ContrastCheck.Node {
        ContrastCheck.Node(location: "body.children.0", type: "text", bounds: bounds, text: label, color: rgb.map { ContrastCheck.Ink(rgb: $0, alpha: alpha) })
    }

    private func check(_ nodes: [ContrastCheck.Node], _ image: ScreenshotFile.Pixels) -> [String] {
        ContrastCheck.check(nodes, pixels: image, scale: 1)
    }

    func testRatioFollowsWcag() {
        XCTAssertEqual(ContrastCheck.ratio(white, black), 21, accuracy: 0.01)
        XCTAssertEqual(ContrastCheck.ratio(white, white), 1)
    }

    /// #763 の形：白い文字を、ほぼ白の地に描いた。
    func testWhiteTextOnNearWhiteIsReported() {
        let found = check([text("NEW", white)], pixels(nearWhite, ink: 200, inkColor: white))
        XCTAssertEqual(found.count, 1)
        XCTAssertTrue(found.first?.hasPrefix("地に溶けた文字: 「NEW」") == true, "\(found)")
    }

    func testReadableTextPasses() {
        XCTAssertEqual(check([text("本文", black)], pixels(nearWhite, ink: 200, inkColor: black)), [])
    }

    /// 描かれていない文字（スクロールで隠れた所）は、地が文字の色と違えば通る。
    func testUndrawnTextOnDifferentBackgroundPasses() {
        XCTAssertEqual(check([text("隠れた", black)], pixels(white)), [])
    }

    /// 大きな 1 文字の丸い札：字の画素の方が多くても、地が見分けられれば通る。
    func testGlyphHeavyBadgePasses() {
        XCTAssertEqual(check([text("ゆ", white)], pixels(0x1F4FD0, ink: 600, inkColor: white)), [])
    }

    /// 濃さが同じでも色の違う文字は見分けられる（赤 #E0455A と青 #166FB9 は濃さの比 1.3）。
    func testHueContrastIsDistinguishable() {
        XCTAssertLessThan(ContrastCheck.ratio(0xE0455A, 0x166FB9), ContrastCheck.minRatio)
        XCTAssertEqual(check([text("よぞら", 0xE0455A)], pixels(0x166FB9, ink: 100, inkColor: 0xE0455A)), [])
        // 色の差の境界（48 は見分けられず、49 は見分けられる）。
        XCTAssertFalse(ContrastCheck.distinguishable(0x808080, 0x8080B0))
        XCTAssertTrue(ContrastCheck.distinguishable(0x808080, 0x8080B1))
    }

    /// 見分けられる画素の割合の境界（``ContrastCheck/minVisibleShare`` = 10%。800 画素の 79・80 個）。
    func testVisibleShareBoundary() {
        XCTAssertEqual(check([text("境", white)], pixels(white, ink: 79, inkColor: black)).count, 1)
        XCTAssertEqual(check([text("境", white)], pixels(white, ink: 80, inkColor: black)), [])
    }

    /// 半透明の文字は地に重ねた色で比べる（10% の黒は白の地に溶ける）。
    func testTranslucentTextIsBlendedOverBackground() {
        XCTAssertEqual(check([text("薄い", black, alpha: 0.1)], pixels(white)).count, 1)
    }

    /// 色を書いていない文字・画像の上・画面の外・空の文字・パネルのある画面は見ない。
    func testUndecidableTextsAreSkipped() {
        let plain = pixels(white)
        XCTAssertEqual(check([text("標準の色", nil)], plain), [])
        let image = ContrastCheck.Node(location: "body.children.1", type: "image", bounds: CGRect(x: 0, y: 0, width: 100, height: 100))
        XCTAssertEqual(check([text("写真の上", white), image], plain), [])
        XCTAssertEqual(check([text("外", white, bounds: CGRect(x: 50, y: 50, width: 40, height: 20))], plain), [])
        XCTAssertEqual(check([text(" ", white)], plain), [])
        let panel = ContrastCheck.Node(location: "body.children.2", type: "panel", bounds: .zero)
        XCTAssertEqual(check([text("幕の下", white), panel], plain), [])
    }

    /// スクロールする部品の外へ出た所は見ない（先祖の scroll の枠で切る）。境界は ``ContrastCheck/minAreaPixels``。
    func testClippedByScrollingAncestor() {
        let scroll = ContrastCheck.Node(location: "body", type: "scroll", bounds: CGRect(x: 0, y: 0, width: 40, height: 20))
        let below = ContrastCheck.Node(
            location: "body.children.0", type: "text", bounds: CGRect(x: 0, y: 20, width: 40, height: 20), text: "下",
            color: ContrastCheck.Ink(rgb: white)
        )
        XCTAssertEqual(check([scroll, below], pixels(white)), [])
        let area = CGFloat(ContrastCheck.minAreaPixels)
        let ink = ContrastCheck.Ink(rgb: white)
        XCTAssertNil(ContrastCheck.visibleShare(pixels(white), in: CGRect(x: 0, y: 0, width: area - 1, height: 1), color: ink))
        XCTAssertNotNil(ContrastCheck.visibleShare(pixels(white), in: CGRect(x: 0, y: 0, width: area, height: 1), color: ink))
    }
}
