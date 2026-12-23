#if canImport(CoreGraphics)
import CoreGraphics
import Foundation
@testable import MiniSVG
import XCTest

/// 共有の表 `svg/tables/render.json` を CoreGraphics で描いて画素を比べる。Android の `SvgCanvasTest` と同じ表・同じ比べ方。
final class SVGRenderTests: XCTestCase {
    private static let tables = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("tables")

    func testRenderTable() throws {
        let data = try Data(contentsOf: SVGRenderTests.tables.appendingPathComponent("render.json"))
        let table = try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? [String: Any])
        let cases = try XCTUnwrap(table["cases"] as? [[String: Any]])
        XCTAssertGreaterThan(cases.count, 5)
        for c in cases {
            let name = try XCTUnwrap(c["name"] as? String)
            let svg = try XCTUnwrap(c["svg"] as? String, name)
            let size = try XCTUnwrap(c["size"] as? [Int], name)
            let result = SVGDocument.parse(Data(svg.utf8))
            let doc = try XCTUnwrap(result.document, "\(name): \(result.issues)")
            XCTAssertEqual(result.issues, [], name)
            // drawSize があれば、画像（size）のうちその大きさだけに描く（はみ出さないかを見る）。
            let drawSize = c["drawSize"] as? [Int] ?? size
            let image = try render(doc, width: size[0], height: size[1], drawWidth: drawSize[0], drawHeight: drawSize[1])
            for p in try XCTUnwrap(c["pixels"] as? [[Any]], name) {
                let x = try XCTUnwrap(p[0] as? Int, name)
                let y = try XCTUnwrap(p[1] as? Int, name)
                let expect = try XCTUnwrap(p[2] as? String, name)
                let tolerance = try p.count > 3 ? XCTUnwrap(p[3] as? Int, name) : 4
                XCTAssertEqual(expect.utf8.count, 9, name)
                let actual = image.color(x, y)
                XCTAssertTrue(Self.close(actual, expect, tolerance), "\(name): (\(x), \(y)) expected \(expect), got \(Self.hex(actual))")
            }
        }
    }

    /// 上が y = 0 の RGBA の画像に描く。
    private func render(_ doc: SVGDocument, width: Int, height: Int, drawWidth: Int, drawHeight: Int) throws -> Image {
        let space = try XCTUnwrap(CGColorSpace(name: CGColorSpace.sRGB))
        let context = try XCTUnwrap(CGContext(
            data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4, space: space,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ))
        context.clear(CGRect(x: 0, y: 0, width: width, height: height))
        // CoreGraphics の画像は下が y = 0 なので、上を 0 にそろえる。
        context.translateBy(x: 0, y: CGFloat(height))
        context.scaleBy(x: 1, y: -1)
        doc.draw(in: context, size: CGSize(width: drawWidth, height: drawHeight))
        let bytes = try XCTUnwrap(context.data).bindMemory(to: UInt8.self, capacity: width * height * 4)
        return Image(pixels: Array(UnsafeBufferPointer(start: bytes, count: width * height * 4)), width: width)
    }

    private struct Image {
        let pixels: [UInt8]
        let width: Int

        /// アルファを掛けていない RGBA（画像の y は上から。bitmap の行の並びは上から）。
        func color(_ x: Int, _ y: Int) -> [Int] {
            let i = (y * width + x) * 4
            let a = Int(pixels[i + 3])
            guard a > 0 else { return [0, 0, 0, 0] }
            return (0..<3).map { min(255, (Int(pixels[i + $0]) * 255 + a / 2) / a) } + [a]
        }
    }

    private static func close(_ actual: [Int], _ expect: String, _ tolerance: Int) -> Bool {
        let digits = Array(expect.utf8.dropFirst())
        let e = stride(from: 0, to: 8, by: 2).map { Int(String(decoding: digits[$0..<($0 + 2)], as: UTF8.self), radix: 16) ?? -1 }
        if e[3] == 0 { return abs(actual[3]) <= tolerance }
        return zip(actual, e).allSatisfy { abs($0 - $1) <= tolerance }
    }

    private static func hex(_ c: [Int]) -> String { "#" + c.map { String(format: "%02X", $0) }.joined() }
}
#endif
