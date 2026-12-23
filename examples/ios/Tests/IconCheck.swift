import CoreGraphics
import Foundation

/// アイコンが地に溶けていないかの検査（#1179。#1107 の色の規則の続き。Android の `IconCheck` と同じ判定）。期待画像と比べずに、
/// 描いた絵の上で規則として見る。
///
/// アイコン（`type: "icon"`）の枠の中の画素のうち、枠のすぐ外の輪でいちばん多い色（地）と見分けられる画素
/// （``ContrastCheck/distinguishable(_:_:)``）が ``minVisibleShare`` に満たなければ、字形が地に溶けたとする（アイコンの色を地と
/// 同じ・近い色にした、ダークで色が地に寄った、など）。字形は枠のふつう 1〜5 割を塗り、点 3 つ・細い矢印のような字形は 2〜3% しか塗らない
/// ので、塗りの箱（``FillCheck``）よりずっと低い割合で見る（溶けたアイコンはほぼ 0%）。
/// 地の決め方・輪の取り方は ``FillCheck/visibleShare(_:in:)`` と同じ。
///
/// 見ないもの：画像・動画・地図の上のアイコン、見えている所が ``ContrastCheck/minAreaPixels`` に満たないもの、パネルを置いた画面
/// （``ContrastCheck`` と同じ）、OS のバー（[hidden]。ガラスのタブのバーの下に入ったアイコンは、細い線がぼかされて地に消える）に
/// かかるもの、親に切られた・押し縮められたもの（見えている所が枠より小さい、縦横が 1 割より食い違う。置き方の崩れは配置の検査の役目）。
///
/// 判定は ``check(_:pixels:scale:viewport:)`` の純粋な関数（``IconCheckTests``）。
enum IconCheck {
    /// アイコンの枠の中で、地と見分けられる画素が占めるべきいちばん小さい割合。
    static let minVisibleShare = 0.01

    /// 枠の縦横の食い違いの許し（短い辺 ÷ 長い辺の下限）。これより細長いアイコンは押し縮められたとして見ない。
    static let minAspect = 0.9

    /// [nodes] のアイコンを、絵 [pixels]（窓を [scale] 倍で撮ったもの）の上で確かめた結果（1 件 1 行）。[viewport] は窓の範囲、
    /// [hidden] は OS のバーの枠（``ScreenshotFile/barFrames(_:)``。どちらも pt）。
    static func check(
        _ nodes: [ContrastCheck.Node], pixels: ScreenshotFile.Pixels, scale: CGFloat, viewport: CGRect = .infinite, hidden: [CGRect] = []
    ) -> [String] {
        if nodes.contains(where: { $0.type == "panel" }) { return [] }
        let covers = ContrastCheck.unpaintedBounds(nodes)
        return nodes.compactMap { node -> String? in
            guard node.type == "icon" else { return nil }
            if covers.contains(where: { $0.contains(CGPoint(x: node.bounds.midX, y: node.bounds.midY)) }) { return nil }
            let visible = ContrastCheck.visible(node, in: nodes, viewport: viewport)
            guard !visible.isNull, !visible.isEmpty, !hidden.contains(where: { $0.intersects(visible) }) else { return nil }
            guard visible.width >= node.bounds.width - 0.5, visible.height >= node.bounds.height - 0.5,
                  min(node.bounds.width, node.bounds.height) >= minAspect * max(node.bounds.width, node.bounds.height) else { return nil }
            let rect = CGRect(x: visible.minX * scale, y: visible.minY * scale, width: visible.width * scale, height: visible.height * scale)
            guard let share = FillCheck.visibleShare(pixels, in: rect), share.visible < minVisibleShare else { return nil }
            return "地に溶けたアイコン: icon \(node.id.map { "#\($0)" } ?? node.location)（地 \(ContrastCheck.hex(share.background))、見分けられる画素 \(Int((share.visible * 100).rounded()))%）"
        }
    }
}
