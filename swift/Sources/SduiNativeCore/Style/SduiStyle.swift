/// 色（sRGB、各 0〜255）。
///
/// JSON では `#RGB`・`#RGBA`・`#RRGGBB`・`#RRGGBBAA` で書く。テーマのトークンで書く形は #14 で決める
/// （そのときも、コアが解決してからこの型で渡す）。
public struct SduiColor: Sendable, Hashable, CustomStringConvertible {
    public var red: UInt8
    public var green: UInt8
    public var blue: UInt8
    /// 不透明度。255 で不透明。
    public var alpha: UInt8

    public init(red: UInt8, green: UInt8, blue: UInt8, alpha: UInt8 = 255) {
        self.red = red
        self.green = green
        self.blue = blue
        self.alpha = alpha
    }

    /// `#RGB`・`#RGBA`・`#RRGGBB`・`#RRGGBBAA`（大文字小文字は問わない）を読みます。読めなければ `nil`。
    public static func parse(_ text: String) -> SduiColor? {
        let units = Array(text.utf16)
        guard units.first == 0x23 else { return nil } // "#"
        var digits: [Int] = []
        for u in units.dropFirst() {
            guard let d = hexValue(u) else { return nil }
            digits.append(d)
        }
        switch digits.count {
        case 3, 4:
            let v = digits.map { UInt8($0 * 17) }
            return SduiColor(red: v[0], green: v[1], blue: v[2], alpha: digits.count == 4 ? v[3] : 255)
        case 6, 8:
            let v = stride(from: 0, to: digits.count, by: 2).map { UInt8(digits[$0] * 16 + digits[$0 + 1]) }
            return SduiColor(red: v[0], green: v[1], blue: v[2], alpha: digits.count == 8 ? v[3] : 255)
        default:
            return nil
        }
    }

    /// `#RRGGBBAA`（大文字）。共有のテスト表はこの形で比べる。
    public var description: String {
        let hex = Array("0123456789ABCDEF")
        return "#" + String([red, green, blue, alpha].flatMap { [hex[Int($0 >> 4)], hex[Int($0 & 0xF)]] })
    }

    private static func hexValue(_ u: UInt16) -> Int? {
        switch u {
        case 0x30...0x39: Int(u - 0x30)
        case 0x41...0x46: Int(u - 0x41 + 10)
        case 0x61...0x66: Int(u - 0x61 + 10)
        default: nil
        }
    }
}

/// 幅・高さ。ケースは今後増えうる（割合の指定など）ので、`switch` には `default` を書いてください。
public enum SduiSize: Sendable, Hashable {
    /// 固定の長さ（iOS は pt、Android は dp）。
    case fixed(Double)
    /// 親の幅（高さ）いっぱいに広げる。
    case fill
}

/// 上下左右の余白（iOS は pt、Android は dp）。左右は書字方向に従う（`start` は日本語・英語では左）。
public struct SduiEdgeInsets: Sendable, Hashable {
    /// 上の余白。
    public var top: Double
    /// 書き始め側（日本語・英語では左）の余白。
    public var start: Double
    /// 下の余白。
    public var bottom: Double
    /// 書き終わり側（日本語・英語では右）の余白。
    public var end: Double

    public init(top: Double = 0, start: Double = 0, bottom: Double = 0, end: Double = 0) {
        self.top = top
        self.start = start
        self.bottom = bottom
        self.end = end
    }
}

/// 角ごとの角丸の半径（pt / dp。`cornerRadius`）。左右は書字方向に従う（`topStart` は書き始め側の上の角）。Kotlin の
/// `SduiCornerRadii` と同じ。
public struct SduiCornerRadii: Sendable, Hashable {
    /// 書き始め側の上の角。
    public var topStart: Double
    /// 書き終わり側の上の角。
    public var topEnd: Double
    /// 書き始め側の下の角。
    public var bottomStart: Double
    /// 書き終わり側の下の角。
    public var bottomEnd: Double

    public init(topStart: Double = 0, topEnd: Double = 0, bottomStart: Double = 0, bottomEnd: Double = 0) {
        self.topStart = topStart
        self.topEnd = topEnd
        self.bottomStart = bottomStart
        self.bottomEnd = bottomEnd
    }

    /// 4 つの角が同じ半径。
    public init(all: Double) {
        self.init(topStart: all, topEnd: all, bottomStart: all, bottomEnd: all)
    }

