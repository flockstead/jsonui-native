/// アプリのデザインシステムのトークン（色・余白・角丸・文字の組み合わせ）。
///
/// JSON の `props` では `"@color/primary"`・`"@space/m"`・`"@radius/card"`・`"@typography/body"`・`"@style/button"` の形で参照し、
/// コアが値に置き換える（`docs/spec/schema-v1.md` の 15 節）。名前は正規化せず、コードポイントの並びで比べる。
/// ライト・ダークは ``appearance`` と ``darkColors`` で持つ（仕様 15.3 節）。レンダラが端末の設定から ``colorScheme(system:)`` で
/// 今の見た目を決め、``resolved(for:)`` で色を選んだテーマで解釈する。起動後のブランドカラーの差し替えは、アプリがその時の
/// テーマを渡し直して解釈し直す。
/// 正規等価な名前（NFC と NFD など）を 2 つ持たせないこと（Swift の `Dictionary` は 1 つにまとめる）。
/// 範囲外の値（長さが 0〜10000 でない、`typography` が不正）は、テーマに無いものとして `invalidProp` を報告する。
public struct JsonUITheme: Sendable, Hashable {
    /// `@color/<名前>`。
    public var colors: [String: JsonUIColor]
    /// `@space/<名前>`（長さ。0〜10000）。
    public var spaces: [String: Double]
    /// `@radius/<名前>`（長さ。0〜10000）。
    public var radii: [String: Double]
    /// `@typography/<名前>`。
    public var typography: [String: JsonUITypography]
    /// `@style/<名前>`（名前付きのスタイル。`props.style` で重ねる `props`。仕様 15.1 節）。12 節のスタイルのキーだけを使い、
    /// ほかのキーと `null` の値は使わない。
    public var styles: [String: [String: JsonValue]]
    /// `type` ごとの既定のスタイル（`styles` の名前を前から順に重ねる。仕様 15.1 節）。`styles` に無い名前は使わない。
    /// `type` のキーがあれば、その `type` の組み込みの既定（``standardStyles``）の代わりになる。空の配列なら既定のスタイルを
    /// 何も重ねない（`button` を文字だけで描く）。
    public var defaults: [String: [String]]
    /// ダークのときだけ使う色（`@color/<名前>`。仕様 15.3 節）。同じ名前の ``colors`` の代わりになる。JSON では
    /// `colors` の値に `{"light": …, "dark": …}` と書いたものの `dark`。
    public var darkColors: [String: JsonUIColor]
    /// 端末のライト・ダークに合わせるか、どちらかに固定するか（仕様 15.3 節）。
    public var appearance: JsonUIAppearance

    /// テーマの `defaults` に `type` のキーが無いときに重ねる、組み込みの既定のスタイル（`type` → スタイルの `props`。仕様 15.2 節）。
    ///
    /// iOS では `button` を標準の塗りつぶしのボタン（青地・白い文字・角丸）に似せた値で描く。Android（Kotlin の実装）は
    /// Material の塗りのボタンに似せた値で、ここだけはプラットフォームで値が違う。アプリのボタンを使うときは、テーマの
    /// `defaults["button"]` に自分のスタイルの名前を入れる（空の配列なら文字だけ）。標準の値をもとに一部だけ変えたスタイルを
    /// 作るときに読む（例: 色だけ変えて `styles` に置き、`defaults` で指す）。値は OS の標準の見た目に合わせて変わりうる。
    public static let standardStyles: [String: [String: JsonValue]] = [
        "button": [
            "background": .string("#007AFF"),
            "color": .string("#FFFFFF"),
            "cornerRadius": .number(10),
            "padding": .object(["horizontal": .number(16), "vertical": .number(10)]),
            "fontWeight": .string("semibold"),
            "textAlign": .string("center"),
        ],
    ]

    public init(
        colors: [String: JsonUIColor] = [:],
        spaces: [String: Double] = [:],
        radii: [String: Double] = [:],
        typography: [String: JsonUITypography] = [:],
        styles: [String: [String: JsonValue]] = [:],
        defaults: [String: [String]] = [:],
        darkColors: [String: JsonUIColor] = [:],
        appearance: JsonUIAppearance = .system
    ) {
        self.colors = colors
        self.spaces = spaces
        self.radii = radii
        self.typography = typography
        self.styles = styles
        self.defaults = defaults
        self.darkColors = darkColors
        self.appearance = appearance
    }

