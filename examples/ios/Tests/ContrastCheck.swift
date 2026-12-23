import CoreGraphics
import Foundation
import JsonUI
import JsonUICore

/// 文字が地に溶けていないかの検査（#1107。Android の `ContrastCheck` と同じ判定）。期待画像と比べずに、描いた絵の上で規則として見る。
///
/// 文字のノードごとに、JSON に書いた文字の色（``JsonUILayoutRecorder/Frame/textColor``。テーマ・明暗を通した後）と見分けられない
/// 画素（濃さの比が ``minRatio`` に満たず、色も近い（各色の差が ``maxChannelDiff`` 以下）画素）が、その文字の見えている所の
/// ほとんど（見分けられる画素が ``minVisibleShare`` 未満）を占めたら、文字が地に溶けたとする（#763：ダークで NEW の札の地が
/// 文字と同じ白になって消えた）。描かれていない文字（スクロールで隠れた所）は、地が文字の色と違えば通る。
///
/// 見ないもの（部品カタログの絵に残す）：色を書いていない文字（OS の標準の色は明暗に合わせて変わる）、グラデーションの文字、
/// 画像・動画・地図の上に重ねた文字（テストでは画像を取得しない）、見えている所が ``minAreaPixels`` に満たない文字（画面の外）、
/// パネル（`panel`）を置いた画面（幕と引き出しが上に重なる。Android もパネルを開いた画面は見ない）。
///
/// 判定は ``check(_:pixels:scale:viewport:)`` の純粋な関数（``ContrastCheckTests``）。
enum ContrastCheck {
    /// 文字の色とこれより比が小さく、色の差も小さい画素を、文字と見分けられないとみなす。
    static let minRatio = 1.5

    /// 文字の色と見分けられないとみなす、赤・緑・青のそれぞれの差のいちばん大きい値（0〜255）。
    static let maxChannelDiff = 48

    /// 文字の枠の中で、文字と見分けられる画素（地・縁）が占めるべきいちばん小さい割合。
    static let minVisibleShare = 0.1

    /// 判定に使う、文字の枠の見えている所のいちばん小さい画素数。
    static let minAreaPixels = 24

    /// 本当の地が描かれない部品（テストでは中身を取得しない）。この枠の中の文字は見ない。
    private static let unpainted: Set<String> = ["image", "video", "map"]

    /// 中身が見えている所の外へ出るのがふつうの部品（``LayoutCheck`` と同じ）。見えている所はこの枠で切る。
    private static let scrolling: Set<String> = ["scroll", "list", "grid", "pager", "swipeCards", "marquee"]

    /// 文字の色（0xRRGGBB と不透明度 0〜1）。
    struct Ink: Equatable {
        var rgb: UInt32
        var alpha: Double = 1
    }

    /// 1 つのノード（``JsonUILayoutRecorder/Frame`` の判定に使う所だけ。枠は窓の pt）。
    struct Node {
        var location: String
        var itemKeys: [String] = []
        var type: String
        var bounds: CGRect
        var text: String? = nil
        var color: Ink? = nil
        /// 塗りの色（``JsonUILayoutRecorder/Frame/background``。``FillCheck`` が見る）。
        var fill: Ink? = nil
        /// ノードの `id`（報告の名前）。
        var id: String? = nil
    }

    @MainActor
    static func nodes(_ recorder: JsonUILayoutRecorder) -> [Node] {
        recorder.frames.map { frame in
            Node(
                location: frame.location, itemKeys: frame.itemKeys, type: frame.type, bounds: frame.bounds, text: frame.text,
                color: frame.textColor.map(ink), fill: frame.background.map(ink), id: frame.id
            )
        }
    }

    private static func ink(_ color: JsonUIColor) -> Ink {
        Ink(rgb: UInt32(color.red) << 16 | UInt32(color.green) << 8 | UInt32(color.blue), alpha: Double(color.alpha) / 255)
    }

    /// [node] の見えている所（pt）。窓の範囲 [viewport] と、囲むスクロールする部品の枠で切る。見えていなければ null の枠。
    static func visible(_ node: Node, in nodes: [Node], viewport: CGRect) -> CGRect {
        nodes.filter { scrolling.contains($0.type) && contains($0, node) }
            .reduce(node.bounds.intersection(viewport)) { $0.intersection($1.bounds) }
    }

    /// 本当の地が描かれない枠（画像・動画・地図）。
    static func unpaintedBounds(_ nodes: [Node]) -> [CGRect] { nodes.filter { unpainted.contains($0.type) }.map(\.bounds) }

    /// [nodes] を絵 [pixels]（窓を [scale] 倍で撮ったもの）の上で確かめた結果（1 件 1 行）。[viewport] は窓の範囲（pt）。
    static func check(_ nodes: [Node], pixels: ScreenshotFile.Pixels, scale: CGFloat, viewport: CGRect = .infinite) -> [String] {
        if nodes.contains(where: { $0.type == "panel" }) { return [] }
        let covers = unpaintedBounds(nodes)
        return nodes.compactMap { node -> String? in
            guard node.type == "text", let text = node.text, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                  let color = node.color else { return nil }
            let center = CGPoint(x: node.bounds.midX, y: node.bounds.midY)
            if covers.contains(where: { $0.contains(center) }) { return nil }
            let visible = visible(node, in: nodes, viewport: viewport)
            guard !visible.isNull else { return nil }
            let rect = CGRect(x: visible.minX * scale, y: visible.minY * scale, width: visible.width * scale, height: visible.height * scale)
            guard let share = visibleShare(pixels, in: rect, color: color), share.visible < minVisibleShare else { return nil }
            let label = text.replacingOccurrences(of: "\n", with: " ").prefix(30)
            return "地に溶けた文字: 「\(label)」（文字 \(hex(share.drawn))、地 \(hex(share.background))、見分けられる画素 \(Int((share.visible * 100).rounded()))%）"
        }
    }