    /// 4 つの角が同じ半径か。
    public var isUniform: Bool { topStart == topEnd && topStart == bottomStart && topStart == bottomEnd }

    /// 幅 `width`・高さ `height` の枠に収めた半径（仕様 12 節）。負・NaN・無限の角と、負・NaN の大きさは 0 とみなす。
    ///
    /// 書き始め側の上下の和が短い辺を超えたらその 2 つを同じ比で縮め、書き終わり側も同じに縮め（Compose の
    /// `RoundedCornerShape` と同じ）、まだ上・下の辺の長さを超える組が残れば 4 つを同じ比で縮める（Skia の角丸と同じ）。
    /// 4 つ同じ値なら短い辺の半分まで。Kotlin の `SduiCornerRadii.fitted` と同じ。
    public func fitted(width: Double, height: Double) -> SduiCornerRadii {
        func corner(_ value: Double) -> Double { value.isFinite && value >= 0 ? value : 0 }
        func length(_ value: Double) -> Double { value >= 0 ? value : 0 }
        let width = length(width), height = length(height)
        var ts = corner(topStart), te = corner(topEnd), bs = corner(bottomStart), be = corner(bottomEnd)
        let shorter = min(width, height)
        if ts + bs > shorter {
            let scale = shorter / (ts + bs)
            ts *= scale
            bs *= scale
        }
        if te + be > shorter {
            let scale = shorter / (te + be)
            te *= scale
            be *= scale
        }
        var scale = 1.0
        if ts + te > width { scale = min(scale, width / (ts + te)) }
        if bs + be > width { scale = min(scale, width / (bs + be)) }
        return SduiCornerRadii(topStart: ts * scale, topEnd: te * scale, bottomStart: bs * scale, bottomEnd: be * scale)
    }
}

/// 描く位置のずらし（`offset`。pt / dp）。並びの中の大きさ・位置は変えず、描く所・押せる所・読み上げの枠だけを動かす。
/// Kotlin の `SduiOffset` と同じ。
public struct SduiOffset: Sendable, Hashable {
    /// 横のずらし。正は書き終わり側（日本語・英語では右）。
    public var x: Double
    /// 縦のずらし。正は下。
    public var y: Double

    public init(x: Double = 0, y: Double = 0) {
        self.x = x
        self.y = y
    }

    /// `x`・`y` の絶対値の上限（`shadow` の `x`・`y` と同じ）。
    public static let maxValue = 1_000.0
}

/// 枠線。
public struct SduiBorder: Sendable, Hashable {
    /// 線の太さ（pt / dp）。JSON で省略すると 1。
    public var width: Double
    /// 線の色。
    public var color: SduiColor

    public init(width: Double, color: SduiColor) {
        self.width = width
        self.color = color
    }
}

/// 枠の外側に落とす影（仕様 12 節の `shadow`）。数の意味は Figma のドロップシャドウ（CSS の `box-shadow`）と同じ。
public struct SduiShadow: Sendable, Hashable {
    /// 影の色。JSON で省略すると `#00000040`（25% の黒）。
    public var color: SduiColor
    /// ぼかし（pt / dp。0〜100）。ガウスぼかしの標準偏差はこの半分。JSON で省略すると 4。
    public var blur: Double
    /// 横のずらし（pt / dp。-1000〜1000）。正で書き終わり側（日本語・英語では右）。JSON で省略すると 0。
    public var x: Double
    /// 縦のずらし（pt / dp。-1000〜1000）。正で下。JSON で省略すると 4。
    public var y: Double

    public init(color: SduiColor = SduiShadow.defaultColor, blur: Double = 4, x: Double = 0, y: Double = 4) {
        self.color = color
        self.blur = blur
        self.x = x
        self.y = y
    }

    /// JSON で `color` を省略したときの色（Figma のドロップシャドウの既定と同じ）。
    public static let defaultColor = SduiColor(red: 0, green: 0, blue: 0, alpha: 0x40)
    /// `blur` の上限。
    static let maxBlur = 100.0
    /// `x`・`y` の絶対値の上限。
    static let maxOffset = 1_000.0
}

