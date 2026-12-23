import UIKit
import XCTest

/// スクショの比べ方（``ScreenshotFile``）の境目。許す画素の数の前後と、大きさが違うとき、OS のバーの上の許す色の差の前後。
@MainActor
final class ScreenshotFileTests: XCTestCase {
    func testAcceptsUpToAllowedPixels() {
        let cap = ScreenshotFile.allowedPixels
        XCTAssertTrue(ScreenshotFile.accepts(0))
        XCTAssertTrue(ScreenshotFile.accepts(cap - 1))
        XCTAssertTrue(ScreenshotFile.accepts(cap))
        XCTAssertFalse(ScreenshotFile.accepts(cap + 1))
    }

    func testRejectsDifferentSize() {
        XCTAssertFalse(ScreenshotFile.accepts(-1))
    }

    /// バイトまで同じ画像は 0（速く返す道）。1 画素だけ許す差を超えれば 1、大きさが違えば -1（速く返す道で比べを緩めない）。
    func testIdenticalBytesAndSingleDifference() throws {
        let base = try XCTUnwrap(ScreenshotFile.pixels(Self.image(left: 100, right: 100)))
        XCTAssertEqual(ScreenshotFile.differingPixels(base, base), 0)
        var bytes = base.bytes
        bytes[0] = bytes[0] > 127 ? bytes[0] - 50 : bytes[0] + 50
        let one = ScreenshotFile.Pixels(width: base.width, height: base.height, bytes: bytes)
        XCTAssertEqual(ScreenshotFile.differingPixels(base, one), 1)
        let empty = ScreenshotFile.Pixels(width: 0, height: 0, bytes: [])
        XCTAssertEqual(ScreenshotFile.differingPixels(base, empty), -1)
    }

    /// 8×4 画素（4×2 pt）の画像の左半分（2×2 pt = 16 画素）を OS のバーとし、左右を別の差だけずらして比べる。
    func testBarsAllowLargerColorDifference() {
        let bar = [CGRect(x: 0, y: 0, width: 2, height: 2)]
        let base = Self.image(left: 100, right: 100)
        let barCap = ScreenshotFile.barTolerance
        let cap = ScreenshotFile.tolerance
        XCTAssertEqual(ScreenshotFile.differingPixels(base, Self.image(left: 100 + barCap - 1, right: 100), bars: bar), 0)
        XCTAssertEqual(ScreenshotFile.differingPixels(base, Self.image(left: 100 + barCap, right: 100), bars: bar), 0)
        XCTAssertEqual(ScreenshotFile.differingPixels(base, Self.image(left: 100 + barCap + 1, right: 100), bars: bar), 16)
        // バーの外は今までどおり
        XCTAssertEqual(ScreenshotFile.differingPixels(base, Self.image(left: 100, right: 100 + cap), bars: bar), 0)
        XCTAssertEqual(ScreenshotFile.differingPixels(base, Self.image(left: 100, right: 100 + cap + 1), bars: bar), 16)
        // バーが無ければ、左も今までどおり
        XCTAssertEqual(ScreenshotFile.differingPixels(base, Self.image(left: 100 + cap + 1, right: 100)), 16)
        XCTAssertEqual(ScreenshotFile.differingPixels(base, Self.image(left: 100 + cap + 1, right: 100), bars: []), 16)
    }

    /// 2 つ目の期待画像を書くかの判定（`barLimit: .max`）: バーの上はどれだけ違っても数えず、バーの外は今までどおり数える（#299）。
    func testBarLimitMaxIgnoresOnlyTheBars() throws {
        let bar = [CGRect(x: 0, y: 0, width: 2, height: 2)]
        let base = try XCTUnwrap(ScreenshotFile.pixels(Self.image(left: 0, right: 100)))
        let barOnly = try XCTUnwrap(ScreenshotFile.pixels(Self.image(left: 255, right: 100)))
        let outside = try XCTUnwrap(ScreenshotFile.pixels(Self.image(left: 0, right: 100 + ScreenshotFile.tolerance + 1)))
        XCTAssertEqual(ScreenshotFile.differingPixels(base, barOnly, bars: bar, barLimit: .max), 0)
        XCTAssertEqual(ScreenshotFile.differingPixels(base, barOnly, bars: bar), 16)
        XCTAssertEqual(ScreenshotFile.differingPixels(base, outside, bars: bar, barLimit: .max), 16)
        // バーが無ければ緩めない
        XCTAssertEqual(ScreenshotFile.differingPixels(base, barOnly, bars: [], barLimit: .max), 16)
    }

    /// 画像の外にはみ出したバー・空のバーでも落ちず、重なった所だけを緩める。
    func testBarsOutsideTheImageAreClipped() {
        let limits = ScreenshotFile.toleranceMap(
            width: 8, height: 4,
            bars: [CGRect(x: 3, y: -5, width: 10, height: 6), CGRect(x: 1, y: 1, width: 0, height: 0)]
        )
        let relaxed = UInt8(ScreenshotFile.barTolerance)
        let normal = UInt8(ScreenshotFile.tolerance)
        // x 6〜7 画素、y 0〜1 画素だけがバーの上
        for y in 0..<4 {
            for x in 0..<8 {
                XCTAssertEqual(limits[y * 8 + x], x >= 6 && y < 2 ? relaxed : normal, "(\(x), \(y))")
            }
        }
    }

    /// 左 4 画素・右 4 画素の列を、それぞれ灰色 `left`・`right` で塗った 8×4 画素の画像。
    private static func image(left: Int, right: Int) -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        format.preferredRange = .standard
        return UIGraphicsImageRenderer(size: CGSize(width: 8, height: 4), format: format).image { context in
            for (x, value) in [(0, left), (4, right)] {
                let gray = CGFloat(value) / 255
                context.cgContext.setFillColor(CGColor(srgbRed: gray, green: gray, blue: gray, alpha: 1))
                context.cgContext.fill(CGRect(x: x, y: 0, width: 4, height: 4))
            }
        }
    }
}
