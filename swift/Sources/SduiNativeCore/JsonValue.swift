import Foundation

/// JSON の値。Store・式・データソースで共通に使う表現です。
///
/// 数値は常に `Double` で持ちます（整数と小数を区別しません）。
public enum JsonValue: Sendable, Hashable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JsonValue])
    case object([String: JsonValue])
}

// MARK: - アクセサ

extension JsonValue {
    public var isNull: Bool { self == .null }

    public var boolValue: Bool? {
        if case let .bool(v) = self { return v }
        return nil
    }

    public var numberValue: Double? {
        if case let .number(v) = self { return v }
        return nil
    }

    public var stringValue: String? {
        if case let .string(v) = self { return v }
        return nil
    }

    public var arrayValue: [JsonValue]? {
        if case let .array(v) = self { return v }
        return nil
    }

    public var objectValue: [String: JsonValue]? {
        if case let .object(v) = self { return v }
        return nil
    }

    /// オブジェクトのキーで引きます。オブジェクト以外やキーがない場合は `nil`。
    public subscript(key: String) -> JsonValue? {
        objectValue?.exactValue(forKey: key)
    }

    /// 配列の添字で引きます。範囲外や配列以外の場合は `nil`。
    public subscript(index: Int) -> JsonValue? {
        guard let items = arrayValue, items.indices.contains(index) else { return nil }
        return items[index]
    }

    /// 式言語での真偽値。`null` と `false` だけが偽です。
    public var isTruthy: Bool {
        switch self {
        case .null: false
        case let .bool(v): v
        default: true
        }
    }
}

// MARK: - パース・シリアライズ

public struct JsonValueParseError: Error, Sendable, CustomStringConvertible {
    public let description: String
}

extension JsonValue {
    /// JSON のバイト列からパースします。
    public static func parse(_ data: Data) throws -> JsonValue {
        try parse(bytes: Array(data))
    }

    /// JSON 文字列からパースします。
    public static func parse(_ string: String) throws -> JsonValue {
        try parse(bytes: Array(string.utf8))
    }

    /// 深い入れ子は大きいスタックのスレッドで読む（呼んだスレッドのスタックが小さくても落ちないように。#449）。
    static func parse(bytes: [UInt8]) throws -> JsonValue {
        let deep = SduiDeepStack.jsonDepth(bytes) > SduiDeepStack.shallowJSONDepth
        return try SduiDeepStack.runThrowing(deep: deep) { try JsonParser.parse(bytes) }
    }

    /// キーを辞書順に並べた、空白なしの JSON 文字列。両プラットフォームで同じ結果になります。
    public var canonicalJSON: String {
        // やり直しは投げないので、"null" になることはない。
        SduiDeepStack.walk(fallback: "null") { depth in
            var out = ""
            try writeCanonical(to: &out, depth: depth)
            return out
        }
    }

    /// 深い入れ子は大きいスタックのスレッドで書き出す（#469）。`depth` は `SduiDeepStack.descend` の段数。
    private func writeCanonical(to out: inout String, depth: Int?) throws {
        switch self {
        case .null: out += "null"
        case let .bool(v): out += v ? "true" : "false"
        case let .number(v): out += JsonNumberFormat.canonical(v)
        case let .string(s): JsonValue.writeQuoted(s, to: &out)
        case let .array(items):
            let next = try SduiDeepStack.descend(depth)
            out += "["
            for (i, item) in items.enumerated() {
                if i > 0 { out += "," }
                try item.writeCanonical(to: &out, depth: next)
            }
            out += "]"
        case let .object(fields):
            let next = try SduiDeepStack.descend(depth)
            out += "{"
            for (i, pair) in fields.sorted(by: { JsonValue.utf16Less($0.key, $1.key) }).enumerated() {
                if i > 0 { out += "," }
                JsonValue.writeQuoted(pair.key, to: &out)
                out += ":"
                try pair.value.writeCanonical(to: &out, depth: next)
            }
            out += "}"
        }
    }