/// どのコンポーネントにも書ける見た目の指定（`props` の `padding`・`width` など）。
///
/// 決まりは `docs/spec/schema-v1.md` の 12 節。どのプロパティも `nil` は「指定なし」。
/// 読めない値は `invalidProp` を報告して、指定が無いものとして扱う。`null` は「指定なし」で、報告しない
/// （`${state.x}` が未設定のとき）。`resolve` は報告を出すので、レンダラは `props` の評価結果が変わったときだけ呼んでください。
public struct SduiStyle: Sendable, Hashable {
    /// 内側の余白。`width` / `height` はこの余白を含む大きさ。
    public var padding: SduiEdgeInsets?
    /// 幅。`nil` なら中身の大きさ。
    public var width: SduiSize?
    /// 高さ。`nil` なら中身の大きさ。
    public var height: SduiSize?
    /// 幅の下限（余白を含む）。`width` が数のときは、読むときに幅へ当て終わっているので `nil`（上限・高さも同じ）。
    public var minWidth: Double?
    /// 幅の上限（余白を含む）。`minWidth` より小さくはならない（下限が勝つ）。
    public var maxWidth: Double?
    /// 高さの下限（余白を含む）。
    public var minHeight: Double?
    /// 高さの上限（余白を含む）。`minHeight` より小さくはならない（下限が勝つ）。
    public var maxHeight: Double?
    /// 幅 ÷ 高さ。
    public var aspectRatio: Double?
    /// 背景の色。`backgroundGradient` と同時には値を持たない。
    public var background: SduiColor?
    /// 背景のグラデーション（`background` にオブジェクトを書いたとき）。
    public var backgroundGradient: SduiGradient?
    /// 角丸の半径（pt / dp）。背景と中身をこの角丸で切り抜く。JSON の `cornerRadius` に数を書いたときの値（角ごとの
    /// オブジェクトを書いたときは `nil` で、半径は `corners` にある）。
    public var cornerRadius: Double?
    /// 角ごとの角丸の半径。JSON の `cornerRadius` にオブジェクトを書いたときの値（書かない角は 0）。数を書いたときは `nil`。
    /// 両方に値があれば `corners` を使う。
    public var corners: SduiCornerRadii?

    /// 描く位置のずらし（`offset`）。
    public var offset: SduiOffset?

    /// 描く角丸（`corners`、無ければ `cornerRadius` を 4 つの角に）。`nil` なら角丸なし（切り抜かない）。
    public var cornerRadii: SduiCornerRadii? {
        corners ?? cornerRadius.map { SduiCornerRadii(all: $0) }
    }
    /// 枠線。
    public var border: SduiBorder?
    /// 不透明度（0〜1）。
    public var opacity: Double?
    /// 枠の外側に落とす影。
    public var shadow: SduiShadow?
    /// スタイルの値が変わったときの動き（無ければすぐ切り替える）。
    public var animation: SduiAnimation?
    /// 背景と中身を枠の中でぼかす量（0〜100。ぼかしの標準偏差はこの半分）。
    public var blur: Double?
    /// 背景の下に敷くすりガラス（後ろを透かしてぼかす）。
    public var material: SduiMaterial?
    /// 安全領域を無視して、状態バー・バーの下まで広げる辺。
    public var ignoresSafeArea: SduiSafeAreaEdges?
    /// 塗り（`background`・`material`）だけを、安全領域を無視して状態バー・バーの下まで広げる辺。中身と枠は動かさない。
    public var backgroundIgnoresSafeArea: SduiSafeAreaEdges?
    /// 利用者の文字の大きさの設定に、どこまで従うか。このノードと子孫の文字に効く。`nil` なら外側のノードの指定のまま。
    public var textScaling: SduiTextScaling?

    public init() {}

    /// 長さ（`padding`・`width`・`cornerRadius` など）の上限。
    static let maxLength = 10_000.0
    /// `aspectRatio` の上限。
    static let maxAspectRatio = 1_000.0

