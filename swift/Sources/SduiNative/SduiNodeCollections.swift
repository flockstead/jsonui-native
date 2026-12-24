#if canImport(SwiftUI)
import Foundation
import SwiftUI

/// 繰り返し（`list`・`grid`・`pager`・`swipeCards`）と、データの状態で描き分ける `async` を描く。
extension SduiNodeView {
    /// `list`。
    @ViewBuilder
    func listContent(_ list: SduiComponent.List, style: SduiStyle, props: [String: JsonValue], propsLocation: String, inner: SduiRenderContext) -> some View {
        SduiCollectionView(
            node: node, location: location, locals: locals, itemKeys: itemKeys, context: inner,
            entries: list.entries, layout: .list(axis: list.axis, spacing: list.spacing),
            sections: list.sections,
            contentPadding: style.padding?.swiftUI ?? EdgeInsets(),
            scrollState: list.axis == .vertical && !unscrolledAxes(style).contains(.vertical) ? scrollStateSink(list.scrollState) : nil,
            refresh: refreshAction(axis: list.axis),
            endReached: endReachedAction(props: props, propsLocation: propsLocation),
            startReached: endReachedAction(props: props, propsLocation: propsLocation, edge: .start),
            anchor: list.anchor,
            reorder: reorderAction(list, propsLocation: propsLocation)
        )
    }

    /// `grid`。
    @ViewBuilder
    func gridContent(_ grid: SduiComponent.Grid, style: SduiStyle, props: [String: JsonValue], propsLocation: String, inner: SduiRenderContext) -> some View {
        SduiCollectionView(
            node: node, location: location, locals: locals, itemKeys: itemKeys, context: inner,
            entries: grid.entries, layout: .grid(columns: grid.columns, minColumnWidth: grid.minColumnWidth, spacing: grid.spacing),
            contentPadding: style.padding?.swiftUI ?? EdgeInsets(),
            scrollState: unscrolledAxes(style).contains(.vertical) ? nil : scrollStateSink(grid.scrollState),
            refresh: refreshAction(axis: .vertical),
            endReached: endReachedAction(props: props, propsLocation: propsLocation),
            startReached: endReachedAction(props: props, propsLocation: propsLocation, edge: .start)
        )
    }

    /// `pager`。
    @ViewBuilder
    func pagerContent(_ pager: SduiComponent.Pager, propsLocation: String, inner: SduiRenderContext) -> some View {
        let value = pager.bind.map { context.model.store.value(at: $0) } ?? .null
        SduiPagerView(
            node: node, location: location, locals: locals, itemKeys: itemKeys, context: inner, pager: pager,
            page: SduiComponent.Pager.page(
                of: value, count: pager.entries.count, location: "\(propsLocation).bind", report: context.report
            ),
            latestValue: { pager.bind.map { context.model.store.value(at: $0) } ?? .null },
            commit: { write(.number(Double($0)), to: pager.bind, propsLocation: propsLocation) }
        )
    }

    /// `swipeCards`（仕様 14.4 節）。払い切ったら、次の番号を `bind` に書いてから、払ったカードの `item`・`index` で
    /// `onSwipeLeft` / `onSwipeRight` を実行する。書けたか（`bind` が無ければ真）を返す。
    @ViewBuilder
    func swipeCardsContent(_ cards: SduiComponent.SwipeCards, propsLocation: String, inner: SduiRenderContext) -> some View {
        let count = cards.entries.count
        SduiSwipeCardsView(
            node: node, location: location, locals: locals, itemKeys: itemKeys, context: inner, cards: cards,
            boundTop: cards.bind.map {
                SduiSwipeDeck.top(
                    of: context.model.store.value(at: $0), count: count, location: "\(propsLocation).bind", report: context.report
                )
            },
            commit: { direction, entry in
                let event = direction == .left ? "onSwipeLeft" : "onSwipeRight"
                // 書けなければ（報告済み）、払わなかったことにしてアクションも実行しない。
                if let path = cards.bind, !context.model.commitInput(
                    .number(Double(entry.index + 1)), to: path, onChange: nil, at: location, gateKey: gateKey(event),
                    propsLocation: propsLocation, locals: locals, runner: context.runner, report: context.report
                ) {
                    return false
                }
                fire(event, extra: entry.locals)
                return true
            }
        )
    }

    /// `async`（仕様 14.2 節）: `data.<source>` から描くスロットを決める。`loading` / `error` のスロットが無ければ
    /// アプリの既定のプレースホルダ。`content` が無いのはパースの問題（報告済み）なので何も描かない。
    @ViewBuilder
    func asyncContent(style: SduiStyle, inner: SduiRenderContext) -> some View {
        // 名前はコアの `target(of:)` で、この場所の範囲から引く（自分の data は子孫だけに見えるので、外側の範囲。仕様 11.1 節）。
        let target = node.fields["source"]?.stringValue.flatMap { context.dataScope.target(of: $0) }
        let phase = SduiAsyncPhase.of(target.map { context.model.store.value(at: $0.path) })
        if let slot = node.slots[phase.rawValue] {
            // 状態ごとに別のビューにする（content に替わったら onAppear が実行され、loading 側の状態は引き継がない。Compose と同じ）。
            // 枠の大きさを決めるスタイル（``SduiStyle/ownsFrame``）の無い async は自分の枠を持たず、中身は async の親の並びに
            // 直に置いたように大きさを決める（仕様 14.2 節）。背景・枠線などの見た目だけのスタイルも同じで、見た目は外側の
            // sduiStyle が中身の外枠に描く。親の向きを渡し、fill の中身がほかの子を測った残りを分け合うようにする。
            // Compose の SduiAsyncView と同じく、交わる向きを合わせる並べ方は渡さない。
            // 枠の大きさを決めるスタイルのある async は自分の枠を持つので、向きを渡さず ZStack で包む（Compose の Box(modifier) に当たる）。
            // 包まないと、中身の並べ方の値（SduiStretchKey など。内側が勝つ）が async 自身の値を上書きし、
            // height: fill の async が残りを分け合わず、固定の大きさの async が中身の fill に負ける（#492 の pager と同じ）。
            let plain = !style.ownsFrame
            let view = AnyView(SduiNodeView(
                node: slot, location: "\(location).\(phase.rawValue)", locals: locals, itemKeys: itemKeys, context: inner,
                parentAxis: plain ? parentAxis : nil
            ))
            if plain {
                view.id(phase.rawValue)
            } else {
                ZStack(alignment: .topLeading) { view }.id(phase.rawValue)
            }
        } else if phase != .content {
            if let placeholder = context.asyncPlaceholder {
                placeholder(phase) { [model = context.model, source = node.fields["source"]?.stringValue, scope = context.dataScope] in
                    if let source { model.retry(source, in: scope) }
                }
            } else if phase == .loading {
                ProgressView()
            }
        }
    }
}
#endif
