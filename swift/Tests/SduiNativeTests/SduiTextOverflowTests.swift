#if canImport(SwiftUI)
import SwiftUI
import XCTest
@testable import SduiNative
@testable import SduiNativeCore

/// `textOverflow: "clip"` と `textScaling`（仕様 12 節）。Compose の `SduiTextOverflowTest`・`SduiTextScalingTest` と同じ項目。
/// macOS は文字の大きさの設定で拡大しないので、`textScaling` は環境に渡した値を見る（拡大した絵は iOS の見本の画面で確かめる）。
@MainActor
final class SduiTextOverflowTests: XCTestCase {
    private static let long = "あいうえお かきくけこ さしすせそ たちつてと なにぬねの はひふへほ"

    /// 幅 200 の画面に `text` を置いた枠と、行（y）ごとの黒い画素の数。
    private func draw(_ props: String, type: String = "text") throws -> (frame: CGRect, ink: [Int]) {
        let key = type == "button" ? "title" : "text"
        let document = try SduiDocument.parse("""
        {"body":{"type":"column","props":{"width":200,"height":200,"background":"#FFFFFF"},"children":[
          {"type":"\(type)","id":"t","props":{"\(key)":"\(Self.long)","fontSize":16,"padding":0,"color":"#000000","background":"#FFFFFF"\(props)}}]}}
        """)
        XCTAssertEqual(document.issues, [])
        let recorder = SduiFrameRecorder()
        let renderer = ImageRenderer(content: SduiView(document: document).environment(\.sduiFrameRecorder, recorder).frame(width: 200, height: 200))
        renderer.scale = 1
        let image = try XCTUnwrap(renderer.cgImage)
        let width = image.width, height = image.height
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        try pixels.withUnsafeMutableBytes { bytes in
            let context = try XCTUnwrap(CGContext(
                data: bytes.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ))
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        }
        let ink = (0..<height).map { y in
            (0..<width).filter { x in
                let i = (y * width + x) * 4
                return pixels[i + 3] > 0 && Int(pixels[i]) + Int(pixels[i + 1]) + Int(pixels[i + 2]) < 384
            }.count
        }
        return (try XCTUnwrap(recorder.frames["t"]), ink)
    }

    func testClipDrawsOnlyTheWholeLines() throws {
        for type in ["text", "button"] {
            let clip = #","textOverflow":"clip""#
            let whole = try draw("", type: type)
            let one = try draw(#","maxLines":1"# + clip, type: type)
            let dots = try draw(#","maxLines":1"#, type: type)
            // 高さは … で切るときと同じ 1 行。1 行目は、行を制限しないときの 1 行目と同じ。
            XCTAssertEqual(one.frame.height, dots.frame.height, accuracy: 0.5, type)
            XCTAssertGreaterThan(whole.frame.height, one.frame.height * 2, type)
            let last = try XCTUnwrap(one.ink.lastIndex { $0 > 0 }) + 1
            for y in 0..<last { XCTAssertEqual(Double(one.ink[y]), Double(whole.ink[y]), accuracy: 2, "\(type) の \(y)") }
            XCTAssertNotEqual(one.ink, dots.ink, type)
            // 1 行半の高さなら、半分の行は描かない。
            let half = try draw(#","height":\#(Int(one.frame.height * 1.5))"# + clip, type: type)
            XCTAssertEqual(half.ink.lastIndex { $0 > 0 }, one.ink.lastIndex { $0 > 0 }, type)
        }
    }

    func testTextScalingIsPassedDown() throws {
        let sizes = Sizes()
        let components = SduiComponents(["probe": { node in
            let name = node.props.string("name") ?? "?"
            return AnyView(Probe(name: name, sizes: sizes))
        }])
        func probe(_ name: String, _ props: String = "") -> String { #"{"type":"probe","props":{"name":"\#(name)"\#(props)}}"# }
        let document = try SduiDocument.parse("""
        {"body":{"type":"column","children":[\(probe("設定")),\(probe("上限", #","textScaling":1.3"#)),
          {"type":"column","props":{"textScaling":"fixed"},"children":[\(probe("子")),\(probe("戻す", #","textScaling":"system""#)),
            \(probe("子の上限", #","textScaling":2"#)),\(probe("空", #","textScaling":null"#))]}]}}
        """)
        XCTAssertEqual(document.issues, [])
        let renderer = ImageRenderer(
            content: SduiView(document: document).sduiComponents(components).environment(\.dynamicTypeSize, .accessibility3).frame(width: 200, height: 200)
        )
        XCTAssertNotNil(renderer.cgImage)
        XCTAssertEqual(sizes.values, [
            "設定": .accessibility3, "上限": .xxLarge, "子": .large, "戻す": .accessibility3, "子の上限": .accessibility2, "空": .large,
        ])
    }

    func testTypeSizes() {
        // 小さい設定は上限で変えない。fixed は標準に戻す。
        XCTAssertEqual(SduiTextScaling.upTo(1).typeSize(system: .xSmall), .xSmall)
        XCTAssertEqual(SduiTextScaling.upTo(1).typeSize(system: .accessibility5), .large)
        XCTAssertEqual(SduiTextScaling.upTo(10).typeSize(system: .accessibility5), .accessibility5)
        XCTAssertEqual(SduiTextScaling.fixed.typeSize(system: .xSmall), .large)
        XCTAssertEqual(SduiTextScaling.system.typeSize(system: .accessibility1), .accessibility1)
    }

    @MainActor
    private final class Sizes {
        var values: [String: DynamicTypeSize] = [:]
    }

    private struct Probe: View {
        let name: String
        let sizes: Sizes
        @Environment(\.dynamicTypeSize) private var typeSize

        var body: some View {
            let _ = sizes.values[name] = typeSize
            Color.clear.frame(width: 10, height: 10)
        }
    }
}
#endif