    /// 評価済みの `props` から読みます。`location` は `props` の場所（`body.children.0.props`）。
    /// `@color/…`・`@space/…`・`@radius/…` のトークンは `theme` で値に置き換える（無ければ `invalidProp`）。
    public static func resolve(
        _ props: [String: JsonValue], location: String, theme: SduiTheme? = nil, report: SduiIssueReporter?
    ) -> SduiStyle {
        let reader = PropReader(props: props, location: location, theme: theme, report: report)
        var style = SduiStyle()
        style.padding = reader.padding("padding")
        (style.width, style.minWidth, style.maxWidth) = limited(
            reader.size("width"), min: reader.length("minWidth"), max: reader.length("maxWidth")
        )
        (style.height, style.minHeight, style.maxHeight) = limited(
            reader.size("height"), min: reader.length("minHeight"), max: reader.length("maxHeight")
        )
        style.aspectRatio = reader.number("aspectRatio", "a number greater than 0 and up to 1000") { $0 > 0 && $0 <= maxAspectRatio }
        (style.background, style.backgroundGradient) = reader.background("background")
        // 数（トークン）は cornerRadius に、角ごとのオブジェクトは corners に入れる（どちらか一方だけ）。
        let corners = reader.corners("cornerRadius")
        if reader.isUniformLength("cornerRadius") {
            style.cornerRadius = corners?.topStart
        } else {
            style.corners = corners
        }
        style.border = reader.border("border")
        style.opacity = reader.number("opacity", "a number from 0 to 1") { $0 >= 0 && $0 <= 1 }
        style.shadow = reader.shadow("shadow")
        style.offset = reader.offset("offset")
        style.animation = reader.animation("animation")
        style.blur = reader.blur("blur")
        style.material = reader.material("material")
        style.ignoresSafeArea = reader.safeAreaEdges("ignoresSafeArea")
        style.backgroundIgnoresSafeArea = reader.safeAreaEdges("backgroundIgnoresSafeArea")
        style.textScaling = reader.read(SduiTextScaling.key, "system, fixed or a number from 1 to 10") { SduiTextScaling.parse($0) }
        return style
    }

    /// 1 つの向きの大きさと、その下限・上限。下限が上限より大きければ下限が勝つ。数の大きさには当て終えて、下限・上限を外す（仕様 12 節）。
    private static func limited(_ size: SduiSize?, min lower: Double?, max upper: Double?) -> (SduiSize?, Double?, Double?) {
        let upper = upper.map { Swift.max($0, lower ?? 0) }
        guard case let .fixed(value) = size else { return (size, lower, upper) }
        return (.fixed(Swift.max(Swift.min(value, upper ?? value), lower ?? 0)), nil, nil)
    }
}

/// 文字の揃え。左右は書字方向に従う。
public enum SduiTextAlign: String, Sendable, Hashable {
    /// 書き始め側（日本語・英語では左）。
    case start
    /// 中央。
    case center
    /// 書き終わり側（日本語・英語では右）。
    case end
}

/// 文字の見た目の指定（`props` の `fontSize`・`color` など）。`text` など文字を出すコンポーネントが読む。
///
/// どのプロパティも `nil` は「指定なし」（プラットフォームの既定）。読み方は `SduiStyle` と同じ。
public struct SduiTextStyle: Sendable, Hashable {
    /// 文字の大きさ（pt / sp）。
    public var fontSize: Double?
    /// 文字の太さ。100〜900（100 刻み）。400 が標準、700 が太字。
    public var fontWeight: Int?
    /// 文字の色。`colorGradient` があればその最初の色（グラデーションで塗れない部品が使う）。
    public var color: SduiColor?
    /// 文字を塗るグラデーション（`color` にオブジェクトを書いたとき）。`text`（`spans` を含む）・`button`・`markdown` が、描いた文字の範囲全体に掛ける。
    public var colorGradient: SduiGradient?
    /// 揃え。
    public var textAlign: SduiTextAlign?
    /// 1 以上。指定が無ければ行数を制限しない。
    public var maxLines: Int?
    /// `maxLines` の行に入りきらないとき、字の大きさをこの割合まで縮める（0 より大きく 1 以下）。`maxLines` が無ければ使わない。
    public var minimumScaleFactor: Double?
    /// 入りきらない文字の切り方。指定が無ければ `ellipsis`。描くときは `clipsOverflow` を見る。
    public var textOverflow: SduiTextOverflow?
    /// 書体。指定が無ければプラットフォームの標準。
    public var fontFamily: SduiFontFamily?
    /// 斜体にするか。
    public var italic: Bool?
    /// 行の高さ（pt / sp。行の上端から次の行の上端まで）。文字の大きさと同じく、利用者の設定に従って拡大する。
    public var lineHeight: Double?
    /// 文字の間隔（pt / sp）。負で詰める。
    public var letterSpacing: Double?
    /// 文字の線。
    public var textDecoration: SduiTextDecoration?

    /// 入りきらない文字を `…` なしで切るか。縮める指定（`minimumScaleFactor`）が効いているときは、縮めた後の末尾を `…` にする（仕様 12 節）。
    public var clipsOverflow: Bool {
        textOverflow == .clip && (maxLines == nil || (minimumScaleFactor ?? 1) >= 1)
    }

