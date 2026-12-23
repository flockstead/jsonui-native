/// RFC 8259 の JSON パーサ。
///
/// Foundation の `JSONSerialization` は `true` と `1` を同じ `NSNumber` で返し、見分け方がプラットフォームで違うため、
/// 自前で読みます。重複したキーは後の値が勝ちます（Kotlin の kotlinx.serialization と同じ）。
struct JsonParser {
    /// 入れ子の深さの上限。これを超える JSON はエラー（スタックの溢れを防ぐ）。
    static let maxDepth = 512

    private let bytes: [UInt8]
    private var i = 0
    private var depth = 0

    init(_ bytes: [UInt8]) {
        self.bytes = bytes
    }

    static func parse(_ bytes: [UInt8]) throws -> JsonValue {
        var parser = JsonParser(bytes)
        // UTF-8 の BOM は読み飛ばす。
        if bytes.starts(with: [0xEF, 0xBB, 0xBF]) { parser.i = 3 }
        parser.skipWhitespace()
        let value = try parser.parseValue()
        parser.skipWhitespace()
        guard parser.i == bytes.count else { throw parser.error("unexpected trailing characters") }
        return value
    }

    private func error(_ message: String) -> JsonValueParseError {
        JsonValueParseError(description: "invalid JSON at byte \(i): \(message)")
    }

    private mutating func skipWhitespace() {
        while i < bytes.count, [0x20, 0x09, 0x0A, 0x0D].contains(bytes[i]) { i += 1 }
    }

    private mutating func parseValue() throws -> JsonValue {
        guard i < bytes.count else { throw error("unexpected end") }
        switch bytes[i] {
        case UInt8(ascii: "{"): return try parseObject()
        case UInt8(ascii: "["): return try parseArray()
        case UInt8(ascii: "\""): return .string(try parseString())
        case UInt8(ascii: "t"): try expectWord("true"); return .bool(true)
        case UInt8(ascii: "f"): try expectWord("false"); return .bool(false)
        case UInt8(ascii: "n"): try expectWord("null"); return .null
        default: return .number(try parseNumber())
        }
    }

    private mutating func expectWord(_ word: String) throws {
        let w = Array(word.utf8)
        guard i + w.count <= bytes.count, Array(bytes[i ..< i + w.count]) == w else {
            throw error("invalid literal")
        }
        i += w.count
    }

    private mutating func enter() throws {
        depth += 1
        if depth > JsonParser.maxDepth { throw error("nesting is too deep") }
    }

    private mutating func parseObject() throws -> JsonValue {
        try enter()
        defer { depth -= 1 }
        i += 1
        var fields: [String: JsonValue] = [:]
        skipWhitespace()
        if i < bytes.count, bytes[i] == UInt8(ascii: "}") {
            i += 1
            return .object(fields)
        }
        while true {
            skipWhitespace()
            guard i < bytes.count, bytes[i] == UInt8(ascii: "\"") else { throw error("expected key") }
            let key = try parseString()
            // 結合文字の長い並びのキーは断る（正規等価でキーをまとめる正規化が並びの長さの 2 乗の時間かかる。仕様 7 節、#544）。
            if JsonKeyLimits.exceedsCombiningRun(key) {
                throw error("an object key has more than \(JsonKeyLimits.maxCombiningRun) combining marks in a row")
            }
            skipWhitespace()
            guard i < bytes.count, bytes[i] == UInt8(ascii: ":") else { throw error("expected ':'") }
            i += 1
            skipWhitespace()
            fields[key] = try parseValue()
            skipWhitespace()
            guard i < bytes.count else { throw error("unexpected end") }
            if bytes[i] == UInt8(ascii: ",") { i += 1; continue }
            if bytes[i] == UInt8(ascii: "}") { i += 1; return .object(fields) }
            throw error("expected ',' or '}'")
        }
    }

