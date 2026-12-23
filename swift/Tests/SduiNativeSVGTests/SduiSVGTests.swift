import Foundation
import XCTest
@testable import SduiNativeSVG
#if canImport(CoreGraphics)
import CoreGraphics
#endif

/// `schema/samples/image/svg-sniff.json`・`svg-size.json`。Kotlin 側（`SvgTableTest`）と同じ表・同じ判定。
final class SduiNativeSVGTests: XCTestCase {
    private static let samples = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent() // SduiNativeSVGTests
        .deletingLastPathComponent() // Tests
        .deletingLastPathComponent() // swift
        .deletingLastPathComponent() // repo root
        .appendingPathComponent("schema/samples/image")

    private func cases(_ name: String) throws -> [[String: Any]] {
        let data = try Data(contentsOf: Self.samples.appendingPathComponent(name))
        let root = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        return try XCTUnwrap(root["cases"] as? [[String: Any]])
    }

    func testSniff() throws {
        let cases = try cases("svg-sniff.json")
        XCTAssertGreaterThanOrEqual(cases.count, 20)
        for c in cases {
            let name = c["name"] as? String ?? "?"
            let data: Data
            if let text = c["text"] as? String {
                data = Data(text.utf8)
            } else {
                data = try XCTUnwrap(Data(base64Encoded: try XCTUnwrap(c["base64"] as? String, name)), name)
            }
            XCTAssertEqual(SduiNativeSVG.isSVG(data), try XCTUnwrap(c["expect"] as? Bool, name), name)
        }
    }

    func testSize() throws {
        let cases = try cases("svg-size.json")
        XCTAssertGreaterThanOrEqual(cases.count, 15)
        for c in cases {
            let name = c["name"] as? String ?? "?"
            let input = try XCTUnwrap(c["input"] as? [String: Any], name)
            func number(_ key: String) -> Double? { (input[key] as? NSNumber)?.doubleValue }
            let actual = svgPixelSize(
                width: number("width"), height: number("height"),
                viewBoxWidth: number("viewBoxWidth"), viewBoxHeight: number("viewBoxHeight"),
                density: try XCTUnwrap(number("density"), name), maxSide: Int(try XCTUnwrap(number("maxSide"), name))
            )
            XCTAssertTrue(c.keys.contains("expect"), name)
            let expected: SVGPixelSize? = if let e = c["expect"] as? [String: Any] {
                SVGPixelSize(
                    width: try XCTUnwrap((e["width"] as? NSNumber)?.intValue, name),
                    height: try XCTUnwrap((e["height"] as? NSNumber)?.intValue, name)
                )
            } else {
                nil
            }
            XCTAssertEqual(actual, expected, name)
        }
    }

    #if canImport(CoreGraphics)
    /// 左半分が赤、右半分が青の 20×10。
    private let halves = Data("""
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="10" viewBox="0 0 2 1">
      <rect x="0" y="0" width="1" height="1" fill="#ff0000"/>
      <rect x="1" y="0" width="1" height="1" fill="#0000ff"/>
    </svg>
    """.utf8)

    func testDrawsAtCssSizeTimesScale() throws {
        let image = try XCTUnwrap(SduiNativeSVG.decode(halves, scale: 2))
        XCTAssertEqual(image.width, 40)
        XCTAssertEqual(image.height, 20)
        XCTAssertEqual(try pixel(image, x: 5, y: 10), [255, 0, 0, 255])
        XCTAssertEqual(try pixel(image, x: 35, y: 10), [0, 0, 255, 255])
    }

    func testTopIsTop() throws {
        // 上半分が赤（上下が返っていないか）。
        let svg = Data("""
        <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="5" fill="#ff0000"/></svg>
        """.utf8)
        let image = try XCTUnwrap(SduiNativeSVG.decode(svg))
        XCTAssertEqual(try pixel(image, x: 5, y: 1), [255, 0, 0, 255])
        XCTAssertEqual(try pixel(image, x: 5, y: 8)[3], 0)
    }

    func testShrinksToMaxSide() throws {
        let image = try XCTUnwrap(SduiNativeSVG.decode(halves, scale: 100, maxSide: 64))
        XCTAssertEqual(image.width, 64)
        XCTAssertEqual(image.height, 32)
    }

    func testBrokenInputIsNil() {
        XCTAssertNil(SduiNativeSVG.decode(Data("<svg".utf8)))
        XCTAssertNil(SduiNativeSVG.decode(Data()))
        XCTAssertNil(SduiNativeSVG.decode(Data("not svg".utf8)))
        // SVG でない名前空間の <svg>（見分けは SVG とみなす）。描けるかは描く部品しだいだが、落ちない。
        _ = SduiNativeSVG.decode(Data(#"<svg xmlns="http://example.com/" width="1" height="1"/>"#.utf8))
        // 0 の width・height。
        XCTAssertNil(SduiNativeSVG.decode(Data(#"<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" viewBox="0 0 30 20"/>"#.utf8)))
    }

    func testNoSizeIsBrowserDefault() throws {
        // width・height・viewBox が無ければ、ブラウザと同じ 300×150。
        let image = try XCTUnwrap(SduiNativeSVG.decode(Data(#"<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>"#.utf8)))
        XCTAssertEqual(image.width, 300)
        XCTAssertEqual(image.height, 150)
    }

    /// 左上を原点にした (x, y) の RGBA（0〜255）。
    private func pixel(_ image: CGImage, x: Int, y: Int) throws -> [UInt8] {
        var bytes = [UInt8](repeating: 0, count: 4)
        let space = try XCTUnwrap(CGColorSpace(name: CGColorSpace.sRGB))
        let drawn: Bool = bytes.withUnsafeMutableBytes { buffer in
            guard let context = CGContext(
                data: buffer.baseAddress, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: space,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ) else { return false }
            // 1×1 の文脈に、(x, y) の画素が (0, 0) に来るよう画像をずらして描く（CGContext の原点は左下）。
            context.draw(image, in: CGRect(x: -x, y: -(image.height - 1 - y), width: image.width, height: image.height))
            return true
        }
        XCTAssertTrue(drawn)
        return bytes
    }
    #endif
}
