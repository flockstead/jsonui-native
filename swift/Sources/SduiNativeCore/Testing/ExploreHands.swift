// 状態をたどる検査（`SduiScreenExplorer`）の手のうち、ノードの `props` と今の値から組み立てるもの。
@MainActor
extension Operation {
    /// `swipeCards` のいちばん上のカードを `event` の向きに払う手（画面のユニットテストの `swipe` と同じ。仕様 14.4 節）。
    /// いちばん上の番号は `bind`（`SduiSwipeDeck.top`）から、`bind` が無い・読めないなら 0。残りのカードが無ければ `nil`。Kotlin と同じ。
    static func deckSwipe(
        _ entry: ExploreNode, event: String, props: [String: JsonValue], locals: [String: JsonValue], store: SduiStore,
        snapshot: JsonValue
    ) -> Operation? {
        let items = props.exactValue(forKey: "items")?.arrayValue ?? []
        // JsonValue は nil リテラルで .null になるので、null を外すのは Optional.none と書く（`nil` だと .null が残る）。
        let bindValue = props.exactValue(forKey: "bind").flatMap { value -> JsonValue? in value == .null ? Optional.none : value }
        let bindAt = "\(entry.location).props.bind"
        let bind = bindValue?.stringValue.flatMap(JsonPath.init(statePath:)).map { JsonPath([SduiStore.stateScope] + $0.segments) }
        var issues: [SduiIssue] = []
        // 読めない bind は報告して、無いときと同じく扱う（画面のユニットテストの実行器と同じ）。
        if bindValue != nil && bind == nil { issues.append(SduiIssue(.invalidProp, at: bindAt, "cannot read the swipeCards bind")) }
        // bind が無い・読めないなら、探索の状態に持つ払った数から（画面のユニットテストの実行器が中で数えるのと同じ）。Kotlin と同じ。
        var top = snapshot[exploreDecks]?[entry.location]?.numberValue.map { Int($0) } ?? 0
        if let bind {
            let sink = ExploreSink()
            top = SduiSwipeDeck.top(of: store.value(at: bind), count: items.count, location: bindAt, report: { sink.append($0) })
            issues += sink.issues
        }
        guard top < items.count else { return nil }
        var cardLocals = locals
        cardLocals["item"] = items[top]
        cardLocals["index"] = .number(Double(top))
        return Operation(
            entry: entry, event: event, list: entry.node.events[event], locals: cardLocals, value: .number(Double(top + 1)), bind: bind,
            deck: DeckSwipe(issues: issues, bound: bind != nil)
        )
    }

    /// 縦の `list` の行（`template` のルート）の `swipeActions` を押す手（仕様 14.1 節。先頭側 → 末尾側、それぞれ書いた順）。
    /// `list` の `axis` は `list` 自身のスコープで評価し、ボタンは行のスコープ（部品を使う行でも args は入れない）で実行する。Kotlin と同じ。
    static func swipeActions(_ entry: ExploreNode, scope: SduiScope) -> [Operation] {
        // sectionHeader のルートも項目の中として評価するが、払えるのは template のルート（行）だけ。
        guard let actions = entry.node.swipeActions, entry.location.hasSuffix(".template"), entry.path.count >= 2 else { return [] }
        let owner = entry.path[entry.path.count - 2]
        guard owner.type == "list", let ownerLocals = entry.locals(in: scope, report: nil, upTo: entry.path.count - 1) else { return [] }
        let ownerScope = ownerLocals.isEmpty ? scope : scope.adding(ownerLocals)
        if owner.propsBinding.evaluate(in: ownerScope, report: nil)["axis"]?.stringValue == "horizontal" { return [] }
        guard let rowLocals = entry.locals(in: scope, report: nil, ownArgs: false) else { return [] }
        let sides: [(name: String, buttons: [SduiMenuItem])] = [("leading", actions.leading), ("trailing", actions.trailing)]
        return sides.flatMap { side, buttons in
            buttons.enumerated().map { i, button in
                Operation(entry: entry, event: "swipeActions.\(side).\(i).onTap", list: button.onTap, locals: rowLocals, pick: i, side: side)
            }
        }
    }

    /// `list` の 1 行目を 2 行目の後ろへ動かす手（画面のユニットテストの `reorder` と同じ。もう一度起こすと並びは元に戻るので、並びの状態は 2 倍までしか
    /// 増えない）。動かせなければ `nil`。ほかの並びはたどらないので、書く `state` は `neverOperable` で確かめられない値とみなす。Kotlin と同じ。
    static func reorder(_ entry: ExploreNode, props: [String: JsonValue], locals: [String: JsonValue], store: SduiStore) -> Operation? {
        guard case let .write(bind, value, moved) = ScreenTestReorder.of(
            type: entry.node.type, props: props, from: 0, to: 1, current: { store.value(at: $0) }
        ) else { return nil }
        return Operation(
            entry: entry, event: "onReorder", list: entry.node.events["onReorder"], locals: locals.merging(moved) { $1 }, value: value, bind: bind,
            free: true, reorders: true
        )
    }
}
