/// 画面のテストの `reorder` の手順で、縦の `list` の行を指で動かしたときの結果（仕様 `docs/spec/screen-tests.md`）。
/// 描画と同じコアの判定（`SduiListReorder`）で決め、状態をたどる検査も同じものを使う。Kotlin の `ScreenTestReorder`・エディタの
/// `screen-test-reorder.ts` と同じ。
enum ScreenTestReorder {
    /// 行が動く。`bind` に `value` を書いてから、`locals` を足して `onReorder` を実行する。
    case write(bind: JsonPath, value: JsonValue, locals: [String: JsonValue])
    /// 元の場所で離した。書かず、`onReorder` も実行しない。
    case unchanged
    /// 動かせない（手順の失敗）。中身は文言用の訳。
    case refused(String)

    /// `type` の部品（評価した `props`）の `from` 番の行を `to` 番へ動かしたときの結果。`current` は Store の今の値を読む。
    static func of(
        type: String, props: [String: JsonValue], from: Int, to: Int, current: (JsonPath) -> JsonValue
    ) -> ScreenTestReorder {
        guard case let .list(list) = SduiComponent.resolve(type: type, props: props, location: "", report: nil), let rule = list.reorder else {
            return .refused("行を並べ替えられる縦の list でない")
        }
        let items = list.entries.map(\.item)
        guard items.indices.contains(from), items.indices.contains(to) else {
            return .refused("\(items.count) 行で、\(from) 番目か \(to) 番目が無い")
        }
        let now = current(rule.bind)
        if SduiListReorder.mismatched(now, items: items) { return .refused("reorder の bind が items と同じ配列でない") }
        guard let moved = SduiListReorder.moved(now, items: items, from: from, to: to) else { return .unchanged }
        return .write(bind: rule.bind, value: moved, locals: ["item": items[from], "index": .number(Double(to))])
    }
}
