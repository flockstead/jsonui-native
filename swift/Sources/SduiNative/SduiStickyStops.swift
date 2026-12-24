import Foundation
import SduiNativeCore

/// 遅延で描く縦の `scroll` で、`scrollTo` の行き先をどこに止めるかを決める（仕様 9 節）。子の上端を、貼り付いた見出し
/// （と `stickyInset`）の直下に止める。Compose と同じ止め方。SwiftUI に依存しないので Linux でも回る。
///
/// `LazyVStack` の中では、`ScrollViewReader` は行き先の印の枠ではなく行の枠を表示域に合わせる（印の枠を `padding` で上に
/// 延ばしても効かない）。そこで、子の直前に高さ ``markerHeight`` の行を置いてそれを印にし、`scrollTo` の `anchor` を
/// 「印の上端が表示域の上端から止める長さだけ下に来る点」にする（高さ 0 の行は、`LazyVStack` が中身ごと描かなくなるので使わない）。
/// 見出しは、そのかたまりの最初の子の印へ、見出しの高さだけ下に止める（見出しの上端が貼り付く位置に来る）。後に子の無い見出しは、
/// 印が無いので見出しそのもの（`id` が付く）を `stickyInset` だけ下に止める。
struct SduiStickyStop: Equatable {
    /// 印の行の高さ（pt）。子をこの長さだけ上に重ねるので、並びは変わらない。ただし高さ 0 の子（空の `column`・`height` 0）は
    /// 上に重ねられない（負の余白が 0 で止まる）ので、その子ごとにこの長さだけ後ろがずれる。画素より十分小さく、2 進で割り切れる
    /// 長さにする（1pt では、先頭に高さ 0 の子を置いた画面が 1pt 下がった）。0 にはしない（行が描かれなくなる）。
    static let markerHeight: Double = 1.0 / 64

    /// 動かす先の印の子の添字。
    var index: Int
    /// 印の上端を、表示域の上端からこの長さ（pt）だけ下に止める（0 なら上端に合わせる）。
    var offset: Double

    /// [index] 番目の子へ動かすときの行き先。
    /// - 見出しの後の子: その子の印へ、`stickyInset`（[inset]）と見出しの高さだけ下に止める。見出しの無いかたまりの子は [inset] だけ下。
    /// - 見出し: そのかたまりの最初の子の印へ、[inset] と見出しの高さだけ下に止める。後に子が無ければ、見出しそのものを [inset] だけ下に
    ///   止める（見出しの高さは足さない。仕様 9 節。Compose と同じ）。
    /// - 区切りに無い子: その子へ、上端に合わせる。
    ///
    /// 見出しの高さは [headerHeights]（見出しの添字ごとの測った高さ）から取る。まだ測れていなければ（描いていない見出し）、
    /// 測れた見出しのうち最も高いもの、どれも測れていなければ 0。
    static func target(of index: Int, sections: [SduiScrollSection], inset: Double, headerHeights: [Int: Double]) -> SduiStickyStop {
        func height(of header: Int) -> Double {
            headerHeights[header] ?? headerHeights.values.max() ?? 0
        }
        for section in sections {
            if section.header == index {
                guard let first = section.rows.first else { return SduiStickyStop(index: index, offset: inset) }
                return SduiStickyStop(index: first, offset: inset + height(of: index))
            }
            if section.rows.contains(index) {
                return SduiStickyStop(index: index, offset: inset + (section.header.map(height(of:)) ?? 0))
            }
        }
        return SduiStickyStop(index: index, offset: 0)
    }

    /// 見出し [header] を枠の真ん中に合わせるときの行き先。貼り付いている見出しは本当の位置に描いていないので、そのかたまりの
    /// 最初の子の印を、見出しの下端が来る所（枠の真ん中から見出しの高さの半分だけ下）に止める。後に子が無ければ `nil`
    /// （見出しそのものの枠を真ん中に合わせる）。高さが測れていない見出しの扱いは ``target(of:sections:inset:headerHeights:)`` と同じ。
    static func centered(header: Int, sections: [SduiScrollSection], viewport: Double, headerHeights: [Int: Double]) -> SduiStickyStop? {
        guard let first = sections.first(where: { $0.header == header })?.rows.first else { return nil }
        let height = headerHeights[header] ?? headerHeights.values.max() ?? 0
        return SduiStickyStop(index: first, offset: (viewport + height) / 2)
    }