    private mutating func parseArray() throws -> JsonValue {
        try enter()
        defer { depth -= 1 }
        i += 1
        var items: [JsonValue] = []
        skipWhitespace()
        if i < bytes.count, bytes[i] == UInt8(ascii: "]") {
            i += 1
            return .array(items)
        }
        while true {
            skipWhitespace()
            items.append(try parseValue())
            skipWhitespace()
            guard i < bytes.count else { throw error("unexpected end") }
            if bytes[i] == UInt8(ascii: ",") { i += 1; continue }
            if bytes[i] == UInt8(ascii: "]") { i += 1; return .array(items) }
            throw error("expected ',' or ']'")
        }
    }

    private mutating func parseString() throws -> String {
        i += 1 // "
        var units: [UInt16] = []
        var run = i // エスケープの無い区間の始まり
        // 不正な UTF-8 は U+FFFD に置き換える（Kotlin でバイト列を文字列にするときと同じ）。
        func flush(_ end: Int) {
            guard run < end else { return }
            units.append(contentsOf: String(decoding: bytes[run ..< end], as: UTF8.self).utf16)
        }
        while i < bytes.count {
            let c = bytes[i]
            if c == UInt8(ascii: "\"") {
                flush(i)
                i += 1
                return String(decoding: units, as: UTF16.self)
            }
            if c < 0x20 { throw error("control character in string") }
            if c == UInt8(ascii: "\\") {
                flush(i)
                guard i + 1 < bytes.count else { throw error("unexpected end") }
                let e = bytes[i + 1]
                i += 2
                switch e {
                case UInt8(ascii: "\""): units.append(0x22)
                case UInt8(ascii: "\\"): units.append(0x5C)
                case UInt8(ascii: "/"): units.append(0x2F)
                case UInt8(ascii: "b"): units.append(0x08)
                case UInt8(ascii: "f"): units.append(0x0C)
                case UInt8(ascii: "n"): units.append(0x0A)
                case UInt8(ascii: "r"): units.append(0x0D)
                case UInt8(ascii: "t"): units.append(0x09)
                case UInt8(ascii: "u"):
                    guard i + 4 <= bytes.count else { throw error("invalid \\u escape") }
                    // UInt16(_:radix:) は "+041" のような符号付きも受け付けるので、16 進の 4 桁を自前で読む。
                    var v: UInt16 = 0
                    for b in bytes[i ..< i + 4] {
                        let d: UInt8
                        switch b {
                        case UInt8(ascii: "0") ... UInt8(ascii: "9"): d = b - UInt8(ascii: "0")
                        case UInt8(ascii: "a") ... UInt8(ascii: "f"): d = b - UInt8(ascii: "a") + 10
                        case UInt8(ascii: "A") ... UInt8(ascii: "F"): d = b - UInt8(ascii: "A") + 10
                        default: throw error("invalid \\u escape")
                        }
                        v = v << 4 | UInt16(d)
                    }
                    units.append(v)
                    i += 4
                default:
                    throw error("invalid escape")
                }
                run = i
                continue
            }
            i += 1
        }
        throw error("unterminated string")
    }

    private mutating func parseNumber() throws -> Double {
        let start = i
        func digits() -> Int {
            let s = i
            while i < bytes.count, bytes[i] >= 0x30, bytes[i] <= 0x39 { i += 1 }
            return i - s
        }
        if i < bytes.count, bytes[i] == UInt8(ascii: "-") { i += 1 }
        guard i < bytes.count else { throw error("invalid number") }
        if bytes[i] == UInt8(ascii: "0") {
            i += 1
        } else if digits() == 0 {
            throw error("invalid number")
        }
        if i < bytes.count, bytes[i] == UInt8(ascii: ".") {
            i += 1
            guard digits() > 0 else { throw error("invalid number") }
        }
        if i < bytes.count, bytes[i] == UInt8(ascii: "e") || bytes[i] == UInt8(ascii: "E") {
            i += 1
            if i < bytes.count, bytes[i] == UInt8(ascii: "+") || bytes[i] == UInt8(ascii: "-") { i += 1 }
            guard digits() > 0 else { throw error("invalid number") }
        }
        let text = String(decoding: bytes[start ..< i], as: UTF8.self)
        guard let value = Double(text), value.isFinite else { throw error("number out of range") }
        return value
    }
}