    /// 端末の見た目が `system` のときに描く見た目。``appearance`` が `light` / `dark` ならそれ（端末の設定によらない）。
    public func colorScheme(system: JsonUIColorScheme) -> JsonUIColorScheme {
        fixedScheme ?? system
    }

    /// ``appearance`` で固定した見た目。`system` なら `nil`（端末のまま）。
    public var fixedScheme: JsonUIColorScheme? {
        appearance.fixedScheme
    }

    /// `scheme` の見た目の色を ``colors`` に入れたテーマ（``darkColors`` は空）。ダークなら ``darkColors`` が同じ名前の
    /// ``colors`` に勝つ。ほかの値はそのまま。
    public func resolved(for scheme: JsonUIColorScheme) -> JsonUITheme {
        var theme = self
        if scheme == .dark { theme.colors.merge(darkColors) { _, dark in dark } }
        theme.darkColors = [:]
        return theme
    }

    /// JSON（`{appearance, colors, spaces, radii, typography, styles, defaults}`）から読みます（`colors` の値は色か `{light, dark}`）。サーバから取得したテーマを使うときのため。
    /// 読めない値は `location` の下に `invalidTheme` を報告して読み飛ばす。`null` の値は報告せずに飛ばす。
    public static func parse(_ json: JsonValue, location: String = "theme", report: JsonUIIssueReporter?) -> JsonUITheme {
        guard let root = json.objectValue else {
            if !json.isNull { report?(JsonUIIssue(.invalidTheme, at: location, "theme must be an object")) }
            return JsonUITheme()
        }
        // 報告の順（未知のキー → appearance → colors → … → defaults）を保つため、上から順に読む。
        let reader = ThemeReader(root: root, location: location, report: report)
        reader.reportUnknownKeys()
        let appearance = reader.appearance()
        let colors = reader.colors()
        let spaces = reader.lengths("spaces")
        let radii = reader.lengths("radii")
        let typography = reader.typography()
        let styles = reader.styles()
        let defaults = reader.defaults(styles: styles)
        return JsonUITheme(
            colors: colors.light, spaces: spaces, radii: radii, typography: typography, styles: styles,
            defaults: defaults, darkColors: colors.dark, appearance: appearance
        )
    }

    /// 長さのトークン（`@space/…`・`@radius/…`）の値。無い・範囲外なら `nil`。
    func lengthToken(_ token: JsonUIToken) -> Double? {
        let table: [String: Double]
        switch token.group {
        case .space: table = spaces
        case .radius: table = radii
        default: return nil
        }
        return table.exactValue(forKey: token.name).flatMap { PropReader.length(.number($0)) }
    }

    func colorToken(_ token: JsonUIToken) -> JsonUIColor? {
        token.group == .color ? colors.exactValue(forKey: token.name) : nil
    }

    /// 名前付きのスタイルの `props`。12 節のスタイルのキーと `null` でない値だけ（コードで作ったテーマにも同じ決まりを掛ける）。
    func style(named name: String) -> [String: JsonValue]? {
        styles.exactValue(forKey: name).map { style in
            style.filter { key, value in
                !value.isNull && JsonUIStyle.styleKeys.contains(where: { $0.unicodeScalars.elementsEqual(key.unicodeScalars) })
            }
        }
    }

    /// `type` のノードに先に重ねるスタイルの列。テーマの `defaults` に `type` のキーが無ければ組み込みの既定（仕様 15.2 節）。
    static func defaultStyles(for type: String, in theme: JsonUITheme?) -> [[String: JsonValue]] {
        if let names = theme?.defaults.exactValue(forKey: type), let theme {
            return names.compactMap { theme.style(named: $0) }
        }
        return standardStyles.exactValue(forKey: type).map { [$0] } ?? []
    }

    func typographyToken(_ token: JsonUIToken) -> JsonUITypography? {
        guard token.group == .typography, let t = typography.exactValue(forKey: token.name), t.isValid else { return nil }
        return t
    }
}

/// テーマの見た目の決め方（JSON の `appearance`。仕様 15.3 節）。
public enum JsonUIAppearance: String, Sendable, Hashable, CaseIterable {
    /// 端末のライト・ダークに合わせる（既定）。
    case system
    /// 端末の設定によらず、いつもライトで描く。
    case light
    /// 端末の設定によらず、いつもダークで描く。
    case dark

