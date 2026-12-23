import Foundation
import MiniSVG
#if canImport(CoreGraphics)
import CoreGraphics
#endif

/// SVG の画像を描く（#679）。ライブラリは画像を取得しないので、アプリの画像ローダー（`.sduiImageProvider`）が取得したバイト列を渡す。
///
/// ```swift
/// if SduiNativeSVG.isSVG(data), let image = SduiNativeSVG.decode(data, scale: displayScale) {
///     Image(decorative: image, scale: displayScale).resizable()
/// }
/// ```
///
/// 読むのも描くのも同じパッケージの MiniSVG（`svg/`。外部のライブラリに依存しない）。SVG の中の外部の参照（`<image href="https://…">`・
/// 外部の CSS・フォント）は取りに行かない（その部分は描かない）。Android の `SduiSvg` と同じ見分け方・同じ大きさの決め方・同じ描き方。
public enum SduiNativeSVG {
    /// 中身が SVG か（拡張子・Content-Type は見ない）。先頭の 1024 バイトを UTF-8 として読み、BOM・空白・XML 宣言・コメント・DOCTYPE の
    /// 後が `<svg` で始まるかを見る（決まりは `schema/samples/image/svg-sniff.json`）。gzip した SVG（svgz）は `false`。
    public static func isSVG(_ data: Data) -> Bool {
        SVGSniffer.isSVG(data)
    }

    #if canImport(CoreGraphics)
    /// SVG を `CGImage` に描く。読めなければ `nil`（理由はログに残す）。
    ///
    /// 大きさは、SVG の `width`・`height`（無ければ `viewBox` で補い、どちらも無ければブラウザと同じ 300×150）を CSS の px（ポイント）と
    /// みなして `scale` 倍にする。長い辺が `maxSide` を超えるなら、縦横比を保って `maxSide` に縮める。`width`・`height` に 0 以下を書いた
    /// SVG・幅か高さが 0 の `viewBox` は `nil`（決まりは `schema/samples/image/svg-size.json`）。
    ///
    /// - Parameters:
    ///   - scale: 1 ポイントあたりの画素の数（SwiftUI の `displayScale`）。0 以下は 1 とみなす。
    ///   - maxSide: 描く画像の長い辺の上限（画素）。1〜16384 に収める。
    public static func decode(_ data: Data, scale: CGFloat = 1, maxSide: Int = 1024) -> CGImage? {
        let result = SVGDocument.parse(data)
        for issue in result.issues { print("SduiNative: SVG: \(issue.code.rawValue) \(issue.detail) @ \(issue.location)") }
        guard let doc = result.document else {
            print("SduiNative: cannot read SVG")
            return nil
        }
        guard let size = svgPixelSize(
            width: doc.width, height: doc.height, viewBoxWidth: nil, viewBoxHeight: nil, density: Double(scale), maxSide: maxSide
        ) else {
            print("SduiNative: cannot decide SVG size")
            return nil
        }
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(
                  data: nil, width: size.width, height: size.height, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              )
        else {
            print("SduiNative: cannot render SVG (\(size.width)x\(size.height))")
            return nil
        }
        context.clear(CGRect(x: 0, y: 0, width: size.width, height: size.height))
        // SVG は左上が原点。CGContext の原点は左下なので、上下を返してから描く（UIKit の描画の文脈と同じ向き）。
        context.translateBy(x: 0, y: CGFloat(size.height))
        context.scaleBy(x: 1, y: -1)
        doc.draw(in: context, size: CGSize(width: size.width, height: size.height))
        return context.makeImage()
    }
    #endif
}

/// 描く画像の長い辺の上限の上限（画素）。アプリが大きすぎる maxSide を渡しても、ここで頭打ちにする。
let svgMaxSideCap = 16384

/// 描く画像の大きさ（画素）。
struct SVGPixelSize: Equatable {
    let width: Int
    let height: Int
}

