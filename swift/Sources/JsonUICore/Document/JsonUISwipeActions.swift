/// 一覧の行を横に払うと出すボタン（ノードの `swipeActions`。仕様 14.1 節）。
///
/// 効くのは縦の `list` の `template` のルート（行）だけで、ほかの所では書いても何もしない（`sticky` と同じ）。
/// ボタンは ``JsonUIMenuItem`` と同じ形（`label`・`icon`・`role`・`onTap`）で、行の端に近い方から JSON の順に並べる。
public struct JsonUISwipeActions: Sendable, Hashable {
    /// 行の始まりの側（左から右の言語では左）から払い出すボタン。端に近い方から JSON の順。
    public internal(set) var leading: [JsonUIMenuItem]
    /// 行の終わりの側（左から右の言語では右）から払い出すボタン。端に近い方から JSON の順。
    public internal(set) var trailing: [JsonUIMenuItem]
    /// 端まで払い切ったら、その側の先頭のボタンを実行するか。既定は `false`。
    public internal(set) var fullSwipe: Bool

    /// 両側のボタン（`leading` の後に `trailing`）。描くときに評価する見出しを集めるのに使う。
    var buttons: [JsonUIMenuItem] { leading + trailing }

    /// ノードの `swipeActions` を読みます。`null`・キーが無い・ボタンが 1 つも無いときは `nil`。
    /// オブジェクトでなければ `<location>` に、`leading`・`trailing` が配列でなければその場所に、`fullSwipe` が bool でなければ
    /// `<location>.fullSwipe` に `invalidNode` を報告します（読めないボタンは読み飛ばして詰め、`fullSwipe` は `false` にする）。
    static func parse(_ value: JsonValue?, location: String, issues: inout [JsonUIIssue]) -> JsonUISwipeActions? {
        guard let value, value != .null else { return nil }
        guard case let .object(f) = value else {
            issues.append(JsonUIIssue(.invalidNode, at: location, "swipeActions must be an object"))
            return nil
        }
        let leading = JsonUIMenuItem.parseList(f["leading"], location: "\(location).leading", issues: &issues, kind: "swipe action")
        let trailing = JsonUIMenuItem.parseList(f["trailing"], location: "\(location).trailing", issues: &issues, kind: "swipe action")
        var fullSwipe = false
        if let v = f["fullSwipe"], v != .null {
            if case let .bool(b) = v {
                fullSwipe = b
            } else {
                issues.append(JsonUIIssue(.invalidNode, at: "\(location).fullSwipe", "swipeActions 'fullSwipe' must be a bool"))
            }
        }
        if leading.isEmpty && trailing.isEmpty { return nil }
        return JsonUISwipeActions(leading: leading, trailing: trailing, fullSwipe: fullSwipe)
    }
}