    /// 印の上端を表示域の上端から [offset] だけ下に止める `anchor` の y（0 から 1）。`anchor` は印の中の点を表示域の同じ割合の点に
    /// 合わせるので、印の上端は `y × (枠の高さ − 印の高さ)` に来る。枠の高さ（[viewport]）が印より高くない・止める長さが 0 以下なら
    /// 0（上端）、枠に収まらなければ 1（下端）。印でなく見出しそのものへ動かすときは、[height] にその高さを渡す。
    static func anchorY(offset: Double, viewport: Double, height: Double = markerHeight) -> Double {
        let room = viewport - height
        guard room > 0, offset > 0 else { return 0 }
        return min(offset / room, 1)
    }
}

#if canImport(SwiftUI)
import SwiftUI

/// 遅延で描く縦の `scroll` の、`scrollTo` で止める位置を決めるのに測った長さ（見えている枠の高さと見出しの高さ）。
/// 子の区切りと `stickyInset` は持たない（`scrollTo` の閉包が今の値を渡す）。
@MainActor
final class SduiStickyStops {
    /// 見えている枠の高さ（pt。測れていなければ 0）。
    var viewport: CGFloat = 0
    /// 見出しの子の添字ごとの高さ（測れたものだけ）。
    var headerHeights: [Int: CGFloat] = [:]
    /// 子を順に組む縦の `scroll`（``SduiPrebuiltScrollContent``）で、[index] 番目の子と、その下に見えている枠 1 つ分の子を組ませ、
    /// 組んで描いた後に 2 つ目の引数をその子の高さ（測れなければ `nil`）を渡して呼ぶ（`scrollTo` はそこで動かす。下の子が無いと、
    /// 動かす先が中身の端で止まる）。組み足すものが無ければ偽を返し、呼ばない（すぐ動かしてよい）。
    var prebuild: ((Int, @escaping @MainActor (CGFloat?) -> Void) -> Bool)?

    /// [index] 番目の子の `scrollTo` の印（子の直前の行）。
    static func marker(owner: String, index: Int) -> some View {
        Color.clear.frame(height: CGFloat(SduiStickyStop.markerHeight)).id(SduiScrollAnchor(owner: owner, kind: .child(index)))
    }

    /// [index] 番目の子へ動かすときの行き先（印の子の添字）と `anchor`（``SduiStickyStop``）。
    func target(of index: Int, sections: [SduiScrollSection], inset: CGFloat) -> (index: Int, anchor: UnitPoint) {
        let stop = SduiStickyStop.target(
            of: index, sections: sections, inset: Double(inset), headerHeights: headerHeights.mapValues { Double($0) }
        )
        // 後に子の無い見出しは、印でなく見出しそのものへ動かす。その高さで `anchor` を出すと上端が厳密に合う。
        let isHeader = sections.contains { $0.header == stop.index }
        let height = isHeader ? headerHeights[stop.index].map { Double($0) } ?? SduiStickyStop.markerHeight : SduiStickyStop.markerHeight
        return (stop.index, UnitPoint(x: 0.5, y: SduiStickyStop.anchorY(offset: stop.offset, viewport: Double(viewport), height: height)))
    }

    /// 見出し [header] を枠の真ん中に合わせるときの行き先と `anchor`（``SduiStickyStop/centered(header:sections:viewport:headerHeights:)``）。
    func centered(header: Int, sections: [SduiScrollSection]) -> (index: Int, anchor: UnitPoint)? {
        SduiStickyStop.centered(
            header: header, sections: sections, viewport: Double(viewport), headerHeights: headerHeights.mapValues { Double($0) }
        ).map { ($0.index, UnitPoint(x: 0.5, y: SduiStickyStop.anchorY(offset: $0.offset, viewport: Double(viewport)))) }
    }

    /// 子の区切りが組み替わったとき、見出しでなくなった子の高さを落とす（見出しのままの子の測った高さは残す。
    /// 見出しの `onAppear`・`onChange` が先に書いた値を消さないように）。
    func keepHeaders(of sections: [SduiScrollSection]) {
        let headers = Set(sections.compactMap(\.header))
        headerHeights = headerHeights.filter { headers.contains($0.key) }
    }
}

/// [content] に、出ている間持ち続ける ``SduiStickyStops`` を渡す（描き直しの合図にしないので、`@State` に箱で持つ）。
struct SduiStickyStopsReader<Content: View>: View {
    @ViewBuilder let content: (SduiStickyStops) -> Content
    @State private var stops = SduiStickyStops()

    var body: some View {
        content(stops)
    }
}

/// スクロールの枠に付け、見えている枠の高さを [stops] に書く（[stops] が `nil` なら測らない）。
struct SduiStickyViewportMarker: View {
    let stops: SduiStickyStops?

    var body: some View {
        if let stops {
            GeometryReader { proxy in
                Color.clear
                    .onAppear { stops.viewport = proxy.size.height }
                    .onChange(of: proxy.size.height) { stops.viewport = $0 }
            }
        }
    }
}
#endif