    /// [rect]（絵の画素）の中で、[color] の文字と見分けられる画素の割合と、いちばん多い色（地）・地に重ねた文字の色。
    /// 見えている所が小さすぎれば nil。
    static func visibleShare(_ pixels: ScreenshotFile.Pixels, in rect: CGRect, color: Ink) -> (visible: Double, background: UInt32, drawn: UInt32)? {
        let left = max(0, Int(rect.minX))
        let top = max(0, Int(rect.minY))
        let right = min(pixels.width, Int(rect.maxX))
        let bottom = min(pixels.height, Int(rect.maxY))
        guard right > left, bottom > top, (right - left) * (bottom - top) >= minAreaPixels else { return nil }
        var colors: [UInt32] = []
        colors.reserveCapacity((right - left) * (bottom - top))
        for y in top..<bottom {
            for x in left..<right { colors.append(pixels.rgb(x, y)) }
        }
        let background = mode(colors)
        let drawn = blend(color, over: background)
        var visible = 0
        for y in top..<bottom {
            for x in left..<right where distinguishable(pixels.rgb(x, y), drawn) {
                visible += 1
            }
        }
        return (Double(visible) / Double((right - left) * (bottom - top)), background, drawn)
    }

    /// [colors]（0xRRGGBB）でいちばん多い色。各色を 16 段に丸めて数え、いちばん多い組の平均（Android の `ContrastCheck.mode` と同じ）。
    static func mode(_ colors: [UInt32]) -> UInt32 {
        var counts: [UInt32: (count: Int, r: Int, g: Int, b: Int)] = [:]
        for c in colors {
            let bucket = (c >> 12 & 0xF00) | (c >> 8 & 0xF0) | (c >> 4 & 0xF)
            var acc = counts[bucket] ?? (0, 0, 0, 0)
            acc.count += 1
            acc.r += Int(c >> 16 & 0xFF)
            acc.g += Int(c >> 8 & 0xFF)
            acc.b += Int(c & 0xFF)
            counts[bucket] = acc
        }
        // 同じ数の組が並んだときも決まった方を選ぶ（辞書の順に頼らない）。
        guard let best = counts.max(by: { ($0.value.count, $1.key) < ($1.value.count, $0.key) })?.value else { return 0 }
        return UInt32(best.r / best.count) << 16 | UInt32(best.g / best.count) << 8 | UInt32(best.b / best.count)
    }

    /// 2 つの色（0xRRGGBB）を見分けられるか（濃さの比が ``minRatio`` 以上か、どれかの色の差が ``maxChannelDiff`` を超える）。
    static func distinguishable(_ a: UInt32, _ b: UInt32) -> Bool {
        let diff = [UInt32(16), 8, 0].map { abs(Int(a >> $0 & 0xFF) - Int(b >> $0 & 0xFF)) }.max() ?? 0
        return diff > maxChannelDiff || ratio(a, b) >= minRatio
    }

    /// 2 つの色の濃さの比（WCAG 2。1〜21）。
    static func ratio(_ a: UInt32, _ b: UInt32) -> Double {
        let la = luminance(a)
        let lb = luminance(b)
        return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
    }

    private static func luminance(_ rgb: UInt32) -> Double {
        func channel(_ v: UInt32) -> Double {
            let c = Double(v & 0xFF) / 255
            return c <= 0.03928 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * channel(rgb >> 16) + 0.7152 * channel(rgb >> 8) + 0.0722 * channel(rgb)
    }

    /// 半透明の文字の色を地に重ねた色。
    private static func blend(_ color: Ink, over background: UInt32) -> UInt32 {
        [UInt32(16), 8, 0].reduce(UInt32(0)) { result, shift in
            let fg = Double(color.rgb >> shift & 0xFF)
            let bg = Double(background >> shift & 0xFF)
            let mixed = UInt32(min(255, max(0, (fg * color.alpha + bg * (1 - color.alpha)).rounded(.down))))
            return result | mixed << shift
        }
    }

    /// [other] が [node] の中のノード（``LayoutCheck`` と同じ見方）。
    private static func contains(_ node: Node, _ other: Node) -> Bool {
        other.location.hasPrefix(node.location + ".") && other.itemKeys.count >= node.itemKeys.count
            && Array(other.itemKeys.prefix(node.itemKeys.count)) == node.itemKeys
    }

    static func hex(_ rgb: UInt32) -> String { String(format: "#%06X", rgb) }
}

extension ScreenshotFile.Pixels {
    /// (x, y) の画素の色（0xRRGGBB）。
    func rgb(_ x: Int, _ y: Int) -> UInt32 {
        let i = (y * width + x) * 4
        return UInt32(bytes[i]) << 16 | UInt32(bytes[i + 1]) << 8 | UInt32(bytes[i + 2])
    }
}