    public init() {}

    static let maxFontSize = 1_000.0
    static let maxLinesLimit = 1_000
    static let weightNames: [String: Int] = [
        "ultraLight": 100, "thin": 200, "light": 300, "regular": 400, "medium": 500,
        "semibold": 600, "bold": 700, "heavy": 800, "black": 900,
    ]

    /// 評価済みの `props` から読みます。`location` は `props` の場所。
    /// `typography`（`@typography/…`）は `theme` から `fontSize`・`fontWeight` を決め、`props` に書いたものがそれに勝つ。
    public static func resolve(
        _ props: [String: JsonValue], location: String, theme: SduiTheme? = nil, report: SduiIssueReporter?
    ) -> SduiTextStyle {
        let reader = PropReader(props: props, location: location, theme: theme, report: report)
        var style = SduiTextStyle()
        let typography = reader.read("typography", "a @typography/ token defined in the theme") { value in
            SduiToken.parse(value).flatMap { theme?.typographyToken($0) }
        }
        style.fontSize = fontSize(reader) ?? typography?.fontSize
        style.fontWeight = fontWeight(reader) ?? typography?.fontWeight
        let (color, gradient) = reader.colorOrGradient("color", kind: "color")
        style.color = color ?? gradient?.stops.first?.color
        style.colorGradient = gradient
        style.textAlign = reader.read("textAlign", "start, center or end") { value in
            value.stringValue.flatMap { name in
                [SduiTextAlign.start, .center, .end].first { $0.rawValue.unicodeScalars.elementsEqual(name.unicodeScalars) }
            }
        }
        style.maxLines = reader.read("maxLines", "an integer from 1 to 1000") { value in
            guard case let .number(n) = value, n >= 1, n <= Double(maxLinesLimit), n.rounded(.towardZero) == n else { return nil }
            return Int(n)
        }
        style.minimumScaleFactor = reader.number("minimumScaleFactor", "a number greater than 0 and up to 1") { $0 > 0 && $0 <= 1 }
        style.textOverflow = reader.read("textOverflow", "ellipsis or clip") { value in
            value.stringValue.flatMap { name in
                SduiTextOverflow.allCases.first { $0.rawValue.unicodeScalars.elementsEqual(name.unicodeScalars) }
            }
        }
        style.readFontDetails(reader)
        return style
    }

    static func fontSize(_ reader: PropReader) -> Double? {
        reader.number("fontSize", "a number greater than 0 and up to 1000") { $0 > 0 && $0 <= maxFontSize }
    }

    static func fontWeight(_ reader: PropReader) -> Int? {
        reader.read("fontWeight", "a weight name or 100 to 900 by 100") { value in
            switch value {
            case let .string(name): return weightNames.exactValue(forKey: name)
            case let .number(n):
                guard n >= 100, n <= 900, n.truncatingRemainder(dividingBy: 100) == 0 else { return nil }
                return Int(n)
            default: return nil
            }
        }
    }
}

/// `props` の値を読み、読めなければ `invalidProp` を報告する。キーは正規化せず、コードポイントの並びで比べる。
struct PropReader {
    let props: [String: JsonValue]
    let location: String
    /// トークン（`@color/…` など）を値に置き換えるテーマ。無ければトークンはすべて読めない。
    var theme: SduiTheme? = nil
    /// 読めないときに報告する種類（テーマそのものを読むときは `invalidTheme`）。
    var code: SduiIssue.Code = .invalidProp
    var report: SduiIssueReporter?
    /// `items`・`key` から作った項目を使い回す場所（`list`・`grid`・`pager`）。無ければ毎回作る。
    var entrySlot: SduiListEntryCache.Slot? = nil

    static let lengthExpected = "a length from 0 to 10000"
    static let colorExpected = "#RGB, #RGBA, #RRGGBB or #RRGGBBAA"
    static let lengthOrTokenExpected = "a length from 0 to 10000 or a @space/ or @radius/ token defined in the theme"
    static let colorOrTokenExpected = "#RGB, #RGBA, #RRGGBB, #RRGGBBAA or a @color/ token defined in the theme"
    static let paddingKeys = ["top", "bottom", "start", "end", "horizontal", "vertical"]
    static let cornerKeys = ["topStart", "topEnd", "bottomStart", "bottomEnd"]

