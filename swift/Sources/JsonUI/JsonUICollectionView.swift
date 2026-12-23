#if canImport(SwiftUI)
import Combine
import JsonUICore
import SwiftUI

/// `list`・`grid`（仕様 14.1 節）。項目ごとに `template` を `item`・`index` を足したスコープで描き、空なら `empty`。
/// 見えている項目だけを描く（Lazy のスタック・グリッド）。項目の同一性はコアが決めたキー。
struct JsonUICollectionView: View {
    /// 外側の `scroll` が並べていて、大きさに上限の無い向き（ノードの固定の大きさで外した後）。この向きの `list`・`grid` は
    /// 自分ではスクロールしない（仕様 14.1 節）。
    @Environment(\.jsonUIUnboundedAxes) private var unboundedAxes
    /// 開いている行を 1 つにする（`swipeActions`）。
    @StateObject private var swipe = JsonUISwipeCoordinator()
    /// 下から並べる縦の `list` を下端に付けたままにする材料（``JsonUIBottomAnchorDriver``）。`@StateObject` は初めの 1 回だけ作る
    /// （親が描き直すたびに箱を作り直さない）。箱は変化を知らせない。
    @StateObject private var bottomAnchor = JsonUIBottomAnchorBox()
    /// 前に項目が入っても見ている項目の位置を保つ材料（``JsonUIKeepPosition``）。箱は変化を知らせない。
    @StateObject private var keepPosition = JsonUIKeepPositionBox()

    enum Layout {
        case list(axis: JsonUIAxis, spacing: Double)
        case grid(columns: Int, spacing: Double)
    }

    let node: JsonUINode
    let location: String
    let locals: [String: JsonValue]
    let itemKeys: [String]
    let context: JsonUIRenderContext
    let entries: [JsonUIListEntry]
    let layout: Layout
    /// 縦の `list` を `section` で区切ったかたまり（仕様 14.1 節）。空か、スロット `sectionHeader` が無ければ区切らずに並べる。
    var sections: [JsonUIListSection] = []
    /// ノードの `padding`。項目の並びの外側に、スクロールする範囲の内側として付ける（項目は枠の端までスクロールする。仕様 14.1 節）。
    /// `empty` を描くときは、その周りに付ける。
    var contentPadding = EdgeInsets()
    /// `scrollState`（仕様 13 節）の書き先。縦の並びが自分でスクロールするときだけ渡す。
    var scrollState: JsonUIScrollStateSink?
    /// 引っ張って更新（`onRefresh`）の処理。`nil` なら引っ張れない。縦の `list` と `grid` で使う。
    /// 項目が無く `empty` を描いているときはスクロールしないので引っ張れない（仕様 14.1 節）。
    var refresh: (@Sendable () async -> Void)?
    /// 末尾に近づいたとき（`onEndReached`）の処理。`nil` なら何もしない。
    var endReached: JsonUIEndReached?
    /// 先頭に近づいたとき（`onStartReached`）の処理。`nil` なら何もしない。
    var startReached: JsonUIEndReached?
    /// 並べ始める端（仕様 14.1 節。コアが横の `list` では `top` にする）。
    var anchor: JsonUIListAnchor = .top

    var body: some View {
        content
            // 項目が無くなったら、次に並んだときに初めてと同じく下端から見せる（並びが消えている間は、並びに付けた
            // 材料が届かない）。ほかの画面へ移って戻ったとき（onDisappear・onAppear）は位置を保つので、ここで分ける。
            .onChange(of: entries.isEmpty) { empty in
                if empty { bottomAnchor.reset() }
            }
    }

