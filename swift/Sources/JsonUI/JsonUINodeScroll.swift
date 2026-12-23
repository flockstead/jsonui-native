#if canImport(SwiftUI)
import Foundation
import SwiftUI

/// `scroll`（自分でスクロールする・同じ向きの中で並べる）・`scrollTo`・貼り付く子・`scrollState` を描く。
extension JsonUINodeView {
    /// `scroll`。同じ向きの scroll の中では並べるだけ、それ以外は自分でスクロールする。
    @ViewBuilder
    func scrollNode(_ scroll: JsonUIComponent.Scroll, component: JsonUIComponent, style: JsonUIStyle, inner: JsonUIRenderContext) -> some View {
        if unscrolledAxes(style).contains(scroll.axis) {
            // 同じ向きの scroll の中では、スクロールさせずに並べるだけ（Compose と同じ）。ScrollView が無いので、
            // 枠より大きい子のはみ出しはここで切る（仕様 13 節。スクロールの向きは中身の大きさなので切れない）。
            scrollContent(scroll, inner: inner).clipped()
        } else if component.hugsCrossAxis(style: style, parentAxis: parentAxis) {
            // column の中の横・row の中の縦で主軸の長さが無ければ、中身の大きさを取る（仕様 13 節。提案された残りに広がらない）。
            // 中身の大きさを取らない scroll には fixedSize を掛けない（掛けない形を main と同じに保ち、描き方を変えない）。
            // 中身の大きさを測るので、貼り付く子が無ければ子を全部描く（LazyVStack は見えていない子の幅を測らない）。
            scrollView(scroll, inner: inner, unbounded: unscrolledAxes(style), measuresContent: true)
                .fixedSize(horizontal: scroll.axis == .vertical, vertical: scroll.axis == .horizontal)
        } else {
            scrollView(scroll, inner: inner, unbounded: unscrolledAxes(style))
        }
    }

    /// 外側の `scroll`・`marquee` が並べていて、このノード（スタイル [style]）の中でも大きさに上限の無い向き。この向きに動く
    /// `scroll`・`list`・`grid` は自分ではスクロールせずに並べる（外の scroll が動く）。間か自分にその向きの固定の大きさ
    /// （`width`・`height`・`aspectRatio`）があれば上限があるので、自分でスクロールする（仕様 13 節。Compose は測る制約の上限で決める）。
    func unscrolledAxes(_ style: JsonUIStyle) -> Set<JsonUIAxis> {
        unboundedAxes.subtracting(style.boundedAxes)
    }

    /// `scrollState`（仕様 13 節）の書き先。自分でスクロールするときだけ作る。
    func scrollStateSink(_ binding: JsonUIScrollStateBinding?) -> JsonUIScrollStateSink? {
        JsonUIScrollStateSink.make(binding, store: context.model.store, propsLocation: "\(location).props", report: context.report)
    }