    /// `null` と、キーが無いものは `nil`（報告しない）。読めなければ報告して `nil`。
    func read<T>(_ key: String, _ expected: String, _ parse: (JsonValue) -> T?) -> T? {
        read(props.exactValue(forKey: key), at: "\(location).\(key)", expected, parse)
    }

    func read<T>(_ value: JsonValue?, at location: String, _ expected: String, _ parse: (JsonValue) -> T?) -> T? {
        guard let value, !value.isNull else { return nil }
        if let result = parse(value) { return result }
        // 値そのものは載せない（長さの数え方が両実装で違い、文面が揃わないため）。
        report?(SduiIssue(code, at: location, "expected \(expected)"))
        return nil
    }

    func number(_ key: String, _ expected: String, _ valid: (Double) -> Bool) -> Double? {
        read(key, expected) { value in value.numberValue.flatMap { valid($0) ? Self.unsigned($0) : nil } }
    }

    func length(_ key: String) -> Double? {
        read(key, Self.lengthOrTokenExpected, lengthOrToken)
    }

    /// 長さの数値か、テーマにある `@space/…`・`@radius/…`。
    func lengthOrToken(_ value: JsonValue) -> Double? {
        if let n = Self.length(value) { return n }
        return SduiToken.parse(value).flatMap { theme?.lengthToken($0) }
    }

    /// 色の文字列か、テーマにある `@color/…`。
    func colorOrToken(_ value: JsonValue) -> SduiColor? {
        if let token = SduiToken.parse(value) { return theme?.colorToken(token) }
        return value.stringValue.flatMap(SduiColor.parse)
    }

    /// -0 を 0 にそろえる（両実装の等価判定を揃えるため）。
    static func unsigned(_ n: Double) -> Double { n == 0 ? 0 : n }

    static func length(_ value: JsonValue) -> Double? {
        guard case let .number(n) = value, n >= 0, n <= SduiStyle.maxLength else { return nil }
        return unsigned(n)
    }

    static func isExactly(_ value: JsonValue, _ text: String) -> Bool {
        value.stringValue.map { $0.unicodeScalars.elementsEqual(text.unicodeScalars) } ?? false
    }

    func size(_ key: String) -> SduiSize? {
        read(key, "\(Self.lengthOrTokenExpected) or \"fill\"") { value in
            if Self.isExactly(value, "fill") { return .fill }
            return lengthOrToken(value).map(SduiSize.fixed)
        }
    }

    func color(_ key: String) -> SduiColor? {
        read(key, Self.colorOrTokenExpected, colorOrToken)
    }

    func padding(_ key: String) -> SduiEdgeInsets? {
        read(key, "a length or {top, bottom, start, end, horizontal, vertical}") { value -> SduiEdgeInsets? in
            if let all = lengthOrToken(value) { return SduiEdgeInsets(top: all, start: all, bottom: all, end: all) }
            guard let object = value.objectValue else { return nil }
            reportUnknownKeys(object, at: "\(location).\(key)", known: Self.paddingKeys, "unknown padding key")
            func side(_ name: String) -> Double? {
                read(object.exactValue(forKey: name), at: "\(location).\(key).\(name)", Self.lengthOrTokenExpected, lengthOrToken)
            }
            let top = side("top"), bottom = side("bottom"), start = side("start"), end = side("end")
            let horizontal = side("horizontal"), vertical = side("vertical")
            return SduiEdgeInsets(
                top: top ?? vertical ?? 0,
                start: start ?? horizontal ?? 0,
                bottom: bottom ?? vertical ?? 0,
                end: end ?? horizontal ?? 0
            )
        }
    }

    /// 角丸（`cornerRadius`）。長さ（トークンも）なら 4 つの角に同じ値、オブジェクトなら角ごと（書かない角は 0。読めない角は
    /// その角に報告して 0）。
    func corners(_ key: String) -> SduiCornerRadii? {
        read(key, "a length or {topStart, topEnd, bottomStart, bottomEnd}") { value -> SduiCornerRadii? in
            if let all = lengthOrToken(value) { return SduiCornerRadii(all: all) }
            guard let object = value.objectValue else { return nil }
            reportUnknownKeys(object, at: "\(location).\(key)", known: Self.cornerKeys, "unknown cornerRadius key")
            func corner(_ name: String) -> Double {
                read(object.exactValue(forKey: name), at: "\(location).\(key).\(name)", Self.lengthOrTokenExpected, lengthOrToken) ?? 0
            }
            return SduiCornerRadii(
                topStart: corner("topStart"), topEnd: corner("topEnd"), bottomStart: corner("bottomStart"), bottomEnd: corner("bottomEnd")
            )
        }
    }

