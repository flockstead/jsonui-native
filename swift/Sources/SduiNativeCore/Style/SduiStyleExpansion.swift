extension SduiStyle {
    /// 名前付きのスタイルを参照する `props` のキー（仕様 15.1 節）。
    static let styleKey = "style"
    /// 名前付きのスタイルに書けるキー（12 節のスタイル）。
    static let styleKeys = [
        "padding", "width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "aspectRatio", "background", "cornerRadius", "border", "opacity", "shadow", "offset", "blur", "material", "ignoresSafeArea", "backgroundIgnoresSafeArea", "animation",
        "typography", "fontSize", "fontWeight", "color", "textAlign", "maxLines", "minimumScaleFactor", "textOverflow", "textScaling",
        "fontFamily", "italic", "lineHeight", "letterSpacing", "textDecoration",
    ]
    /// ノードか `props.style` に書くと、組み込みの既定の文字の大きさ・太さを重ねなくなる面の見た目のキー（仕様 15.2 節）。
    static let standardDropTriggers = ["background", "border", "material"]
    /// `props.style` の配列で使う名前の数の上限。超えた分は報告して読み飛ばす。
    public static let maxStyleReferences = 32

    /// 名前付きのスタイル（仕様 15.1 節）を、評価済みの `props` の下に重ねて返します。
    ///
    /// 重ねる順は、テーマの `defaults` の `type` の既定（キーが無ければ組み込みの既定 ``SduiTheme/standardStyles``）→ `props.style`（`@style/<名前>` かその配列。前から順）→ ノードの
    /// `props`（後ろが勝つ）。ノードの値が `null` のキーはスタイルの値を使う。重ねるのはキーごと。
    /// `props.style` が `@style/` の形（文字列か、`@style/` の文字列と `null` だけの配列）でなければ、名前付きのスタイルの
    /// 参照ではないので、そのまま残して報告しない（カスタムコンポーネントの `style` を壊さない）。参照なら取り除き、
    /// テーマに無い名前は `invalidProp`（`<location>.style`、配列なら `<location>.style.<番号>`）を報告して読み飛ばす。
    public static func expand(
        _ props: [String: JsonValue], type: String, location: String, theme: SduiTheme?, report: SduiIssueReporter?
    ) -> [String: JsonValue] {
        let defaults = SduiTheme.defaultStyles(for: type, in: theme)
        let at = "\(location).\(styleKey)"
        let references = props.exactValue(forKey: styleKey).flatMap { styleReferences($0, at: at, report: report) }
        guard !defaults.isEmpty || references != nil else { return props }
        var merged: [String: JsonValue] = [:]
        for style in defaults {
            for (key, value) in style { merged[key] = value }
        }
        var fromReferences: Set<String> = []
        for (name, itemAt) in references ?? [] {
            guard let style = theme?.style(named: name) else {
                report?(SduiIssue(.invalidProp, at: itemAt, "expected a @style/ token defined in the theme"))
                continue
            }
            for (key, value) in style {
                merged[key] = value
                fromReferences.insert(key)
            }
        }
        // 組み込みの既定の文字の大きさ・太さは、後ろ（props.style・ノード）に typography か、面の見た目（background・border・material）が
        // あれば重ねない（typography を効かせる。見た目を書いたボタンは両 OS で同じ文字にする。仕様 15.2 節）。
        func written(_ key: String) -> Bool {
            (props.exactValue(forKey: key).map { !$0.isNull } ?? false) || fromReferences.contains(key)
        }
        if theme?.defaults.exactValue(forKey: type) == nil, (["typography"] + standardDropTriggers).contains(where: written) {
            for key in ["fontSize", "fontWeight"] where !fromReferences.contains(key) { merged.removeValue(forKey: key) }
        }
        for (key, value) in props {
            if references != nil, key.unicodeScalars.elementsEqual(styleKey.unicodeScalars) { continue }
            if value.isNull, merged.exactValue(forKey: key) != nil { continue }
            merged[key] = value
        }
        return merged
    }

    /// `props.style` の値が名前付きのスタイルの参照なら、名前（`@style/` の後ろ。空のこともある）と場所の列。参照でなければ `nil`。
    private static func styleReferences(_ value: JsonValue, at: String, report: SduiIssueReporter?) -> [(String, String)]? {
        let prefix = "@style/".unicodeScalars
        func name(_ item: JsonValue) -> String? {
            guard let text = item.stringValue, text.unicodeScalars.starts(with: prefix) else { return nil }
            return String(String.UnicodeScalarView(text.unicodeScalars.dropFirst(prefix.count)))
        }
        switch value {
        case .string:
            return name(value).map { [($0, at)] }
        case let .array(items):
            var names: [(String, String)] = []
            for (i, item) in items.enumerated() {
                if item.isNull { continue }
                guard let n = name(item) else { return nil }
                names.append((n, "\(at).\(i)"))
            }
            guard !names.isEmpty else { return nil }
            if names.count > maxStyleReferences {
                report?(SduiIssue(.invalidProp, at: at, "too many styles (up to \(maxStyleReferences))"))
                return Array(names.prefix(maxStyleReferences))
            }
            return names
        default:
            return nil
        }
    }
}
