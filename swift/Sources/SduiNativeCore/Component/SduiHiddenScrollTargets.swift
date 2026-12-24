/// `scrollTo` の `target` の並びが画面に出ていないとき、`firstFit` が別の子を選んだせいかもしれないか（仕様 9 節）。
/// Kotlin の `SduiHiddenScrollTargets` と同じ。
package enum SduiHiddenScrollTargets {
    /// [body] の中の `firstFit` の下に、`id` が [target] の `scroll`・`list`・`grid` があるか。レンダラは、出ている並びが無いときだけ
    /// 聞き、`true` なら報告せずに何もしない（どの子を選ぶかは大きさで決まり、画面を書く人が `if` で避けられないため。`visible` で
    /// 隠した並びは同じ条件の `if` で避けられるので、いつもどおり報告する）。`id` は Unicode スカラーで比べる（NFC と NFD は別）。
    package static func contains(_ body: SduiNode, target: String) -> Bool {
        // 再帰にせず、残りを積んでたどる（深い入れ子でもスタックを使い切らない）。
        var rest: [(node: SduiNode, inside: Bool)] = [(body, false)]
        while let (node, inside) = rest.popLast() {
            if inside, let id = node.id, id.unicodeScalars.elementsEqual(target.unicodeScalars), scrolling.contains(node.type) { return true }
            let below = inside || node.type == "firstFit"
            rest += node.children.map { ($0, below) }
            rest += node.slots.values.map { ($0, below) }
        }
        return false
    }

    private static let scrolling: Set<String> = ["scroll", "list", "grid"]
}
