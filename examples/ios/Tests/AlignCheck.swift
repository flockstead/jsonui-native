import Foundation
import CoreGraphics
import SduiNative
import SduiNativeCore

/// 揃いと高さの不揃いの検査（#1075 の続き。Android の `AlignCheck` と同じ規則）。期待画像と比べずに、JSON に書いた揃え・大きさ
/// （``SduiLayoutRecorder/Frame/props``）と、描いた枠を比べる。
///
/// - 真ん中のずれ：固定の小さい箱（column・row・stack で、`width`・`height` が ``maxMark`` 以下の数）に `alignment: center` を書いたのに、
///   中身（すぐ中のノードの枠を合わせた枠）の真ん中が箱の真ん中から縦か横に ``minOff`` と箱の短い辺の ``offShare`` の大きいほうより
///   ずれている（#707：丸い印を `column` で作り、`alignment: center` が横にしか効かず、中身が円の上に寄った）。
/// - 高さの不揃い：横に並べた、塗った（背景か枠線のある）同じ種類の箱の高さが ``heightSlack`` より違う（#714：時間のチップのうち
///   「残り 2 枠」の付いた 13:00 だけ背が高かった）。並べたものは、`row` のすぐ中の同じ `type` で `width` が同じ `fill` か同じ数の子
///   （同じ形のタイル。中身の幅の子は、吹き出しと時刻・見出しと札のように違う物を並べることが多いので見ない）と、
///   `list`・`grid` の項目（`template` の根）のうち上端が同じもの。高さを決めた（`height` が数・`fill`、`aspectRatio` のある）箱は見ない。
///   窓・スクロールの外で見えていない項目も見ない（Lazy の並びは見える所の外の項目の古い枠が残る。#1112）。
/// - 押し縮められたアイコン：`size` を数で書いた `icon` の枠の短い辺が `size` より ``iconSlack`` を超えて小さい（#1199：大きい文字で
///   並びの文字が場所を取り、アイコンの幅が削られて字形が欠ける・消える）。見えていないアイコンは見ない。
///
/// 判定は ``check(_:viewport:)`` の純粋な関数（``AlignCheckTests``）。
enum AlignCheck {
    /// 1 つのノードの配置と、判定に使う JSON の指定（長さは pt）。
    struct Node {
        var location: String
        var itemKeys: [String] = []
        var type: String
        var bounds: CGRect
        var alignment: String? = nil
        var width: Double? = nil
        var height: Double? = nil
        /// `width` が `fill` なら "fill"、数ならその数の文字。それ以外（中身の幅など）は nil。
        var widthSpec: String? = nil
        var sizedHeight = false
        var painted = false
        /// `icon` の `size`（pt。数で書いたときだけ）。
        var iconSize: Double? = nil
    }

    /// 真ん中に置くはずの印とみなす、固定の箱のいちばん長い辺（pt）。
    static let maxMark: Double = 64
    /// 真ん中のずれを崩れとみなすいちばん小さい pt。
    static let minOff: CGFloat = 2
    /// 真ん中のずれを崩れとみなす、箱の短い辺に対する割合（padding で手で真ん中に寄せた箱の 1〜2pt のずれを外す）。
    static let offShare: CGFloat = 0.1
    /// 高さの差を崩れとみなすいちばん小さい pt（Android の 3px と同じくらい）。
    static let heightSlack: CGFloat = 1.5
    /// アイコンの枠が `size` より小さくてよい pt（丸めのゆらぎ）。
    static let iconSlack: Double = 1

    private static let boxes: Set<String> = ["column", "row", "stack"]
    private static let shelves: Set<String> = ["list", "grid"]
    /// 中身が見えている所の外へ出るのがふつうの部品（見えている所を切る）。
    private static let scrolling: Set<String> = ["scroll", "list", "grid", "pager", "swipeCards", "marquee"]

    @MainActor
    static func nodes(_ recorder: SduiLayoutRecorder) -> [Node] {
        recorder.frames.map { frame in
            let props = frame.props
            let height = props["height"]
            let border = props["border"]?.objectValue?["width"]?.numberValue ?? 0
            let painted = (frame.background?.alpha ?? 0) > 0 || props["background"]?.objectValue != nil || border > 0
            return Node(
                location: frame.location, itemKeys: frame.itemKeys, type: frame.type, bounds: frame.bounds,
                alignment: props["alignment"]?.stringValue, width: props["width"]?.numberValue, height: height?.numberValue,
                widthSpec: props["width"]?.numberValue.map { "\($0)" } ?? (props["width"]?.stringValue == "fill" ? "fill" : nil),
                sizedHeight: height?.numberValue != nil || height?.stringValue == "fill" || props["aspectRatio"] != nil,
                painted: painted,
                iconSize: frame.type == "icon" ? props["size"]?.numberValue : nil
            )
        }
    }