    private static func writeQuoted(_ s: String, to out: inout String) {
        out += "\""
        for unit in s.unicodeScalars {
            switch unit {
            case "\"": out += "\\\""
            case "\\": out += "\\\\"
            case "\n": out += "\\n"
            case "\r": out += "\\r"
            case "\t": out += "\\t"
            default:
                if unit.value < 0x20 {
                    out += String(format: "\\u%04x", unit.value)
                } else {
                    out.unicodeScalars.append(unit)
                }
            }
        }
        out += "\""
    }

    /// UTF-16 のコード単位で比較します（Kotlin の `String.compareTo` と同じ順序）。
    static func utf16Less(_ a: String, _ b: String) -> Bool {
        a.utf16.lexicographicallyPrecedes(b.utf16)
    }
}

// MARK: - リテラル

extension JsonValue: ExpressibleByNilLiteral, ExpressibleByBooleanLiteral, ExpressibleByIntegerLiteral,
    ExpressibleByFloatLiteral, ExpressibleByStringLiteral, ExpressibleByArrayLiteral,
    ExpressibleByDictionaryLiteral
{
    public init(nilLiteral: ()) { self = .null }
    public init(booleanLiteral value: Bool) { self = .bool(value) }
    public init(integerLiteral value: Int) { self = .number(Double(value)) }
    public init(floatLiteral value: Double) { self = .number(value) }
    public init(stringLiteral value: String) { self = .string(value) }
    public init(arrayLiteral elements: JsonValue...) { self = .array(elements) }
    public init(dictionaryLiteral elements: (String, JsonValue)...) {
        self = .object(Dictionary(elements, uniquingKeysWith: { _, last in last }))
    }
}

extension JsonValue: CustomStringConvertible {
    public var description: String { canonicalJSON }
}

// MARK: - 数値の文字列表現

/// 数値を「ロケール非依存の最短表現」にします（`1.0` ではなく `1`）。
///
/// 指数表記は JavaScript の `Number#toString` と同じ規則（絶対値が 10^-6 未満か 10^21 以上のときだけ指数表記）に揃えます。
/// Kotlin 側の `JsonNumberFormat` と同じ結果になります。
public enum JsonNumberFormat {
    public static func canonical(_ value: Double) -> String {
        if value.isNaN || value.isInfinite { return "null" }
        if value == 0 { return "0" }
        if value == value.rounded(), abs(value) < 1e21 {
            // 2^53 を超える整数も Swift の description は最短表現を返すので、下の正規化に任せる。
            if abs(value) < 9_007_199_254_740_992 {
                return String(Int64(value))
            }
        }
        return normalize(String(describing: value))
    }

    /// `1.5e-07` / `1.0E-7` のような表現を共通の形にそろえる。
    static func normalize(_ raw: String) -> String {
        var s = raw
        var negative = false
        if s.hasPrefix("-") {
            negative = true
            s.removeFirst()
        }
        var exponent = 0
        if let e = s.firstIndex(where: { $0 == "e" || $0 == "E" }) {
            exponent = Int(s[s.index(after: e)...].replacingOccurrences(of: "+", with: "")) ?? 0
            s = String(s[..<e])
        }
        // s は "d.ddd" または "ddd"
        var intPart = s
        var fracPart = ""
        if let dot = s.firstIndex(of: ".") {
            intPart = String(s[..<dot])
            fracPart = String(s[s.index(after: dot)...])
        }
        var digits = intPart + fracPart
        var pointPos = intPart.count + exponent // 小数点の位置（digits の先頭から）
        // 先頭の 0 を落とす
        while digits.count > 1, digits.first == "0" {
            digits.removeFirst()
            pointPos -= 1
        }
        // 末尾の 0 を落とす
        while digits.count > 1, digits.last == "0" {
            digits.removeLast()
        }
        let n = digits.count
        let sci = pointPos - 1 // 科学表記での指数
        var result: String
        if sci >= 21 || sci < -6 {
            let mantissa = n == 1 ? digits : "\(digits.prefix(1)).\(digits.dropFirst())"
            result = "\(mantissa)e\(sci >= 0 ? "+" : "-")\(abs(sci))"
        } else if pointPos <= 0 {
            result = "0." + String(repeating: "0", count: -pointPos) + digits
        } else if pointPos >= n {
            result = digits + String(repeating: "0", count: pointPos - n)
        } else {
            let i = digits.index(digits.startIndex, offsetBy: pointPos)
            result = "\(digits[..<i]).\(digits[i...])"
        }
        return negative ? "-" + result : result
    }
}