    /// 自分でスクロールする `scroll`。`scrollTo` の行き先・引っ張って更新・sticky を受ける。
    /// [unbounded] は、中身に渡す上限の無い向き（``unscrolledAxes(_:)``。スクロールの向きを足して渡す）。
    /// [measuresContent] は、交わる向きに中身の大きさを取る（`fixedSize` を掛ける）とき。貼り付く子が無ければ子を全部描く。
    func scrollView(
        _ scroll: JsonUIComponent.Scroll, inner: JsonUIRenderContext, unbounded: Set<JsonUIAxis>, measuresContent: Bool = false
    ) -> some View {
        // 貼り付く子（sticky）は、自分でスクロールする縦の scroll だけで効かせる（仕様 1.1 節）。縦は貼り付く子が無くても
        // かたまりが 1 つあり、LazyVStack で見えている子だけを描く（仕様 13 節）。ただし中身の幅を取る縦は、貼り付く子が無ければ
        // 全部描く（見えていない子の幅を測れない）。
        // 外側の横の scroll の中（幅に上限が無い）も、中身の幅を取るので同じ。
        let measures = measuresContent || scrollingAxes.contains(.horizontal)
        let eager = scroll.axis != .vertical || (measures && !node.children.contains { $0.sticky != nil })
        let sections = eager ? [] : JsonUIScrollSection.sections(of: node.children, in: childScope(inner), report: context.report)
        // 上に重ねた固定のヘッダーの高さ（stickyInset）。貼り付く位置・scrollTo で止める位置・節の線をこれだけ下げる（仕様 13 節）。
        let inset = scroll.axis == .vertical ? CGFloat(scroll.stickyInset) : 0
        let sink = scrollStateSink(scroll.axis == .vertical ? scroll.scrollState : nil).map { base in
            var sink = base
            // 節（section）を決めるのに、すぐ中の子の id（visible が偽なら nil）と貼り付く子を渡す（仕様 13.8 節）。
            let scope = childScope(inner)
            let ids = node.children.map { child in
                (child.visible?.evaluate(in: scope, report: nil).isTruthy ?? true) ? child.id : nil
            }
            sink.spy = JsonUIScrollStateSink.Spy(
                owner: owner, ids: ids, sticky: Set(sections.compactMap(\.header)), lazy: !sections.isEmpty, inset: Double(inset)
            )
            return sink
        }
        let effects = scrollEffects(scroll, inner: inner)
        // 貼り付く子が無ければ、子を順に組んで持ち続ける（見えている子だけを描く代わりに、止まっている間に先を組む。#1046）。
        let prebuilds = !sections.isEmpty && sections.allSatisfy { $0.header == nil }
        return JsonUIStickyStopsReader { stops in ScrollViewReader { proxy in
            ScrollView(scroll.axis == .horizontal ? .horizontal : .vertical, showsIndicators: scroll.showsIndicators) {
                // 縦は、貼り付く子があれば LazyVStack で見えている子だけを組み立て、無ければ子を順に組んで持ち続ける（sections は縦なら空にならない。仕様 13 節）。
                Group {
                    if sections.isEmpty {
                        scrollContent(scroll, inner: inner, inset: inset, effects: effects)
                    } else if prebuilds {
                        JsonUIPrebuiltScrollContent(owner: owner, count: node.children.count, alignment: scroll.alignment, stops: stops) { index in
                            anchoredChild(index, axis: .vertical, inner: inner, inset: inset, effects: effects)
                        }
                    } else {
                        stickyContent(sections, alignment: scroll.alignment, inner: inner, inset: inset, stops: stops, effects: effects)
                    }
                }
                // scrollEdge のバーに、中身が先頭から動いたかを伝える（仕様 1.4 節）。
                .jsonUIScrollEdgeContent(vertical: scroll.axis == .vertical)
                // scrollState にスクロールの様子を書く（縦だけ。仕様 13 節）。
                .jsonUIScrollStateContent(sink)
                // scrollEffect の、末尾を越えて引っ張った長さを測る（仕様 13.9 節）。
                .jsonUIScrollEffectContent(effects != nil, space: effects?.space ?? "")
            }
            // 中身の appear に、このスクロールが見せている範囲を渡す（仕様 1.1 節「出現の動き」）。
            .modifier(JsonUIAppearViewportModifier())
            // scrollEffect の子を測る座標と、中身が止まっているときの上の位置（仕様 13.9 節）。
            .jsonUIScrollEffectHost(effects != nil, space: effects?.space ?? "")
            .jsonUIScrollStateGeometry()
            .modifier(JsonUIScrollEdgeReporter(vertical: scroll.axis == .vertical))
            // stickyInset の所に見出しを貼り付ける（遅延で描く縦の scroll だけ測る）。
            .modifier(JsonUIStickyInsetModifier(inset: inset, enabled: !sections.isEmpty))
            // scrollTo で止める位置を決めるのに、見えている枠の高さを測る（遅延で描く縦の scroll だけ）。
            .background(JsonUIStickyViewportMarker(stops: sections.isEmpty ? nil : stops))
            .jsonUIRefreshable(refreshAction(axis: scroll.axis))
            // scrollTo の target になる（仕様 9 節）。
            .modifier(JsonUIScrollTargetModifier(id: node.id, targets: context.model.scrollTargets) { position, animated in
                scrollTo(
                    position, proxy: proxy, axis: scroll.axis, animated: animated, scope: childScope(inner),
                    stops: sections.isEmpty ? nil : stops, sections: sections, inset: inset,
                    prebuild: prebuilds ? stops.prebuild : nil
                )
            })
            // scrollTo の外に掛け、節へ動かし始めたことを受け取る（仕様 13.8 節の section）。
            .jsonUIScrollState(sink)
        } }
        .environment(\.jsonUIScrollingAxes, scrollingAxes.union([scroll.axis]))
        .environment(\.jsonUIUnboundedAxes, unbounded.union([scroll.axis]))
    }