    /// [nodes] に規則を当てた結果（1 件 1 行）。[viewport] は窓の範囲。[heights] が false なら高さの不揃いを見ない（いちばん大きい文字。
    /// 読めることを優先してタイルの文字が折り返すのはふつうなので、真ん中のずれだけを見る。Android の `SampleLargeFontTest` と同じ）。
    static func check(_ nodes: [Node], viewport: CGRect = .infinite, heights: Bool = true) -> [String] {
        var out: [String] = []
        let ancestors: [[Int]] = nodes.indices.map { index in
            nodes.indices.filter { $0 != index && nodes[$0].contains(nodes[index]) }
        }
        let parent: [Int?] = ancestors.map { list in
            list.max { (nodes[$0].location.count, nodes[$0].itemKeys.count) < (nodes[$1].location.count, nodes[$1].itemKeys.count) }
        }
        let visible: [CGRect] = nodes.indices.map { index in
            ancestors[index].filter { scrolling.contains(nodes[$0].type) }
                .reduce(nodes[index].bounds.intersection(viewport)) { $0.intersection(nodes[$1].bounds) }
        }
        var children: [Int: [Int]] = [:]
        for (index, p) in parent.enumerated() { if let p { children[p, default: []].append(index) } }

        for (index, icon) in nodes.enumerated() {
            guard let size = icon.iconSize, !visible[index].isNull, visible[index].width > 0, visible[index].height > 0 else { continue }
            if Double(min(icon.bounds.width, icon.bounds.height)) < size - iconSlack {
                out.append("押し縮められたアイコン: \(icon.describe) の枠が \(String(format: "%.1f", icon.bounds.width))x\(String(format: "%.1f", icon.bounds.height))pt で、"
                    + "size \(size) より小さい（並びの中で場所が足りない）")
            }
        }

        for (index, box) in nodes.enumerated() {
            guard boxes.contains(box.type), box.alignment == "center", let width = box.width, let height = box.height,
                  width > 0, width <= maxMark, height <= maxMark, let inner = children[index], !inner.isEmpty else { continue }
            let content = inner.map { nodes[$0].bounds }.reduce(CGRect.null) { $0.union($1) }
            let tolerance = max(minOff, offShare * min(box.bounds.width, box.bounds.height))
            let dx = content.midX - box.bounds.midX
            let dy = content.midY - box.bounds.midY
            if abs(dx) > tolerance || abs(dy) > tolerance {
                out.append("真ん中のずれ: \(box.describe) の中身が真ん中から横 \(String(format: "%.1f", dx))・縦 \(String(format: "%.1f", dy))pt ずれた"
                    + "（alignment: center の固定の大きさの箱。column の alignment は横、row は縦にしか効かない。両方なら stack）")
            }
        }

        guard heights else { return out }
        for (p, inner) in children.sorted(by: { $0.key < $1.key }) {
            let row = nodes[p]
            let candidates = inner.filter { i in
                let n = nodes[i]
                return n.painted && !n.sizedHeight && !visible[i].isNull && visible[i].width > 0 && visible[i].height > 0
            }
            var groups: [String: [Int]] = [:]
            var order: [String] = []
            for i in candidates {
                let n = nodes[i]
                let key: String
                if row.type == "row" {
                    guard let width = n.widthSpec else { continue }
                    key = "\(n.type)\u{0}\(width)"
                } else if shelves.contains(row.type), n.itemKeys.count > row.itemKeys.count {
                    key = "\(n.location)\u{0}\(Int(n.bounds.minY.rounded()))"
                } else {
                    continue
                }
                if groups[key] == nil { order.append(key) }
                groups[key, default: []].append(i)
            }
            for key in order {
                guard let group = groups[key], group.count >= 2 else { continue }
                let heights = group.map { nodes[$0].bounds.height }
                guard let low = heights.min(), let high = heights.max(), high - low > heightSlack,
                      let tallest = group.max(by: { nodes[$0].bounds.height < nodes[$1].bounds.height }) else { continue }
                out.append("高さの不揃い: \(row.describe) に並べた \(nodes[group[0]].type) \(group.count) 個の高さが \(Int(low))〜\(Int(high))pt"
                    + "（\(nodes[tallest].describe) が高い）")
            }
        }
        return out
    }
}

private extension AlignCheck.Node {
    /// [other] がこのノードの中のノード（場所がこのノードの下で、項目のキーが同じ並びから始まる）。
    func contains(_ other: AlignCheck.Node) -> Bool {
        other.location.hasPrefix(location + ".") && other.itemKeys.count >= itemKeys.count && Array(other.itemKeys.prefix(itemKeys.count)) == itemKeys
    }

    var describe: String { "\(type)(\(location)\(itemKeys.isEmpty ? "" : "\(itemKeys)"))" }
}