    @ViewBuilder
    private var content: some View {
        if entries.isEmpty {
            if node.slots["header"] != nil || node.slots["footer"] != nil {
                // 頭・末尾があれば、empty の上と下に置く（絞り込みの行などが、項目が無くなっても消えないように。仕様 14.1 節）。
                VStack(alignment: .leading, spacing: slotSpacing) {
                    slot("header")
                    if let empty = node.slots["empty"] {
                        ZStack(alignment: .topLeading) {
                            AnyView(JsonUINodeView(
                                node: empty, location: "\(location).empty", locals: locals, itemKeys: itemKeys, context: context
                            ))
                        }
                    }
                    slot("footer")
                }
                .padding(contentPadding)
            } else if let empty = node.slots["empty"] {
                // 入れ物で包み、空の部品が付ける layoutValue（panel の「並べ方の外」など）を list・grid の外へ出さない。
                // 出すと、親の並べ方が list・grid 自身を並べ方の外とみなし、間隔を取らずに重ねる（#524。#481 と同じ形）。
                ZStack(alignment: .topLeading) {
                    AnyView(JsonUINodeView(
                        node: empty, location: "\(location).empty", locals: locals, itemKeys: itemKeys, context: context
                    ))
                }
                .padding(contentPadding)
            }
        } else if let template = node.slots["template"] {
            ScrollViewReader { proxy in
                collection(template, proxy: proxy)
                    // scrollTo の target になる（仕様 9 節）。項目が無い（empty を描いている）間と、同じ向きの scroll の中
                    // （外の scroll が動く。Compose では自分でスクロールしない）では入らない。
                    .modifier(JsonUIScrollTargetModifier(
                        id: unboundedAxes.contains(axis) ? nil : node.id, targets: context.model.scrollTargets
                    ) { position, animated in
                        scrollTo(position, proxy: proxy, animated: animated)
                    })
                    .modifier(JsonUIResetToTopModifier(ticker: resetTicker) {
                        JsonUIScrollAnchor.scroll(proxy, owner: owner, to: .top, axis: axis, animated: false)
                    })
            }
        }
    }

    /// 頭（`header`）・末尾（`footer`）と項目の間の間隔（項目どうしの間隔と同じ。仕様 14.1 節）。
    private var slotSpacing: Double {
        switch layout {
        case let .list(_, spacing): spacing
        case let .grid(_, spacing): spacing
        }
    }

    /// スロット `header`・`footer` を描く（無ければ何も置かない）。項目の `item`・`index` は持たない（並びの外のスコープで描く）。
    @ViewBuilder
    private func slot(_ name: String) -> some View {
        if let slotNode = node.slots[name] {
            AnyView(JsonUINodeView(node: slotNode, location: "\(location).\(name)", locals: locals, itemKeys: itemKeys, context: context))
        }
    }

    /// 並びの向き（`scrollTo` の印の合わせ方）。
    private var axis: JsonUIAxis {
        if case let .list(axis, _) = layout { return axis }
        return .vertical
    }

    /// 読むデータソースの 1 ページ目が別の `request` の結果に替わった（並べ替え・絞り込みを変えた）合図。来たら先頭に戻す
    /// （仕様 14.1 節。前の位置のままだと、新しい並びの先頭が隠れる）。自分でスクロールしない（同じ向きの scroll の中）・
    /// 下から並べる・データソースを読まない並びは `nil`（戻さない）。
    private var resetTicker: JsonUIRedrawTicker? {
        guard node.dataReads != .none, !unboundedAxes.contains(axis), anchor != .bottom else { return nil }
        return context.model.dataResets.ticker(for: node.dataReads)
    }

    /// 下から並べ、下端に付けたままにする（縦の `list` が自分でスクロールするときだけ。同じ向きの scroll の中では外の scroll が動く）。
    private var bottomAnchorBox: JsonUIBottomAnchorBox? {
        guard case .list(.vertical, _) = layout, anchor == .bottom, !unboundedAxes.contains(.vertical) else { return nil }
        return bottomAnchor
    }

    /// 前に項目が入っても見ている項目の位置を保つ（`onStartReached` を持ち、自分で縦にスクロールする `list`・`grid` だけ。
    /// 同じ向きの scroll の中では外の scroll が動く。仕様 14.1 節）。
    private var keepPositionBox: JsonUIKeepPositionBox? {
        guard startReached != nil, axis == .vertical, !unboundedAxes.contains(.vertical) else { return nil }
        return keepPosition
    }

    /// 先頭に近づいたときの、`id` の項目の処理。位置を戻している間と、前に足したばかりの項目は、描かれたことを伝えない
    /// （``JsonUIKeepPositionBox/holds(_:)``）。下から並べる `list` は、開いて下端へ合わせ終えるまでも伝えない
    /// （``JsonUIBottomAnchorBox/holdsStart``。合わせ終えたら、見えている行で伝え直す＝``startEpoch``）。
    private func startReached(for id: JsonUIKeepPosition.ID) -> JsonUIEndReached? {
        guard var startReached else { return nil }
        let keep = keepPositionBox
        let bottom = bottomAnchorBox
        if keep != nil || bottom != nil {
            startReached.paused = { keep?.holds(id) == true || bottom?.holdsStart == true }
        }
        return startReached
    }