    /// `scroll` の中身。子は交わる向きに `alignment` で揃える（SwiftUI の既定の中央に頼らない。仕様 13 節）。並び自体も、
    /// ScrollView の中で中央に寄らないよう、交わる向きいっぱいの枠に `alignment` で置く。その枠は提案された大きさ（`scroll` の枠）に
    /// ちょうど合わせる（`minHeight: 0`）ので、枠より大きい子は大きさを保ったまま揃えの向きにはみ出し、ScrollView が枠で切る。
    /// 先頭・末尾と子に `scrollTo` の印を付ける（大きさ 0 の印なので、並びは変わらない）。
    /// [effects] は、自分でスクロールする縦の `scroll` で、子に掛ける `scrollEffect`（仕様 13.9 節）。
    @ViewBuilder
    func scrollContent(
        _ scroll: JsonUIComponent.Scroll, inner: JsonUIRenderContext, inset: CGFloat = 0, effects: JsonUIScrollEffectPlan? = nil
    ) -> some View {
        if scroll.axis == .horizontal {
            HStack(alignment: scroll.alignment.vertical, spacing: 0) { anchoredChildren(axis: .horizontal, inner: inner) }
                .frame(minHeight: 0, maxHeight: .infinity, alignment: Alignment(horizontal: .leading, vertical: scroll.alignment.vertical))
        } else {
            VStack(alignment: scroll.alignment.horizontal, spacing: 0) {
                anchoredChildren(axis: .vertical, inner: inner, inset: inset, effects: effects)
            }
                .frame(minWidth: 0, maxWidth: .infinity, alignment: Alignment(horizontal: scroll.alignment.horizontal, vertical: .top))
        }
    }

    /// `scroll` の子を、`scrollTo` の印を付けて順に描く。[inset] は `stickyInset`（縦だけ。`scrollTo` でその長さだけ手前で止める）。
    @ViewBuilder
    func anchoredChildren(axis: JsonUIAxis, inner: JsonUIRenderContext, inset: CGFloat = 0, effects: JsonUIScrollEffectPlan? = nil) -> some View {
        JsonUIScrollAnchor.marker(owner: owner, .top)
        ForEach(node.children.indices, id: \.self) { index in anchoredChild(index, axis: axis, inner: inner, inset: inset, effects: effects) }
        JsonUIScrollAnchor.marker(owner: owner, .bottom)
    }

    /// [index] 番目の子を、`scrollTo` の印を付けて描く。不変条件は `child` と同じ。
    /// [inset] は、`scrollTo` で止める位置を子の上端より手前にする長さ（`stickyInset`）。印の枠だけを上に延ばし、
    /// 並びは変えない（値が変わっても子の View の形は同じなので、作り直さない）。`VStack`・`HStack` の中だけで使う
    /// （`LazyVStack` の中では印の枠を延ばしても効かないので、``JsonUIStickyScrollContent`` は別の行に印を置く）。
    func anchoredChild(
        _ index: Int, axis: JsonUIAxis, inner: JsonUIRenderContext, inset: CGFloat = 0, effects: JsonUIScrollEffectPlan? = nil
    ) -> some View {
        measuredChild(index, axis: axis, inner: inner, effects: effects)
            .padding(.top, inset)
            .modifier(JsonUIScrollAnchorModifier(owner: owner, kind: .child(index)))
            .padding(.top, -inset)
    }

    /// [index] 番目の子を描き、scrollState の節（section）を決めるのに、節（id の子）と貼り付く子の枠を測る
    /// （測り手がいるときだけ。仕様 13.8 節）。不変条件は `child` と同じ。
    /// [effects] は、子に掛ける `scrollEffect`（仕様 13.9 節）。測るのは効果を掛ける前の枠で、scrollTo の印より内側に掛ける
    /// （印と節を測る枠は動かさない）。
    func measuredChild(
        _ index: Int, axis: JsonUIAxis, inner: JsonUIRenderContext, effects: JsonUIScrollEffectPlan? = nil
    ) -> some View {
        let measured = node.children[index].id != nil || node.children[index].sticky != nil
        return child(index, axis: axis, inner: inner)
            .jsonUIScrollEffect(
                effects.flatMap { _ in JsonUIScrollEffect.of(node.children[index]) }, space: effects?.space ?? "",
                stretches: effects?.stretchIndex == index
            )
            .modifier(JsonUIScrollSpyMarker(index: index, owner: owner, enabled: measured))
    }