    /// 固定した見た目。`system` なら `nil`（端末のまま）。
    public var fixedScheme: JsonUIColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

/// 描く見た目（ライトかダーク）。
public enum JsonUIColorScheme: String, Sendable, Hashable {
    /// ライト。
    case light
    /// ダーク。
    case dark
}

/// 文字の組み合わせ（`@typography/<名前>`）。`props` で `fontSize`・`fontWeight` を書けば、そちらが勝つ。
public struct JsonUITypography: Sendable, Hashable {
    /// 文字の大きさ（0 より大きく 1000 まで）。
    public var fontSize: Double?
    /// 文字の太さ（100〜900、100 刻み）。
    public var fontWeight: Int?

    public init(fontSize: Double? = nil, fontWeight: Int? = nil) {
        self.fontSize = fontSize
        self.fontWeight = fontWeight
    }

    var isValid: Bool {
        (fontSize.map { $0 > 0 && $0 <= JsonUITextStyle.maxFontSize } ?? true)
            && (fontWeight.map { $0 >= 100 && $0 <= 900 && $0 % 100 == 0 } ?? true)
    }

    static func read(_ object: [String: JsonValue], location: String, report: JsonUIIssueReporter?) -> JsonUITypography {
        let reader = PropReader(props: object, location: location, theme: nil, code: .invalidTheme, report: report)
        for key in object.keys.sorted(by: JsonValue.utf16Less)
        where !["fontSize", "fontWeight"].contains(where: { $0.unicodeScalars.elementsEqual(key.unicodeScalars) }) {
            report?(JsonUIIssue(.invalidTheme, at: "\(location).\(key)", "unknown typography key"))
        }
        return JsonUITypography(fontSize: JsonUITextStyle.fontSize(reader), fontWeight: JsonUITextStyle.fontWeight(reader))
    }
}

/// `props` に書くトークンの参照（`@<種類>/<名前>`）。
struct JsonUIToken: Hashable {
    enum Group: String, CaseIterable {
        case color, space, radius, typography, style
    }

    var group: Group
    var name: String

    /// `@<種類>/<名前>` を読む。種類が知らないもの・名前が空なら `nil`。トークンの形でない文字列も `nil`。
    static func parse(_ value: JsonValue) -> JsonUIToken? {
        guard let text = value.stringValue else { return nil }
        let scalars = Array(text.unicodeScalars)
        guard scalars.first == "@", let slash = scalars.firstIndex(of: "/") else { return nil }
        var groupText = String.UnicodeScalarView()
        groupText.append(contentsOf: scalars[1..<slash])
        var nameText = String.UnicodeScalarView()
        nameText.append(contentsOf: scalars[(slash + 1)...])
        guard !nameText.isEmpty,
              let group = Group.allCases.first(where: { $0.rawValue.unicodeScalars.elementsEqual(groupText) })
        else { return nil }
        return JsonUIToken(group: group, name: String(nameText))
    }
}

/// テーマの JSON のまとまり（`colors`・`spaces` など）を 1 つずつ読む。読めない値は `location` の下に `invalidTheme` を報告する。
private struct ThemeReader {
    static let keys = ["appearance", "colors", "spaces", "radii", "typography", "styles", "defaults"]

    let root: [String: JsonValue]
    let location: String
    let report: JsonUIIssueReporter?

    /// まとまり `name` の `null` でない項目（名前の UTF-16 の順）。無い・`null` なら空、オブジェクトでなければ報告して空。
    func group(_ name: String) -> [(String, JsonValue)] {
        guard let value = root.exactValue(forKey: name), !value.isNull else { return [] }
        guard let object = value.objectValue else {
            report?(JsonUIIssue(.invalidTheme, at: "\(location).\(name)", "expected an object"))
            return []
        }
        return object.keys.sorted(by: JsonValue.utf16Less).compactMap { key in
            object[key].flatMap { $0.isNull ? nil : (key, $0) }
        }
    }

    func invalid(_ at: String, _ expected: String) {
        report?(JsonUIIssue(.invalidTheme, at: "\(location).\(at)", "expected \(expected)"))
    }

    func reportUnknownKeys() {
        for key in root.keys.sorted(by: JsonValue.utf16Less)
        where !Self.keys.contains(where: { $0.unicodeScalars.elementsEqual(key.unicodeScalars) }) {
            report?(JsonUIIssue(.invalidTheme, at: "\(location).\(key)", "unknown theme key"))
        }
    }