    /// `key` の値が、長さ（トークンも）として読めるか（報告はしない）。
    func isUniformLength(_ key: String) -> Bool {
        props.exactValue(forKey: key).flatMap(lengthOrToken) != nil
    }

    func border(_ key: String) -> SduiBorder? {
        let at = "\(location).\(key)"
        guard let value = props.exactValue(forKey: key), !value.isNull else { return nil }
        guard let object = value.objectValue else {
            report?(SduiIssue(code, at: at, "expected {width, color}"))
            return nil
        }
        reportUnknownKeys(object, at: at, known: ["width", "color"], "unknown border key")
        let width = read(object.exactValue(forKey: "width"), at: "\(at).width", Self.lengthOrTokenExpected, lengthOrToken) ?? 1
        let rawColor = object.exactValue(forKey: "color")
        guard let color = read(rawColor, at: "\(at).color", Self.colorOrTokenExpected, colorOrToken) else {
            // 色の書き誤りは .color で報告済み。色が無い（null も含む）ときだけ border に報告する。
            if rawColor?.isNull ?? true {
                report?(SduiIssue(code, at: at, "border needs a color"))
            }
            return nil
        }
        return SduiBorder(width: width, color: color)
    }

    /// `{color, blur, x, y}`。どのキーも省略でき、省略・`null`・読めない値（報告する）は既定値（``SduiShadow``）。
    func shadow(_ key: String) -> SduiShadow? {
        let at = "\(location).\(key)"
        guard let value = props.exactValue(forKey: key), !value.isNull else { return nil }
        guard let object = value.objectValue else {
            report?(SduiIssue(code, at: at, "expected {color, blur, x, y}"))
            return nil
        }
        reportUnknownKeys(object, at: at, known: ["color", "blur", "x", "y"], "unknown shadow key")
        func number(_ name: String, _ expected: String, _ valid: (Double) -> Bool) -> Double? {
            read(object.exactValue(forKey: name), at: "\(at).\(name)", expected) { v in
                v.numberValue.flatMap { valid($0) ? Self.unsigned($0) : nil }
            }
        }
        var shadow = SduiShadow()
        if let color = read(object.exactValue(forKey: "color"), at: "\(at).color", Self.colorOrTokenExpected, colorOrToken) {
            shadow.color = color
        }
        if let blur = number("blur", "a number from 0 to 100", { $0 >= 0 && $0 <= SduiShadow.maxBlur }) { shadow.blur = blur }
        let offset = "a number from -1000 to 1000"
        if let x = number("x", offset, { abs($0) <= SduiShadow.maxOffset }) { shadow.x = x }
        if let y = number("y", offset, { abs($0) <= SduiShadow.maxOffset }) { shadow.y = y }
        return shadow
    }

    /// 描く位置のずらし（`offset`）。オブジェクトでなければ報告して `nil`。書かない・`null` の軸は 0、読めない軸は報告して 0。
    func offset(_ key: String) -> SduiOffset? {
        let at = "\(location).\(key)"
        guard let value = props.exactValue(forKey: key), !value.isNull else { return nil }
        guard let object = value.objectValue else {
            report?(SduiIssue(code, at: at, "expected {x, y}"))
            return nil
        }
        reportUnknownKeys(object, at: at, known: ["x", "y"], "unknown offset key")
        func axis(_ name: String) -> Double {
            read(object.exactValue(forKey: name), at: "\(at).\(name)", "a number from -1000 to 1000") { v in
                v.numberValue.flatMap { abs($0) <= SduiOffset.maxValue ? Self.unsigned($0) : nil }
            } ?? 0
        }
        return SduiOffset(x: axis("x"), y: axis("y"))
    }

    /// 知らないキーを報告する。キーはコードポイントの並びで比べ、UTF-16 の順に報告する。
    func reportUnknownKeys(_ object: [String: JsonValue], at: String, known: [String], _ message: String) {
        for name in object.keys.sorted(by: JsonValue.utf16Less)
        where !known.contains(where: { $0.unicodeScalars.elementsEqual(name.unicodeScalars) }) {
            report?(SduiIssue(code, at: "\(at).\(name)", message))
        }
    }
}