extension Dictionary where Key == String {
    /// キーをコードポイントの並びが完全に同じものだけで引きます。
    ///
    /// Swift の `String` の比較は正規等価（NFC の「が」と NFD の「か + U+3099」を同じとみなす）ですが、
    /// sdui-json-native ではキーを正規化しません（Kotlin と同じ結果にするため）。
    func exactValue(forKey key: String) -> Value? {
        // 結合文字の長い並びの文字列は、ハッシュ（正規化する）に通すと並びの長さの 2 乗の時間かかるので、端から比べる。
        // パースしたキーはそういう並びを持たないので、ふつうは見つからない（#544）。
        if JsonKeyLimits.exceedsCombiningRun(key) {
            return first(where: { $0.key.unicodeScalars.elementsEqual(key.unicodeScalars) })?.value
        }
        guard let i = index(forKey: key), self[i].key.unicodeScalars.elementsEqual(key.unicodeScalars) else { return nil }
        return self[i].value
    }
}

/// オブジェクトのキーの結合文字の並びの上限（仕様 7 節）。
///
/// 結合文字（一般カテゴリ Mn・Mc・Me。U+034F COMBINING GRAPHEME JOINER は並びを区切る）が続く長さを数える。
/// 正規等価でキーをまとめるとき（Swift の `String` のハッシュ、Kotlin の `JsonKeys.canonical`）の正規化は、並べ替えの要る
/// 結合文字の並びに長さの 2 乗の時間がかかるので、パースで長い並びのキーを断る（UAX #15 の Stream-Safe Text Format の 30 と同じ）。
enum JsonKeyLimits {
    static let maxCombiningRun = 30

    /// [text] に結合文字が ``maxCombiningRun`` より多く続く所があるか。
    static func exceedsCombiningRun(_ text: String) -> Bool {
        var run = 0
        for scalar in text.unicodeScalars {
            // U+0300 より前に結合文字は無い。ふつうのキー（ASCII）は文字の性質を引かずに済ませる（描くたびに props を引くので）。
            if scalar.value >= 0x0300, scalar.value != 0x034F, isMark(scalar) {
                run += 1
                if run > maxCombiningRun { return true }
            } else {
                run = 0
            }
        }
        return false
    }

    private static func isMark(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.properties.generalCategory {
        case .nonspacingMark, .spacingMark, .enclosingMark: return true
        default: return false
        }
    }
}

// MARK: - Encodable

/// アプリの `Encodable` の値の中に、sdui-json-native の値をそのまま入れられるようにする（``SduiAppRequests`` の応答など）。
/// 数は `Double` として書きます。
extension JsonValue: Encodable {
    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null: try container.encodeNil()
        case let .bool(value): try container.encode(value)
        case let .number(value): try container.encode(value)
        case let .string(value): try container.encode(value)
        case let .array(items): try container.encode(items)
        case let .object(fields): try container.encode(fields)
        }
    }
}

extension JsonValue {
    /// `Encodable` の値を sdui-json-native の値にする（式の `env` に渡す値を型で書くときなど。Kotlin の `sduiValue` と同じ決まり）。
    ///
    /// ```swift
    /// struct AppEnv: Encodable { let locale: String; let loggedIn: Bool; let unread: Int32 }
    /// SduiView(document: document, env: try JsonValue(encoding: AppEnv(locale: "ja", loggedIn: true, unread: 3)))
    /// ```
    ///
    /// - 合成した `Encodable` の形のまま書く。`nil` のプロパティはキーを書かない。``JsonValue`` はそのまま。
    /// - 日時（`Date`）はミリ秒までの ISO 8601 の文字列（`"2026-11-23T10:00:00.250Z"`）。式では `timestamp()` で読む。
    /// - JSON にできない値（`Double.nan`・`Double.infinity`）は `EncodingError` を投げる。
    /// - 決まりは ``SduiAppRequests`` の応答と同じ（`schema/samples/app-types/requests.json` で両方そろえてある）。
    public init(encoding value: some Encodable) throws {
        try self.init(encodingResponse: value)
    }
}
