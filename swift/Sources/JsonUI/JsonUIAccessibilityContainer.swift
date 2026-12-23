import JsonUICore

/// 背景のある枠を読み上げの入れ物（`accessibilityElement(children: .contain)`）にするかを決める（#472）。
///
/// SwiftUI は、背景（色・グラデーション・すりガラス）のある枠の中に読み上げの要素が 1 つだけあると、その要素の範囲を背景の枠
/// いっぱいに広げる（ボタンを囲むカードで、ボタンの範囲がカード全体になる）。入れ物にすると、中の要素は自分の大きさのまま。
///
/// 決め方は、ノードの定義（`props` に書いたキー・テーマ・押す操作）と祖先だけで決まり、式の値には依らない。式の値で入れ物を
/// 付け外しすると、ビューの形が変わって子がまるごと作り直される（子の状態・スクロール位置・`onAppear` が走り直す）ため。
/// 背景のキーがあって値が `null` のときも入れ物にする（入れ物があっても読み上げる順番と内容は変わらない）。
/// SwiftUI の無い Linux でもテストできるよう、ここは SwiftUI に触らない。
enum JsonUIAccessibilityContainer {
    /// 背景を描くスタイルのキー（`background` は色とグラデーションの両方）。
    static let backgroundKeys = ["background", "material"]
    /// 読み上げの指定のキー（仕様 12.1 節）。
    static let accessibilityKeys = ["accessibilityLabel", "accessibilityHint", "accessibilityHidden", "accessibilityHeading", "accessibilitySelected"]

    /// ノードが背景を持ちうるか。`props` に背景のキーか名前付きのスタイル（`style`）があるか、テーマの型ごとの既定
    /// （無ければ組み込みの既定）に背景のキーがあれば真。`props` 全体が式なら、中身が分からないので偽（今までどおり）。
    static func mayHaveBackground(props: JsonUIBinding, type: String, theme: JsonUITheme?) -> Bool {
        guard let keys = keys(of: props) else { return false }
        if keys.contains(where: { has(backgroundKeys + ["style"], $0) }) { return true }
        let defaults: [[String: JsonValue]]
        if let theme, let names = theme.defaults.first(where: { same($0.key, type) })?.value {
            defaults = names.compactMap { name in theme.styles.first(where: { same($0.key, name) })?.value }
        } else {
            defaults = JsonUITheme.standardStyles.first(where: { same($0.key, type) }).map { [$0.value] } ?? []
        }
        return defaults.contains { style in style.keys.contains { has(backgroundKeys, $0) } }
    }

    /// ノードが読み上げの指定を書いているか。書いていれば、外側の読み上げの指定（まとめる・差し替える・ヒント・見出し）が
    /// ノードと子孫に掛かるので、入れ物を挟まない。`props` 全体が式なら、中身が分からないので真（入れ物を挟まない）。
    static func definesAccessibility(props: JsonUIBinding) -> Bool {
        guard let keys = keys(of: props) else { return true }
        return keys.contains { has(accessibilityKeys, $0) }
    }

    /// 枠を入れ物にするか。背景を持ちうる枠のうち、次のどれでもないものだけ:
    /// - 読み上げの指定を書いた枠（入れ物があると、まとめる・ラベル・ヒントが入れ物に付き、中の要素に届かない）
    /// - 押せる枠・メニューのある枠（枠全体を 1 つのボタンとして読む。外から足すボタンの役割が入れ物に付いてしまう）
    /// - 祖先が子孫をまとめる・役割を足す枠の中（[insideGroup]。入れ物があると、まとまりが入れ物で分かれる）
    static func contains(mayHaveBackground: Bool, definesAccessibility: Bool, pressable: Bool, hasMenu: Bool, insideGroup: Bool) -> Bool {
        mayHaveBackground && !definesAccessibility && !pressable && !hasMenu && !insideGroup
    }

    /// 子孫から見て、祖先が子孫をまとめる・役割を足すか（子孫は入れ物にしない）。
    static func groupsDescendants(definesAccessibility: Bool, pressable: Bool, hasMenu: Bool, insideGroup: Bool) -> Bool {
        insideGroup || definesAccessibility || pressable || hasMenu
    }

    /// キーの比べ方は、文字の並び（Unicode のスカラー）が同じものだけを同じとみなす（正規化で同じになるものは別）。
    /// props のキー。値がすべて定数の props は `compile` が 1 つの定数にまとめるので、両方の形から読む。
    /// props 全体が式（中身が分からない）なら nil。
    private static func keys(of props: JsonUIBinding) -> [String]? {
        switch props {
        case let .object(fields): Array(fields.keys)
        case let .constant(.object(fields)): Array(fields.keys)
        default: nil
        }
    }

    private static func same(_ a: String, _ b: String) -> Bool { a.unicodeScalars.elementsEqual(b.unicodeScalars) }
    private static func has(_ keys: [String], _ key: String) -> Bool { keys.contains { same($0, key) } }
}