    /// 先頭の判定を伝え直す合図（下から並べる `list` が下端へ合わせ終えるたびに変わる）。
    private var startEpoch: Int { bottomAnchorBox?.placements ?? 0 }

    /// 位置を保つ並びの `ScrollView` に付ける（保たないなら何もしない）。
    private func keepPositionModifier(_ proxy: ScrollViewProxy) -> JsonUIKeepPositionModifier {
        let box = keepPositionBox
        return JsonUIKeepPositionModifier(
            box: box, ids: box == nil ? [] : entries.map(\.id), proxy: proxy, owner: owner, bottomAnchor: bottomAnchorBox
        )
    }

    /// 下から並べる縦の `list` の `ScrollView` に付ける（上から並べるなら何もしない）。
    private func bottomAnchorModifier(_ proxy: ScrollViewProxy) -> JsonUIBottomAnchorModifier {
        JsonUIBottomAnchorModifier(box: bottomAnchorBox, lastKey: entries.last?.key, count: entries.count, proxy: proxy, owner: owner)
    }

    /// 持ち主（`scrollTo` の印を、入れ子の並びの印と分ける）。
    private var owner: String { JsonUIDataScope.owner(location: location, itemKeys: itemKeys) }

    /// 項目の並び。先頭・末尾に `scrollTo` の印を置く（大きさ 0。Lazy の並びの外に置くので、グリッドの升を取らない）。
    @ViewBuilder
    private func collection(_ template: JsonUINode, proxy: ScrollViewProxy) -> some View {
        let anchored = bottomAnchorModifier(proxy)
        if axis == .vertical, unboundedAxes.contains(.vertical) {
            // 縦の scroll の中の縦の list・grid は、自分ではスクロールせず、項目を全部並べて中身の高さになる（外の scroll が動く。
            // Compose と同じ。仕様 14.1 節）。
            plainCollection(template)
        } else {
            scrollingCollection(template, proxy: proxy, anchored: anchored)
                // 自分でスクロールする並びの中（行・header・footer）は、動く向きに上限が無い（Compose の LazyColumn・LazyRow の項目と
                // 同じ）。行の中の同じ向きの scroll・list・grid は自分ではスクロールせずに並べる（仕様 13 節）。
                .environment(\.jsonUIUnboundedAxes, unboundedAxes.union([axis]))
        }
    }

    /// 外の縦の `scroll` の中の縦の `list`・`grid`。項目を全部描き、`grid` は `columns` ずつ横に並べる（最後の行が欠けても列の幅は同じ）。
    private func plainCollection(_ template: JsonUINode) -> some View {
        VStack(alignment: .leading, spacing: slotSpacing) {
            slot("header")
            switch layout {
            case .list:
                if !sections.isEmpty, let header = node.slots["sectionHeader"] {
                    // 自分でスクロールしないので貼り付けず、かたまりごとに見出しを行の前に並べる（Compose と同じ。仕様 14.1 節）。
                    plainSectionedItems(template, header: header)
                } else {
                    ForEach(entries) { entry in row(template, entry) }
                }
            case let .grid(columns, spacing):
                let count = max(columns, 1)
                let rows = stride(from: 0, to: entries.count, by: count).map { Array(entries[$0 ..< min($0 + count, entries.count)]) }
                ForEach(rows, id: \.first?.id) { cells in
                    HStack(alignment: .top, spacing: spacing) {
                        ForEach(cells) { entry in
                            row(template, entry).frame(maxWidth: .infinity, alignment: .topLeading)
                        }
                        ForEach(0 ..< (count - cells.count), id: \.self) { _ in Color.clear.frame(maxWidth: .infinity, maxHeight: 0) }
                    }
                }
            }
            slot("footer")
        }
        .padding(contentPadding)
    }

