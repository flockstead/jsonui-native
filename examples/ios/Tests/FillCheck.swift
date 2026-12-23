import CoreGraphics
import Foundation

/// 塗った印が地に溶けていないかの検査（#1107。Android の `FillCheck` と同じ判定）。期待画像と比べずに、描いた絵の上で規則として見る。
///
/// 見るのは、中に何も置かない塗りの箱（``boxes`` の部品で、`props.background` を 1 色で不透明に塗り、中に記録したノードの無いもの。
/// 色の丸・点・下線など）。
/// 箱の中の画素（塗りと縁）のうち、箱のすぐ外の輪（``ringGap``〜``ringGap`` + ``ringWidth`` 画素外）でいちばん多い色と見分けられる
/// 画素（``ContrastCheck/distinguishable(_:_:)``）が ``ContrastCheck/minVisibleShare`` に満たなければ、印が地に溶けたとする
/// （#763：ダークで黒・紺の色の丸の縁を `@color/shopLine`（#333333）で描いていて、地 #121212 に溶けて丸が見えなかった）。
///
/// 見ないもの：中に字や部品を描く部品（文字・ボタン・入力欄など。塗りを地に薄く重ねて中身で見せるのがふつう。文字は
/// ``ContrastCheck`` が見る）、半透明の塗り、中にノードを置いた箱（カード・帯）、画像・動画・地図の上の箱、見えている所が
/// ``ContrastCheck/minAreaPixels`` に満たない箱、パネルを置いた画面（``ContrastCheck`` と同じ）。
///
/// 判定は ``check(_:pixels:scale:viewport:)`` の純粋な関数（``FillCheckTests``）。
enum FillCheck {
    /// 輪を箱からどれだけ離すか（画素。縁のぼかしを外す）。
    static let ringGap = 2

    /// 輪の太さ（画素）。
    static let ringWidth = 3

    /// 中に自分では何も描かない箱の部品。
    private static let boxes: Set<String> = ["column", "row", "stack"]

    /// 輪の地の色を決めるのに要るいちばん少ない画素数。
    private static let minRingPixels = 8

    /// [nodes] の塗った箱を、絵 [pixels]（窓を [scale] 倍で撮ったもの）の上で確かめた結果（1 件 1 行）。[viewport] は窓の範囲（pt）。
    static func check(_ nodes: [ContrastCheck.Node], pixels: ScreenshotFile.Pixels, scale: CGFloat, viewport: CGRect = .infinite) -> [String] {
        if nodes.contains(where: { $0.type == "panel" }) { return [] }
        let covers = ContrastCheck.unpaintedBounds(nodes)
        return nodes.indices.compactMap { index -> String? in
            let node = nodes[index]
            guard boxes.contains(node.type), let fill = node.fill, fill.alpha >= 1 else { return nil }
            // 中にノードを置いた箱は見ない（端を含めて枠の中にほかのノードがある）。
            if nodes.indices.contains(where: { $0 != index && node.bounds.contains(nodes[$0].bounds) }) { return nil }
            if covers.contains(where: { $0.contains(CGPoint(x: node.bounds.midX, y: node.bounds.midY)) }) { return nil }
            let visible = ContrastCheck.visible(node, in: nodes, viewport: viewport)
            guard !visible.isNull, !visible.isEmpty else { return nil }
            let rect = CGRect(x: visible.minX * scale, y: visible.minY * scale, width: visible.width * scale, height: visible.height * scale)
            guard let share = visibleShare(pixels, in: rect), share.visible < ContrastCheck.minVisibleShare else { return nil }
            return "地に溶けた塗り: \(node.type) \(node.id.map { "#\($0)" } ?? node.location)（地 \(ContrastCheck.hex(share.background))、見分けられる画素 \(Int((share.visible * 100).rounded()))%）"
        }
    }

    /// [rect]（絵の画素）の中で、外の輪のいちばん多い色と見分けられる画素の割合と、その色。箱か輪が小さすぎれば nil。
    static func visibleShare(_ pixels: ScreenshotFile.Pixels, in rect: CGRect) -> (visible: Double, background: UInt32)? {
        let left = max(0, Int(rect.minX))
        let top = max(0, Int(rect.minY))
        let right = min(pixels.width, Int(rect.maxX.rounded(.up)))
        let bottom = min(pixels.height, Int(rect.maxY.rounded(.up)))
        guard right > left, bottom > top, (right - left) * (bottom - top) >= ContrastCheck.minAreaPixels else { return nil }
        var ring: [UInt32] = []
        let outer = ringGap + ringWidth
        for y in (top - outer)..<(bottom + outer) where (0..<pixels.height).contains(y) {
            for x in (left - outer)..<(right + outer) where (0..<pixels.width).contains(x) {
                let inside = ((left - ringGap)..<(right + ringGap)).contains(x) && ((top - ringGap)..<(bottom + ringGap)).contains(y)
                if !inside { ring.append(pixels.rgb(x, y)) }
            }
        }
        guard ring.count >= minRingPixels else { return nil }
        let background = ContrastCheck.mode(ring)
        var visible = 0
        for y in top..<bottom {
            for x in left..<right where ContrastCheck.distinguishable(pixels.rgb(x, y), background) {
                visible += 1
            }
        }
        return (Double(visible) / Double((right - left) * (bottom - top)), background)
    }
}
