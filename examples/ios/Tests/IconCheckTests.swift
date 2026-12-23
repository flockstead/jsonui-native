import XCTest

/// ``IconCheck`` の判定（純粋な関数。Android の `IconCheckTest` と同じ例）。
final class IconCheckTests: XCTestCase {
    private let ground: UInt32 = 0x121212
    private let icon = CGRect(x: 10, y: 10, width: 20, height: 20)

    /// 40 × 40 を地 [ground] で塗り、[icon]（20 × 20 = 400 画素）の中の [stroke] 個の画素を [ink] で塗った絵（字形の代わり）。
    private func pixels(_ ink: UInt32, stroke: Int) -> ScreenshotFile.Pixels {
        var bytes: [UInt8] = []
        var drawn = 0
        for i in 0..<1600 {
            let x = i % 40
            let y = i / 40
            var c = ground
            if (10..<30).contains(x), (10..<30).contains(y), drawn < stroke {
                c = ink
                drawn += 1
            }
            bytes += [UInt8(c >> 16 & 0xFF), UInt8(c >> 8 & 0xFF), UInt8(c & 0xFF), 0xFF]
        }
        return ScreenshotFile.Pixels(width: 40, height: 40, bytes: bytes)
    }

    private func node(_ id: String, _ bounds: CGRect, type: String = "icon") -> ContrastCheck.Node {
        ContrastCheck.Node(location: id, type: type, bounds: bounds, id: id)
    }

    private func check(_ image: ScreenshotFile.Pixels) -> [String] {
        IconCheck.check([node("bell", icon)], pixels: image, scale: 1)
    }

    /// 地と同じ・近い色のアイコンは、字形を描いても見分けられない。
    func testIconInGroundColorIsReported() {
        let found = check(pixels(0x1A1A1A, stroke: 120))
        XCTAssertEqual(found.count, 1)
        XCTAssertTrue(found.first?.hasPrefix("地に溶けたアイコン: icon #bell（地 #121212") == true, "\(found)")
    }

    func testVisibleIconPasses() {
        XCTAssertEqual(check(pixels(0xF2F2F2, stroke: 120)), [])
    }

    /// 見分けられる画素の割合の境界（``IconCheck/minVisibleShare`` = 1%。400 画素の 3・4 個）と、何も描かない枠。
    func testVisibleShareBoundary() {
        XCTAssertEqual(check(pixels(0xFFFFFF, stroke: 0)).count, 1)
        XCTAssertEqual(check(pixels(0xFFFFFF, stroke: 3)).count, 1)
        XCTAssertEqual(check(pixels(0xFFFFFF, stroke: 4)).count, 0)
        XCTAssertEqual(check(pixels(0xFFFFFF, stroke: 5)).count, 0)
    }

    /// 見るのはアイコンだけ。画像の上のもの・パネルを置いた画面・OS のバーにかかるもの・切られた・押し縮められたものは見ない。
    func testOnlyIconsOutsideImagesAreChecked() {
        let melted = pixels(ground, stroke: 0)
        XCTAssertEqual(IconCheck.check([node("chip", icon, type: "text")], pixels: melted, scale: 1), [])
        XCTAssertEqual(IconCheck.check([node("bell", icon), node("photo", CGRect(x: 0, y: 0, width: 40, height: 40), type: "image")], pixels: melted, scale: 1), [])
        XCTAssertEqual(IconCheck.check([node("bell", icon), node("sheet", .zero, type: "panel")], pixels: melted, scale: 1), [])
        // OS のバーにかかるアイコンは見ない
        XCTAssertEqual(IconCheck.check([node("bell", icon)], pixels: melted, scale: 1, hidden: [CGRect(x: 0, y: 25, width: 40, height: 15)]), [])
        XCTAssertEqual(IconCheck.check([node("bell", icon)], pixels: melted, scale: 1, hidden: [CGRect(x: 0, y: 31, width: 40, height: 9)]).count, 1)
        // 押し縮められたもの（縦横が 1 割より食い違う）・窓に切られたものは見ない。9 割 5 分は見る
        XCTAssertEqual(IconCheck.check([node("bell", CGRect(x: 10, y: 10, width: 10, height: 20))], pixels: melted, scale: 1), [])
        XCTAssertEqual(IconCheck.check([node("bell", icon)], pixels: melted, scale: 1, viewport: CGRect(x: 0, y: 0, width: 20, height: 40)), [])
        XCTAssertEqual(IconCheck.check([node("bell", CGRect(x: 10, y: 10, width: 19, height: 20))], pixels: melted, scale: 1).count, 1)
    }
}