    @ViewBuilder
    private func scrollingCollection(_ template: JsonUINode, proxy: ScrollViewProxy, anchored: JsonUIBottomAnchorModifier) -> some View {
        switch layout {
        case let .list(axis, spacing):
            if axis == .horizontal {
                ScrollView(.horizontal) {
                    HStack(alignment: .top, spacing: 0) {
                        JsonUIScrollAnchor.marker(owner: owner, .top)
                        HStack(alignment: .top, spacing: spacing) {
                            slot("header")
                            LazyHStack(alignment: .top, spacing: spacing) { items(template) }
                            slot("footer")
                        }
                        .padding(contentPadding)
                        JsonUIScrollAnchor.marker(owner: owner, .bottom)
                    }
                }
                .modifier(JsonUIAppearViewportModifier())
            } else if !sections.isEmpty, let header = node.slots["sectionHeader"] {
                // かたまりごとに Section にし、見出しを上端に貼り付ける（縦の scroll の sticky と同じ描き方）。
                ScrollView(.vertical) {
                    VStack(alignment: .leading, spacing: 0) {
                        JsonUIScrollAnchor.marker(owner: owner, .top)
                        VStack(alignment: .leading, spacing: spacing) {
                            slot("header")
                            LazyVStack(alignment: .leading, spacing: spacing, pinnedViews: [.sectionHeaders]) {
                                sectionedItems(template, header: header)
                            }
                            .modifier(JsonUIKeepPositionTargets(enabled: keepPositionBox != nil))
                            slot("footer")
                        }
                        .padding(contentPadding)
                        JsonUIScrollAnchor.marker(owner: owner, .bottom)
                    }
                    .jsonUIScrollEdgeContent()
                    .jsonUIScrollStateContent(scrollState)
                    .modifier(JsonUIBottomAnchorContent(box: anchored.box))
                }
                .modifier(JsonUIAppearViewportModifier())
                .jsonUIScrollStateGeometry()
                .modifier(JsonUIScrollEdgeReporter())
                .modifier(anchored)
                .modifier(keepPositionModifier(proxy))
                .jsonUIScrollState(scrollState)
                .jsonUIRefreshable(refresh)
            } else {
                ScrollView(.vertical) {
                    VStack(alignment: .leading, spacing: 0) {
                        JsonUIScrollAnchor.marker(owner: owner, .top)
                        VStack(alignment: .leading, spacing: spacing) {
                            slot("header")
                            LazyVStack(alignment: .leading, spacing: spacing) { items(template) }
                                .modifier(JsonUIKeepPositionTargets(enabled: keepPositionBox != nil))
                            slot("footer")
                        }
                        .padding(contentPadding)
                        JsonUIScrollAnchor.marker(owner: owner, .bottom)
                    }
                    .jsonUIScrollEdgeContent()
                    .jsonUIScrollStateContent(scrollState)
                    .modifier(JsonUIBottomAnchorContent(box: anchored.box))
                }
                .modifier(JsonUIAppearViewportModifier())
                .jsonUIScrollStateGeometry()
                .modifier(JsonUIScrollEdgeReporter())
                .modifier(anchored)
                .modifier(keepPositionModifier(proxy))
                .jsonUIScrollState(scrollState)
                .jsonUIRefreshable(refresh)
            }
        case let .grid(columns, spacing):
            // columns はコアが 1〜12 に収める。ここの max は、0 列の LazyVGrid を作らないための念のため。
            let grid = Array(
                repeating: GridItem(.flexible(), spacing: spacing, alignment: .topLeading),
                count: max(columns, 1)
            )
            ScrollView(.vertical) {
                VStack(alignment: .leading, spacing: 0) {
                    JsonUIScrollAnchor.marker(owner: owner, .top)
                    // 頭・末尾は升の外に置き、全部の列にまたがる。
                    VStack(alignment: .leading, spacing: spacing) {
                        slot("header")
                        LazyVGrid(columns: grid, alignment: .leading, spacing: spacing) { items(template) }
                            .modifier(JsonUIKeepPositionTargets(enabled: keepPositionBox != nil))
                        slot("footer")
                    }
                    .padding(contentPadding)
                    JsonUIScrollAnchor.marker(owner: owner, .bottom)
                }
                .jsonUIScrollEdgeContent()
                .jsonUIScrollStateContent(scrollState)
            }
            .modifier(JsonUIAppearViewportModifier())
            .jsonUIScrollStateGeometry()
            .modifier(JsonUIScrollEdgeReporter())
            .modifier(keepPositionModifier(proxy))
            .jsonUIScrollState(scrollState)
            .jsonUIRefreshable(refresh)
        }
    }