    /// `scrollTo` の行き先へ動かす。`key` は、すぐ中の子のうち `id` が同じ最初のもの。無ければ `false`。
    /// その子を描いていない（`visible` が偽）なら、動かさずに `true`（指した先はあるので報告しない。仕様 9 節）。
    /// [stops] は、遅延で描く縦の `scroll` で子へ動かすときの止める位置を決めるのに測った長さ（それ以外は `nil`）。
    /// [sections]・[inset] は、そのときの子の区切りと `stickyInset`（描いたときの値。止める位置はこれと [stops] から決める）。
    func scrollTo(
        _ position: JsonUIScrollRequest.Position, proxy: ScrollViewProxy, axis: JsonUIAxis, animated: Bool, scope: JsonUIScope,
        stops: JsonUIStickyStops? = nil, sections: [JsonUIScrollSection] = [], inset: CGFloat = 0,
        prebuild: ((Int, @escaping @MainActor (CGFloat?) -> Void) -> Bool)? = nil
    ) -> Bool {
        var kind: JsonUIScrollAnchor.Kind
        switch position {
        case .top: kind = .top
        case .bottom: kind = .bottom
        case let .key(key):
            guard let index = JsonUIScrollRequest.childIndex(of: key, in: node.children) else { return false }
            let shown = node.children[index].visible?.evaluate(in: scope, report: context.report).isTruthy ?? true
            guard shown else { return true }
            kind = .child(index)
        }
        var anchor: UnitPoint?
        let requested = kind
        if case let .child(index) = kind, let stops {
            let target = stops.target(of: index, sections: sections, inset: inset)
            kind = .child(target.index)
            anchor = target.anchor
        }
        // 子を順に組む `scroll` では、行き先の子（末尾なら全部）とその下の 1 画面分を先に組ませ、組んで描いた後に動かす
        // （組んでいない子には印が無く、下の子が無いと中身の端で止まる。#1046）。
        let target: Int?
        switch kind {
        case .bottom: target = node.children.count - 1
        case let .child(index): target = index
        default: target = nil
        }
        if let target, let prebuild, prebuild(target, { [kind, anchor] height in
            // 止める位置（`anchor`）は見えている枠の高さで決まるので、組み終えた今の値で出し直す（初めの描画では枠がまだ測れていない）。
            // この `scroll` には子の前の印の行が無く、印は子そのものなので、子の高さで出す。
            var at = anchor
            if case let .child(index) = requested, let stops {
                let stop = JsonUIStickyStop.target(of: index, sections: sections, inset: Double(inset), headerHeights: [:])
                let y = JsonUIStickyStop.anchorY(
                    offset: stop.offset, viewport: Double(stops.viewport), height: height.map { Double($0) } ?? JsonUIStickyStop.markerHeight
                )
                at = UnitPoint(x: 0.5, y: y)
            }
            JsonUIScrollAnchor.scroll(proxy, owner: owner, to: kind, axis: axis, animated: animated, anchor: at)
        }) {
            return true
        }
        JsonUIScrollAnchor.scroll(proxy, owner: owner, to: kind, axis: axis, animated: animated, anchor: anchor)
        return true
    }

    /// 遅延で描く縦の `scroll` の中身（仕様 1.1 節・13 節）。かたまりごとに `Section` にし、貼り付く子をその見出しにする
    /// （``JsonUIStickyScrollContent``。`scrollTo` で節へ動かしたとき、見出しの直下に止める）。
    func stickyContent(
        _ sections: [JsonUIScrollSection], alignment: JsonUIAlignment, inner: JsonUIRenderContext, inset stickyInset: CGFloat,
        stops: JsonUIStickyStops, effects: JsonUIScrollEffectPlan? = nil
    ) -> some View {
        let scope = childScope(inner)
        let children = node.children
        return JsonUIStickyScrollContent(
            owner: owner, sections: sections, alignment: alignment, inset: stickyInset, stops: stops,
            // 子を描くか（JsonUINodeView が子を描くときと同じ読み方。scrollTo の判定とも同じ）。
            shown: { children[$0].visible?.evaluate(in: scope, report: nil).isTruthy ?? true }
        ) { index in
            measuredChild(index, axis: .vertical, inner: inner, effects: effects)
        }
    }

    /// 自分でスクロールする縦の `scroll` の子に掛ける `scrollEffect`（仕様 13.9 節）。効果のある子が無い・横なら `nil`。
    /// 子の `visible` で引き伸ばす子が替わるのは、`sections`・`ids` と同じく、子の `visible` が読む state が変わると
    /// この `scroll` も描き直す前提に乗る（``JsonUINodeView`` の描き直しの範囲）。
    func scrollEffects(_ scroll: JsonUIComponent.Scroll, inner: JsonUIRenderContext) -> JsonUIScrollEffectPlan? {
        guard scroll.axis == .vertical, node.children.contains(where: { JsonUIScrollEffect.of($0) != nil }) else { return nil }
        let scope = childScope(inner)
        let stretchIndex = JsonUIScrollEffect.stretchIndex(
            children: node.children,
            shown: { node.children[$0].visible?.evaluate(in: scope, report: nil).isTruthy ?? true },
            refreshes: JsonUIRefreshRule.of(events: node.events, axis: .vertical) == .enabled
        )
        return JsonUIScrollEffectPlan(space: jsonUIScrollEffectSpace(owner: owner), stretchIndex: stretchIndex)
    }
}

/// `scroll` の子に掛ける `scrollEffect` の段取り（測る座標の名前と、引き伸ばす子）。
struct JsonUIScrollEffectPlan {
    let space: String
    let stretchIndex: Int?
}
#endif