/// SVG を描く大きさ（画素）を決める（Android の `svgPixelSize` と同じ）。`width`・`height` が無ければ `viewBox` で補い、
/// 片方だけなら `viewBox` の縦横比で補う。決まらない・書いた値が 0 以下か有限でないなら `nil`。長い辺が `maxSide` を超えるなら
/// 縦横比を保って縮める。各辺は 1 以上。
func svgPixelSize(
    width: Double?, height: Double?, viewBoxWidth: Double?, viewBoxHeight: Double?, density: Double, maxSide: Int
) -> SVGPixelSize? {
    let limit = Double(min(max(maxSide, 1), svgMaxSideCap))
    let scale = density > 0 && density.isFinite ? density : 1
    for value in [width, height, viewBoxWidth, viewBoxHeight] {
        if let value, !(value > 0 && value.isFinite) { return nil }
    }
    let w = width, h = height, vw = viewBoxWidth, vh = viewBoxHeight
    let css: (Double, Double)
    if let w, let h {
        css = (w, h)
    } else if let w, let vw, let vh {
        css = (w, w * vh / vw)
    } else if let h, let vw, let vh {
        css = (h * vw / vh, h)
    } else if let vw, let vh {
        css = (vw, vh)
    } else {
        return nil
    }
    var pw = css.0 * scale
    var ph = css.1 * scale
    let long = max(pw, ph)
    guard long.isFinite else { return nil }
    if long > limit {
        pw = pw * limit / long
        ph = ph * limit / long
    }
    // Kotlin の roundToInt（0.5 は大きい方へ）と同じ。辺は正なので .toNearestOrAwayFromZero で合う。
    return SVGPixelSize(width: max(Int(pw.rounded()), 1), height: max(Int(ph.rounded()), 1))
}

/// SVG の見分け（``SduiNativeSVG/isSVG(_:)``）。決まりは `schema/samples/image/svg-sniff.json`。
enum SVGSniffer {
    /// 見る先頭のバイト数。
    private static let head = 1024

    static func isSVG(_ data: Data) -> Bool {
        // 1024 バイト目で文字が切れたら、置き換え文字（U+FFFD）になる（Kotlin の String(bytes, UTF_8) と同じ）。
        // 書記素ではなく Unicode のスカラー値で数える（結合文字が `<svg` の直後の判定に混ざらないように）。
        let text = Array(String(decoding: data.prefix(head), as: UTF8.self).unicodeScalars)
        var i = text.first == "\u{FEFF}" ? 1 : 0
        loop: while true {
            while i < text.count, whitespace.contains(text[i]) { i += 1 }
            if starts(text, "<?", at: i) {
                guard let next = end(text, "?>", from: i + 2) else { return false }
                i = next
            } else if starts(text, "<!--", at: i) {
                guard let next = end(text, "-->", from: i + 4) else { return false }
                i = next
            } else if starts(text, "<!DOCTYPE", at: i) {
                guard let next = doctypeEnd(text, from: i + 9) else { return false }
                i = next
            } else {
                break loop
            }
        }
        guard starts(text, "<svg", at: i), i + 4 < text.count else { return false }
        let next = text[i + 4]
        return whitespace.contains(next) || next == ">" || next == "/"
    }

    private static let whitespace: Set<Unicode.Scalar> = [" ", "\t", "\r", "\n"]

    private static func starts(_ text: [Unicode.Scalar], _ prefix: String, at index: Int) -> Bool {
        let scalars = Array(prefix.unicodeScalars)
        guard index >= 0, index + scalars.count <= text.count else { return false }
        return Array(text[index ..< index + scalars.count]) == scalars
    }

    /// DOCTYPE の終わりの `>` の直後。内部サブセット（`[ … ]`。Illustrator の書き出しの `<!ENTITY …>`）は、`]` まで飛ばしてから探す。
    private static func doctypeEnd(_ text: [Unicode.Scalar], from: Int) -> Int? {
        guard let close = end(text, ">", from: from) else { return nil }
        guard let open = end(text, "[", from: from), open <= close else { return close }
        guard let subset = end(text, "]", from: open) else { return nil }
        return end(text, ">", from: subset)
    }

    /// `from` から探した `close` の直後。見つからなければ `nil`。
    private static func end(_ text: [Unicode.Scalar], _ close: String, from: Int) -> Int? {
        let scalars = Array(close.unicodeScalars)
        var index = from
        while index + scalars.count <= text.count {
            if Array(text[index ..< index + scalars.count]) == scalars { return index + scalars.count }
            index += 1
        }
        return nil
    }
}