    /// `scrollTo` の行き先へ動かす。`key` は項目のキー（`key` で引けた項目だけ）。無ければ `false`。
    private func scrollTo(_ position: JsonUIScrollRequest.Position, proxy: ScrollViewProxy, animated: Bool) -> Bool {
        let kind: JsonUIScrollAnchor.Kind
        switch position {
        case .top: kind = .top
        case .bottom: kind = .bottom
        case let .key(key):
            guard let index = JsonUIScrollRequest.entryIndex(of: key, in: entries) else { return false }
            kind = .entry(entries[index].id)
        }
        // 下から並べる並びは、動き終わった位置で下端にいるかを覚え直す（下端へなら追い直し、ほかへなら追うのをやめる）。
        bottomAnchorBox?.programmaticMove(animated: animated)
        JsonUIScrollAnchor.scroll(proxy, owner: owner, to: kind, axis: axis, animated: animated)
        return true
    }

    /// 項目を描く。`ForEach` の ID を `scrollTo` の印にする（まだ作っていない項目へも `ScrollViewReader` が動かせるように）。
    private func items(_ template: JsonUINode) -> some View {
        let owner = owner
        return ForEach(entries.map { (JsonUIScrollAnchor(owner: owner, kind: .entry($0.id)), $0) }, id: \.0) { _, entry in
            row(template, entry)
        }
    }

    /// 区切った項目を描く。かたまりごとに `Section` にし、見出しの項目（かたまりの先頭）の `item`・`index` で `sectionHeader` を描く。
    /// 値の無いかたまりは `Section` にせずに行だけを並べる（見出しの空の場所に間隔を入れない。Compose と同じ）。
    /// 項目の `ForEach` の ID は [items] と同じ（`scrollTo` の印）。
    /// 不変条件: [sections] の添字は [entries] の添字（どちらもコアが同じ項目から作る）。念のため範囲外の添字は描かない。
    private func sectionedItems(_ template: JsonUINode, header: JsonUINode) -> some View {
        let owner = owner
        return ForEach(sectionGroups(), id: \.id) { group in
            if let entry = group.header {
                Section {
                    sectionRows(group.rows, template: template, owner: owner)
                } header: {
                    AnyView(JsonUINodeView(
                        node: header,
                        location: "\(location).sectionHeader",
                        locals: locals.merging(entry.locals) { _, inner in inner },
                        itemKeys: itemKeys + [entry.key],
                        context: context
                    ))
                }
            } else {
                sectionRows(group.rows, template: template, owner: owner)
            }
        }
    }

    /// 外の縦の `scroll` の中で区切った項目を描く。見出しは貼り付けず、かたまりの行の前に並べる（間隔は行と同じ）。
    /// 値の無いかたまりは見出しを描かない（``sectionedItems`` と同じ）。
    private func plainSectionedItems(_ template: JsonUINode, header: JsonUINode) -> some View {
        ForEach(sectionGroups(), id: \.id) { group in
            if let entry = group.header {
                AnyView(JsonUINodeView(
                    node: header,
                    location: "\(location).sectionHeader",
                    locals: locals.merging(entry.locals) { _, inner in inner },
                    itemKeys: itemKeys + [entry.key],
                    context: context
                ))
            }
            ForEach(group.rows) { entry in row(template, entry) }
        }
    }

    private func sectionRows(_ rows: [JsonUIListEntry], template: JsonUINode, owner: String) -> some View {
        ForEach(rows.map { (JsonUIScrollAnchor(owner: owner, kind: .entry($0.id)), $0) }, id: \.0) { _, entry in
            row(template, entry)
        }
    }

    /// 描くかたまり。ID は区切りの値と、同じ値のかたまりの何番目か（かたまりの頭に項目が入っても変わらない。
    /// 先頭の項目のキーにすると、入ったときにかたまりの行がすべて作り直されて状態を失う）。
    private func sectionGroups() -> [SectionGroup] {
        var seen: [[Unicode.Scalar]?: Int] = [:]
        var result: [SectionGroup] = []
        for section in sections {
            let rows = section.rows.filter { entries.indices.contains($0) }.map { entries[$0] }
            guard let first = rows.first else { continue }
            let value = first.section.map { Array($0.unicodeScalars) }
            let count = seen[value, default: 0]
            seen[value] = count + 1
            let header = section.header.flatMap { entries.indices.contains($0) ? entries[$0] : nil }
            result.append(SectionGroup(id: SectionGroup.ID(value: value, occurrence: count), header: header, rows: rows))
        }
        return result
    }

