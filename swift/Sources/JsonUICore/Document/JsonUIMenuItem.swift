/// `button`・`icon` に書くメニュー（ノードの `menu`。仕様 13 節）の 1 項目。一覧の行を払うと出すボタン（``JsonUISwipeActions``）も同じ形。
///
/// 押すとメニューが開き、項目を選ぶと `onTap` を実行します。並びは JSON の順です。
public struct JsonUIMenuItem: Sendable, Hashable {
    /// 項目の役割。見た目（赤など）を決める。
    public enum Role: String, Sendable, Hashable {
        /// ふつうの項目。
        case `default`
        /// 削除など、元に戻せない操作。
        case destructive
    }

    /// 項目の文字（`${}` を書ける。描くときに評価する）。
    public internal(set) var label: JsonUIBinding
    /// 項目に添えるアイコンの名前（仕様 13.5 節）。無ければ文字だけ。
    public internal(set) var icon: String?
    /// 項目の役割。既定は `default`。
    public internal(set) var role: Role
    /// 選ばれたときに実行するアクション列。
    public internal(set) var onTap: JsonUIActionList

    /// 項目の文字を評価して、表示する文字列にします。数値・bool は `${}` の埋め込みと同じ形にし、
    /// 配列・オブジェクトは `<location>.label` に `invalidProp` を報告して空文字にします。
    /// `location` はこの項目の場所（`body.menu.0` など）。
    public func title(in scope: JsonUIScope, report: JsonUIIssueReporter? = nil, location: String) -> String {
        let value = label.evaluate(in: scope, report: report)
        switch value {
        case .array, .object:
            report?(JsonUIIssue(.invalidProp, at: "\(location).label", "menu item 'label' must be a string, number or bool"))
            return ""
        default:
            return JsonUITemplate.embed(value)
        }
    }

    /// ノードの `menu`（と `swipeActions` の `leading`・`trailing`）を読みます。読めない項目は報告して読み飛ばし、残りを詰めます。
    /// `null`・キーが無いときは空。配列でなければ `<location>` に報告して空。`kind` は報告の文言で使う名前。
    static func parseList(
        _ value: JsonValue?, location: String, issues: inout [JsonUIIssue], kind: String = "menu"
    ) -> [JsonUIMenuItem] {
        guard let value, value != .null else { return [] }
        guard case let .array(entries) = value else {
            issues.append(JsonUIIssue(.invalidNode, at: location, "\(kind) must be an array"))
            return []
        }
        var items: [JsonUIMenuItem] = []
        for (i, entry) in entries.enumerated() {
            let at = "\(location).\(i)"
            guard case let .object(f) = entry else {
                issues.append(JsonUIIssue(.invalidNode, at: at, "\(kind) item must be an object"))
                continue
            }
            guard let rawLabel = f["label"], rawLabel != .null else {
                issues.append(JsonUIIssue(.invalidNode, at: at, "\(kind) item needs 'label'"))
                continue
            }
            var collected: [JsonUIIssue] = []
            let label = JsonUINode.compileCollecting(rawLabel, location: "\(at).label", into: &collected)
            issues.append(contentsOf: collected)

            var icon: String?
            if let v = f["icon"], v != .null {
                if let s = v.stringValue, !s.isEmpty {
                    icon = s
                } else {
                    issues.append(JsonUIIssue(.invalidNode, at: "\(at).icon", "\(kind) item 'icon' must be a non-empty string"))
                }
            }

            var role = Role.default
            if let v = f["role"], v != .null {
                if let s = v.stringValue, let parsed = Role(rawValue: s) {
                    role = parsed
                } else {
                    issues.append(JsonUIIssue(.invalidNode, at: "\(at).role", "\(kind) item 'role' must be 'default' or 'destructive'"))
                }
            }

            let onTap = JsonUIActionList.parse(f["onTap"], location: "\(at).onTap", issues: &issues)
            items.append(JsonUIMenuItem(label: label, icon: icon, role: role, onTap: onTap))
        }
        return items
    }
}
