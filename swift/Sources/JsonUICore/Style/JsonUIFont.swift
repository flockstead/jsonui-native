/// 文字の書体（仕様 12 節の `fontFamily`）。
public enum JsonUIFontFamily: Sendable, Hashable {
    /// プラットフォームの標準の書体（iOS は San Francisco、Android は Roboto など）。
    case system
    /// 明朝・セリフ体（iOS は New York、Android は Noto Serif など）。
    case serif
    /// 等幅（iOS は SF Mono、Android は Droid Sans Mono など）。
    case monospace
    /// 丸ゴシック（iOS は SF Pro Rounded。Android には標準が無く `system` で描く）。
    case rounded
    /// アプリが登録した書体（`@font/<名前>`）。登録が無ければ `system` で描き、報告しない（アプリの登録の誤りのため）。名前は正規化せず、コードポイントの並びで引く。
    case custom(String)

    /// JSON での書き方（`serif`、`@font/brand`）。
    public var rawValue: String {
        switch self {
        case .system: "system"
        case .serif: "serif"
        case .monospace: "monospace"
        case .rounded: "rounded"
        case let .custom(name): "@font/\(name)"
        }
    }

    /// `system`・`serif`・`monospace`・`rounded`・`@font/<空でない名前>` を読みます（大文字小文字を区別する）。
    public static func parse(_ text: String) -> JsonUIFontFamily? {
        let scalars = text.unicodeScalars
        for generic in [JsonUIFontFamily.system, .serif, .monospace, .rounded] where generic.rawValue.unicodeScalars.elementsEqual(scalars) {
            return generic
        }
        let prefix = "@font/".unicodeScalars
        guard scalars.starts(with: prefix), scalars.count > prefix.count else { return nil }
        return .custom(String(String.UnicodeScalarView(scalars.dropFirst(prefix.count))))
    }
}

/// 文字の線（仕様 12 節の `textDecoration`）。
public enum JsonUITextDecoration: String, Sendable, Hashable, CaseIterable {
    /// 線なし（名前付きのスタイルの線を消すとき）。
    case none
    /// 下線。
    case underline
    /// 取り消し線。
    case strikethrough
}

extension JsonUITextStyle {
    /// 行の高さの上限（pt / sp）。
    static let maxLineHeight = 1_000.0
    /// 文字の間隔の絶対値の上限（pt / sp）。
    static let maxLetterSpacing = 100.0

    /// 書体・斜体・行の高さ・文字の間隔・線を読む。
    mutating func readFontDetails(_ reader: PropReader) {
        fontFamily = reader.fontFamily()
        italic = reader.italic()
        lineHeight = reader.number("lineHeight", "a number greater than 0 and up to 1000") { $0 > 0 && $0 <= Self.maxLineHeight }
        letterSpacing = reader.number("letterSpacing", "a number from -100 to 100") { abs($0) <= Self.maxLetterSpacing }
        textDecoration = reader.textDecoration()
    }
}

extension PropReader {
    /// `fontFamily` を読む（`text` の `spans` の要素も同じ読み方）。
    func fontFamily() -> JsonUIFontFamily? {
        read("fontFamily", "system, serif, monospace, rounded or @font/<name>") { v in v.stringValue.flatMap(JsonUIFontFamily.parse) }
    }

    /// `italic` を読む。
    func italic() -> Bool? {
        read("italic", "a boolean") { v in
            if case let .bool(b) = v { return b }
            return nil
        }
    }

    /// `textDecoration` を読む。
    func textDecoration() -> JsonUITextDecoration? {
        read("textDecoration", "none, underline or strikethrough") { v in
            v.stringValue.flatMap { s in JsonUITextDecoration.allCases.first { $0.rawValue.unicodeScalars.elementsEqual(s.unicodeScalars) } }
        }
    }
}