    /// `appearance`。無い・`null`・読めないなら `system`（読めなければ報告する）。
    func appearance() -> JsonUIAppearance {
        guard let value = root.exactValue(forKey: "appearance"), !value.isNull else { return .system }
        if let appearance = value.stringValue.flatMap({ text in
            JsonUIAppearance.allCases.first { $0.rawValue.unicodeScalars.elementsEqual(text.unicodeScalars) }
        }) {
            return appearance
        }
        invalid("appearance", "system, light or dark")
        return .system
    }

    /// `colors`。色ならライトに、`{light, dark}` ならライトとダークに入れる。
    func colors() -> (light: [String: JsonUIColor], dark: [String: JsonUIColor]) {
        var light: [String: JsonUIColor] = [:]
        var dark: [String: JsonUIColor] = [:]
        for (name, value) in group("colors") {
            if let color = value.stringValue.flatMap(JsonUIColor.parse) {
                light[name] = color
            } else if let pair = Self.colorPair(value) {
                light[name] = pair.light
                dark[name] = pair.dark
            } else {
                invalid("colors.\(name)", "\(PropReader.colorExpected) or {light, dark}")
            }
        }
        return (light, dark)
    }

    /// `{"light": 色, "dark": 色}`（ちょうどこの 2 つのキーで、どちらも色）。それ以外は `nil`。
    static func colorPair(_ value: JsonValue) -> (light: JsonUIColor, dark: JsonUIColor)? {
        guard let object = value.objectValue, object.count == 2,
              let light = object.exactValue(forKey: "light")?.stringValue.flatMap(JsonUIColor.parse),
              let dark = object.exactValue(forKey: "dark")?.stringValue.flatMap(JsonUIColor.parse)
        else { return nil }
        return (light, dark)
    }

    /// 長さのまとまり（`spaces`・`radii`）。
    func lengths(_ name: String) -> [String: Double] {
        var lengths: [String: Double] = [:]
        for (key, value) in group(name) {
            if let n = PropReader.length(value) { lengths[key] = n } else { invalid("\(name).\(key)", PropReader.lengthExpected) }
        }
        return lengths
    }

    func typography() -> [String: JsonUITypography] {
        var typography: [String: JsonUITypography] = [:]
        for (name, value) in group("typography") {
            if let object = value.objectValue {
                typography[name] = JsonUITypography.read(object, location: "\(location).typography.\(name)", report: report)
            } else {
                invalid("typography.\(name)", "{fontSize, fontWeight}")
            }
        }
        return typography
    }

    /// `styles`。12 節のスタイルのキーだけを残し、ほかのキーは報告して捨てる（`null` の値は報告せずに捨てる）。
    func styles() -> [String: [String: JsonValue]] {
        var styles: [String: [String: JsonValue]] = [:]
        for (name, value) in group("styles") {
            guard let object = value.objectValue else {
                invalid("styles.\(name)", "an object of style props")
                continue
            }
            var props: [String: JsonValue] = [:]
            for key in object.keys.sorted(by: JsonValue.utf16Less) {
                guard let item = object.exactValue(forKey: key), !item.isNull else { continue }
                guard JsonUIStyle.styleKeys.contains(where: { $0.unicodeScalars.elementsEqual(key.unicodeScalars) }) else {
                    report?(JsonUIIssue(.invalidTheme, at: "\(location).styles.\(name).\(key)", "only style props (section 12) can be in a style"))
                    continue
                }
                props[key] = item
            }
            styles[name] = props
        }
        return styles
    }

    /// `defaults`。`styles` に定義された `@style/` のトークンだけを名前として残す。
    func defaults(styles: [String: [String: JsonValue]]) -> [String: [String]] {
        var defaults: [String: [String]] = [:]
        for (type, value) in group("defaults") {
            let at = "defaults.\(type)"
            let items: [(JsonValue, String)]
            switch value {
            case .string: items = [(value, at)]
            case let .array(list): items = list.enumerated().map { ($1, "\(at).\($0)") }
            default:
                invalid(at, "a @style/ token or an array of them")
                continue
            }
            var names: [String] = []
            for (item, itemAt) in items {
                if let token = JsonUIToken.parse(item), token.group == .style, styles.exactValue(forKey: token.name) != nil {
                    names.append(token.name)
                } else {
                    invalid(itemAt, "a @style/ token defined in styles")
                }
            }
            // 文字列・配列を書いたら、名前が 1 つも使えなくても組み込みの既定の代わりにする（報告は上で出している）。
            defaults[type] = names
        }
        return defaults
    }
}