    /// 区切った項目のひとかたまり。ID の型は印（JsonUIScrollAnchor）と分ける（同じ ID だと scrollTo の行き先が 2 つになる）。
    private struct SectionGroup {
        struct ID: Hashable {
            var value: [Unicode.Scalar]?
            var occurrence: Int
        }

        var id: ID
        var header: JsonUIListEntry?
        var rows: [JsonUIListEntry]
    }

    /// 1 つの項目を `template` で描く。縦の `list` で行に `swipeActions` があれば、払うとボタンを出す（仕様 14.1 節）。
    private func row(_ template: JsonUINode, _ entry: JsonUIListEntry) -> some View {
        let rowLocals = locals.merging(entry.locals) { _, inner in inner }
        let view = AnyView(JsonUINodeView(
            node: template,
            location: "\(location).template",
            locals: rowLocals,
            itemKeys: itemKeys + [entry.key],
            context: context
        ))
        return swipeable(view, template: template, entry: entry, locals: rowLocals)
            .jsonUIEndReached(endReached, index: entry.index, count: entries.count)
            .jsonUIEndReached(startReached(for: entry.id), index: entry.index, count: entries.count, epoch: startEpoch)
            // 下から並べる並びは、末尾の項目の高さを測る（伸びたら下端に付け直す）。
            .modifier(JsonUIBottomAnchorLastRow(
                box: entry.id == entries.last?.id ? bottomAnchorBox : nil, key: entry.key
            ))
            // 前に項目が入っても位置を保つ並びは、項目の枠を測る（見えている先頭の項目を覚える）。
            .modifier(JsonUIKeepPositionRow(box: keepPositionBox, id: entry.id))
    }

    /// 行を払えるようにする（縦の `list` の `template` のルートの `swipeActions` だけ。ほかはそのまま）。
    /// 見出しは行と同じく、読む `state`・`env`・画面の `data` が変わったら描き直し、Store の今の値で評価する。
    @ViewBuilder
    private func swipeable(_ view: AnyView, template: JsonUINode, entry: JsonUIListEntry, locals rowLocals: [String: JsonValue]) -> some View {
        if case let .list(axis, _) = layout, axis == .vertical, let actions = template.swipeActions {
            let rowLocation = "\(location).template"
            let keys = itemKeys + [entry.key]
            let model = context.model
            let readsNow = model.document.readsNow && template.readsNow
            JsonUISwipeRow(
                actions: actions,
                rowKey: entry.key,
                context: context,
                locals: rowLocals,
                readsEnv: readsNow || !template.envReads.isEmpty,
                location: "\(rowLocation).swipeActions",
                coordinator: swipe,
                nowTicker: readsNow ? model.nowTicker : model.idleTicker,
                envTicker: template.envReads == .none ? model.idleTicker : model.envTickers.ticker(for: template.envReads),
                stateTicker: template.stateReads == .none ? model.idleTicker : model.stateTickers.ticker(for: template.stateReads),
                dataTicker: template.dataReads == .none ? model.idleTicker : model.dataTickers.ticker(for: template.dataReads)
            ) { side, index in
                let items = side == .leading ? actions.leading : actions.trailing
                guard items.indices.contains(index), !items[index].onTap.isEmpty else { return }
                let event = "swipeActions.\(side.rawValue).\(index).onTap"
                context.model.trigger(
                    items[index].onTap, at: "\(rowLocation).\(event)",
                    gateKey: JsonUIDataScope.owner(location: rowLocation, itemKeys: keys) + "#" + event,
                    locals: rowLocals, runner: context.runner
                )
            } content: {
                view
            }
        } else {
            view
        }
    }
}

/// 合図（``JsonUIRedrawTicker``）が進んだら `reset` を呼ぶ（購読し直したときに流れる今の値では呼ばない）。`ticker` が `nil` なら何もしない。
private struct JsonUIResetToTopModifier: ViewModifier {
    let ticker: JsonUIRedrawTicker?
    let reset: () -> Void

    func body(content: Content) -> some View {
        if let ticker {
            content.onReceive(ticker.$tick.dropFirst()) { _ in reset() }
        } else {
            content
        }
    }
}
#endif
