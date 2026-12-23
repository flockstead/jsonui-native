import Foundation

/// JsonUI の値（``JsonValue``）を、文字列を経由せずにそのまま `Decodable` に読む `Decoder`（``JsonUIAppDecoder`` が使う）。
/// Kotlin の kotlinx.serialization が `JsonElement` を読むのと同じ値に読むための決まり:
///
/// - キーはスカラーの並びが同じときだけ一致する（正準等価で引かない。NFD の「か + U+3099」と「が」は別のキー）。
///   `String` の raw value の enum も、読んだ後にスカラーの並びで照らす（合成した `init(rawValue:)` は正準等価で引くため）。
/// - 整数の型は、値が整数でその型の範囲に入るときだけ読む（`Double` が正確に持つ 2^60・`Int64.min` はそのまま）。
///   小数・範囲外は `dataCorrupted`。浮動小数は有限の数だけ読み、NaN・±∞ は `typeMismatch`（`null` として読まない）。
/// - 数・真偽値・文字列は互いに読み替えない（`"3"` を数に、`1` を真偽値に読まない）。
/// - 入れ子の深さでは断らない（上限はパースで守る。型が読まない余分なキーの中は見ない）。
/// - `Date` は ISO 8601 の文字列（時差付き・秒の小数 0〜9 桁。形は `JsonUIDateParsing`）だけを読む。書く側（`JsonValue(encoding:)`）と対。
///   `URL` は文字列、`Data` は Base64 の文字列、`Decimal` は数を読む（Foundation の `JSONDecoder` の既定と同じ）。
/// - 失敗は場所（`codingPath`）付きの `DecodingError` で投げる。説明に入力の値を写さない。
struct JsonUIValueDecoder: Decoder {
    let value: JsonValue
    let codingPath: [any CodingKey]
    var userInfo: [CodingUserInfoKey: Any] { [:] }

    init(_ value: JsonValue, codingPath: [any CodingKey] = []) {
        self.value = value
        self.codingPath = codingPath
    }

    func container<Key: CodingKey>(keyedBy type: Key.Type) throws -> KeyedDecodingContainer<Key> {
        // null もオブジェクトでないとみなす（「値が無い」でなく「形が違う」。理由は "params must be an object" などになる）。
        guard case let .object(fields) = value else {
            throw DecodingError.typeMismatch(
                [String: JsonValue].self, .init(codingPath: codingPath, debugDescription: "Expected an object but found \(Self.kind(value)).")
            )
        }
        return KeyedDecodingContainer(Keyed<Key>(fields: fields, codingPath: codingPath))
    }

    func unkeyedContainer() throws -> any UnkeyedDecodingContainer {
        guard case let .array(items) = value else {
            throw DecodingError.typeMismatch(
                [JsonValue].self, .init(codingPath: codingPath, debugDescription: "Expected an array but found \(Self.kind(value)).")
            )
        }
        return Unkeyed(items: items, codingPath: codingPath)
    }

    func singleValueContainer() throws -> any SingleValueDecodingContainer {
        Single(value: value, codingPath: codingPath)
    }
}

// MARK: - 値の読み方（3 つのコンテナが共有する）

extension JsonUIValueDecoder {
    /// 値の種類の名前（説明に使う。値そのものは写さない）。
    fileprivate static func kind(_ value: JsonValue) -> String {
        switch value {
        case .null: "null"
        case .bool: "a bool"
        case let .number(n): n.isFinite ? "a number" : "a non-finite number"
        case .string: "a string"
        case .array: "an array"
        case .object: "an object"
        }
    }

    static func mismatch(_ type: Any.Type, _ path: [any CodingKey], _ value: JsonValue) -> DecodingError {
        if value == .null {
            return .valueNotFound(type, .init(codingPath: path, debugDescription: "Expected \(type) but found null."))
        }
        return .typeMismatch(type, .init(codingPath: path, debugDescription: "Expected \(type) but found \(kind(value))."))
    }

    static func corrupted(_ path: [any CodingKey], _ description: String) -> DecodingError {
        .dataCorrupted(.init(codingPath: path, debugDescription: description))
    }

    static func bool(_ value: JsonValue, _ path: [any CodingKey]) throws -> Bool {
        guard case let .bool(b) = value else { throw mismatch(Bool.self, path, value) }
        return b
    }

    static func string(_ value: JsonValue, _ path: [any CodingKey]) throws -> String {
        guard case let .string(s) = value else { throw mismatch(String.self, path, value) }
        return s
    }

    /// 有限の数（NaN・±∞ は形が合わない）。
    static func finite(_ value: JsonValue, _ type: Any.Type, _ path: [any CodingKey]) throws -> Double {
        guard case let .number(n) = value, n.isFinite else { throw mismatch(type, path, value) }
        return n
    }

    static func double(_ value: JsonValue, _ path: [any CodingKey]) throws -> Double {
        try finite(value, Double.self, path)
    }

    static func float(_ value: JsonValue, _ path: [any CodingKey]) throws -> Float {
        let n = try finite(value, Float.self, path)
        let f = Float(n)
        guard f.isFinite else { throw corrupted(path, "The number does not fit in Float.") }
        return f
    }

    /// 整数の型。値が整数でその型の範囲に入るときだけ読む（`init(exactly:)` は小数・範囲外で `nil`）。
    static func integer<T: FixedWidthInteger>(_ value: JsonValue, _ type: T.Type, _ path: [any CodingKey]) throws -> T {
        let n = try finite(value, type, path)
        guard let integer = T(exactly: n) else { throw corrupted(path, "The number does not fit in \(type).") }
        return integer
    }

    /// `Decodable` の値を読む。Foundation の型の決まり・raw value の enum の照らし合わせは、どのコンテナからもここを通る。
    static func decode<T: Decodable>(_ type: T.Type, from value: JsonValue, at path: [any CodingKey]) throws -> T {
        if type == Date.self {
            return try same(date(value, path), as: type)
        }
        if type == URL.self {
            let text = try string(value, path)
            // 空の文字列は、Apple の Foundation では `URL(string:)` が `nil` を返すが、Linux（swift-foundation）では空の URL を
            // 返す。どちらでも読めないことにそろえる。
            guard !text.isEmpty, let url = URL(string: text) else { throw corrupted(path, "Invalid URL string.") }
            return try same(url, as: type)
        }
        if type == Data.self {
            let text = try string(value, path)
            guard let data = Data(base64Encoded: text) else { throw corrupted(path, "Encountered Data is not valid Base64.") }
            return try same(data, as: type)
        }
        if type == Decimal.self {
            let n = try finite(value, Decimal.self, path)
            // Int64 に入る整数は、その整数のまま（最短の書き方 `1.152921504606847e+18` は 2^60 の下の桁を落とす）。
            if let whole = Int64(exactly: n) { return try same(Decimal(whole), as: type) }
            // `Decimal(Double)` は 2 進の誤差を桁に出すので、最短で戻る 10 進の書き方（ロケールに依らない）から作る。
            guard let decimal = Decimal(string: "\(n)", locale: Locale(identifier: "en_US_POSIX")) else {
                throw corrupted(path, "The number does not fit in Decimal.")
            }
            // 範囲外（1e300 など）は `nil` でなく NaN の `Decimal` になる。
            guard !decimal.isNaN else { throw corrupted(path, "The number does not fit in Decimal.") }
            return try same(decimal, as: type)
        }
        let decoded = try T(from: JsonUIValueDecoder(value, codingPath: path))
        try checkRawValue(decoded, source: value, at: path)
        return decoded
    }

    /// `T` が実際に `U` の型のとき、`U` の値を `T` として返す（呼ぶ側が `T == U` を確かめてから使う）。
    private static func same<T, U>(_ value: U, as type: T.Type) throws -> T {
        // 不変条件: 呼ぶ側で `type == U.self` を確かめている。それでも合わなければ落とさずに形が合わないとする。
        guard let result = value as? T else {
            throw DecodingError.typeMismatch(type, .init(codingPath: [], debugDescription: "Expected \(type)."))
        }
        return result
    }

    /// 日時は ISO 8601 の文字列（受ける形は `JsonUIDateParsing`。Kotlin の `Instant.parse` と同じ）。数（基準日からの秒）は読まない。
    private static func date(_ value: JsonValue, _ path: [any CodingKey]) throws -> Date {
        let text = try string(value, path)
        guard let date = JsonUIDateParsing.parse(text) else { throw corrupted(path, "Expected a date in ISO 8601.") }
        return date
    }

    /// `String` の raw value の enum は、合成した `init(rawValue:)` が正準等価で引くので、読んだ値の raw value と入力の文字列を
    /// スカラーの並びで照らす（Kotlin の `@SerialName` はそのまま比べる）。enum でない型は自分の読み方に任せる。
    private static func checkRawValue<T>(_ decoded: T, source: JsonValue, at path: [any CodingKey]) throws {
        guard case let .string(text) = source,
              let raw = (decoded as? any RawRepresentable)?.rawValue as? String,
              Mirror(reflecting: decoded).displayStyle == .enum,
              // 正準等価だがスカラーが違うときだけ断る。違う値を自分の `init(from:)` で受けた enum（未知の値を `.unknown` にするなど）はそのまま。
              raw == text,
              !raw.unicodeScalars.elementsEqual(text.unicodeScalars)
        else { return }
        throw corrupted(path, "Cannot initialize \(T.self) from the given string value.")
    }
}

// MARK: - コンテナ

/// 添字の場所（`codingPath` に入れる）。
private struct IndexKey: CodingKey {
    let intValue: Int?
    var stringValue: String { intValue.map(String.init) ?? "" }
    init(_ index: Int) { intValue = index }
    init?(stringValue: String) { nil }
    init?(intValue: Int) { self.intValue = intValue }
}

/// `superDecoder()` の既定のキー。
private struct SuperKey: CodingKey {
    var stringValue: String { "super" }
    var intValue: Int? { nil }
    init() {}
    init?(stringValue: String) { nil }
    init?(intValue: Int) { nil }
}

extension JsonUIValueDecoder {
    fileprivate struct Keyed<Key: CodingKey>: KeyedDecodingContainerProtocol {
        let fields: [String: JsonValue]
        let codingPath: [any CodingKey]

        /// 型のキーのうち、入力にスカラーの並びが同じ綴りであるもの（合成した CodingKeys は `String` の == で引くので、
        /// 作ったキーの綴りと入力の綴りを照らし直す）。
        var allKeys: [Key] {
            fields.keys.compactMap { name in
                Key(stringValue: name).flatMap { $0.stringValue.unicodeScalars.elementsEqual(name.unicodeScalars) ? $0 : nil }
            }
        }

        func contains(_ key: Key) -> Bool { fields.exactValue(forKey: key.stringValue) != nil }

        private func value(_ key: Key) throws -> JsonValue {
            guard let value = fields.exactValue(forKey: key.stringValue) else {
                throw DecodingError.keyNotFound(key, .init(codingPath: codingPath, debugDescription: "No value for the key."))
            }
            return value
        }

        private func path(_ key: Key) -> [any CodingKey] { codingPath + [key] }

        func decodeNil(forKey key: Key) throws -> Bool { try value(key) == .null }
        func decode(_ type: Bool.Type, forKey key: Key) throws -> Bool { try JsonUIValueDecoder.bool(value(key), path(key)) }
        func decode(_ type: String.Type, forKey key: Key) throws -> String { try JsonUIValueDecoder.string(value(key), path(key)) }
        func decode(_ type: Double.Type, forKey key: Key) throws -> Double { try JsonUIValueDecoder.double(value(key), path(key)) }
        func decode(_ type: Float.Type, forKey key: Key) throws -> Float { try JsonUIValueDecoder.float(value(key), path(key)) }
        func decode(_ type: Int.Type, forKey key: Key) throws -> Int { try integer(key) }
        func decode(_ type: Int8.Type, forKey key: Key) throws -> Int8 { try integer(key) }
        func decode(_ type: Int16.Type, forKey key: Key) throws -> Int16 { try integer(key) }
        func decode(_ type: Int32.Type, forKey key: Key) throws -> Int32 { try integer(key) }
        func decode(_ type: Int64.Type, forKey key: Key) throws -> Int64 { try integer(key) }
        func decode(_ type: UInt.Type, forKey key: Key) throws -> UInt { try integer(key) }
        func decode(_ type: UInt8.Type, forKey key: Key) throws -> UInt8 { try integer(key) }
        func decode(_ type: UInt16.Type, forKey key: Key) throws -> UInt16 { try integer(key) }
        func decode(_ type: UInt32.Type, forKey key: Key) throws -> UInt32 { try integer(key) }
        func decode(_ type: UInt64.Type, forKey key: Key) throws -> UInt64 { try integer(key) }

        private func integer<T: FixedWidthInteger>(_ key: Key) throws -> T {
            try JsonUIValueDecoder.integer(value(key), T.self, path(key))
        }

        func decode<T: Decodable>(_ type: T.Type, forKey key: Key) throws -> T {
            try JsonUIValueDecoder.decode(type, from: value(key), at: path(key))
        }

        func nestedContainer<NestedKey: CodingKey>(
            keyedBy type: NestedKey.Type, forKey key: Key
        ) throws -> KeyedDecodingContainer<NestedKey> {
            try JsonUIValueDecoder(value(key), codingPath: path(key)).container(keyedBy: type)
        }

        func nestedUnkeyedContainer(forKey key: Key) throws -> any UnkeyedDecodingContainer {
            try JsonUIValueDecoder(value(key), codingPath: path(key)).unkeyedContainer()
        }

        func superDecoder() throws -> any Decoder {
            let key = SuperKey()
            return JsonUIValueDecoder(fields.exactValue(forKey: key.stringValue) ?? .null, codingPath: codingPath + [key])
        }

        func superDecoder(forKey key: Key) throws -> any Decoder {
            JsonUIValueDecoder(fields.exactValue(forKey: key.stringValue) ?? .null, codingPath: path(key))
        }
    }

    fileprivate struct Unkeyed: UnkeyedDecodingContainer {
        let items: [JsonValue]
        let codingPath: [any CodingKey]
        private(set) var currentIndex = 0

        init(items: [JsonValue], codingPath: [any CodingKey]) {
            self.items = items
            self.codingPath = codingPath
        }

        var count: Int? { items.count }
        var isAtEnd: Bool { currentIndex >= items.count }

        /// 次の値とその場所を返して進める。終わりなら `valueNotFound`。
        private mutating func next(_ type: Any.Type) throws -> (JsonValue, [any CodingKey]) {
            let path = codingPath + [IndexKey(currentIndex)]
            guard !isAtEnd else {
                throw DecodingError.valueNotFound(type, .init(codingPath: path, debugDescription: "Unkeyed container is at end."))
            }
            defer { currentIndex += 1 }
            return (items[currentIndex], path)
        }

        mutating func decodeNil() throws -> Bool {
            if isAtEnd {
                let path = codingPath + [IndexKey(currentIndex)]
                throw DecodingError.valueNotFound(Any?.self, .init(codingPath: path, debugDescription: "Unkeyed container is at end."))
            }
            guard items[currentIndex] == .null else { return false }
            currentIndex += 1
            return true
        }

        mutating func decode(_ type: Bool.Type) throws -> Bool { let (v, p) = try next(type); return try JsonUIValueDecoder.bool(v, p) }
        mutating func decode(_ type: String.Type) throws -> String { let (v, p) = try next(type); return try JsonUIValueDecoder.string(v, p) }
        mutating func decode(_ type: Double.Type) throws -> Double { let (v, p) = try next(type); return try JsonUIValueDecoder.double(v, p) }
        mutating func decode(_ type: Float.Type) throws -> Float { let (v, p) = try next(type); return try JsonUIValueDecoder.float(v, p) }
        mutating func decode(_ type: Int.Type) throws -> Int { try integer() }
        mutating func decode(_ type: Int8.Type) throws -> Int8 { try integer() }
        mutating func decode(_ type: Int16.Type) throws -> Int16 { try integer() }
        mutating func decode(_ type: Int32.Type) throws -> Int32 { try integer() }
        mutating func decode(_ type: Int64.Type) throws -> Int64 { try integer() }
        mutating func decode(_ type: UInt.Type) throws -> UInt { try integer() }
        mutating func decode(_ type: UInt8.Type) throws -> UInt8 { try integer() }
        mutating func decode(_ type: UInt16.Type) throws -> UInt16 { try integer() }
        mutating func decode(_ type: UInt32.Type) throws -> UInt32 { try integer() }
        mutating func decode(_ type: UInt64.Type) throws -> UInt64 { try integer() }

        private mutating func integer<T: FixedWidthInteger>() throws -> T {
            let (v, p) = try next(T.self)
            return try JsonUIValueDecoder.integer(v, T.self, p)
        }

        mutating func decode<T: Decodable>(_ type: T.Type) throws -> T {
            let (v, p) = try next(type)
            return try JsonUIValueDecoder.decode(type, from: v, at: p)
        }

        mutating func nestedContainer<NestedKey: CodingKey>(keyedBy type: NestedKey.Type) throws -> KeyedDecodingContainer<NestedKey> {
            let (v, p) = try next(type)
            return try JsonUIValueDecoder(v, codingPath: p).container(keyedBy: type)
        }

        mutating func nestedUnkeyedContainer() throws -> any UnkeyedDecodingContainer {
            let (v, p) = try next([JsonValue].self)
            return try JsonUIValueDecoder(v, codingPath: p).unkeyedContainer()
        }

        mutating func superDecoder() throws -> any Decoder {
            let (v, p) = try next(JsonValue.self)
            return JsonUIValueDecoder(v, codingPath: p)
        }
    }

    fileprivate struct Single: SingleValueDecodingContainer {
        let value: JsonValue
        let codingPath: [any CodingKey]

        func decodeNil() -> Bool { value == .null }
        func decode(_ type: Bool.Type) throws -> Bool { try JsonUIValueDecoder.bool(value, codingPath) }
        func decode(_ type: String.Type) throws -> String { try JsonUIValueDecoder.string(value, codingPath) }
        func decode(_ type: Double.Type) throws -> Double { try JsonUIValueDecoder.double(value, codingPath) }
        func decode(_ type: Float.Type) throws -> Float { try JsonUIValueDecoder.float(value, codingPath) }
        func decode(_ type: Int.Type) throws -> Int { try JsonUIValueDecoder.integer(value, type, codingPath) }
        func decode(_ type: Int8.Type) throws -> Int8 { try JsonUIValueDecoder.integer(value, type, codingPath) }
        func decode(_ type: Int16.Type) throws -> Int16 { try JsonUIValueDecoder.integer(value, type, codingPath) }
        func decode(_ type: Int32.Type) throws -> Int32 { try JsonUIValueDecoder.integer(value, type, codingPath) }
        func decode(_ type: Int64.Type) throws -> Int64 { try JsonUIValueDecoder.integer(value, type, codingPath) }
        func decode(_ type: UInt.Type) throws -> UInt { try JsonUIValueDecoder.integer(value, type, codingPath) }
        func decode(_ type: UInt8.Type) throws -> UInt8 { try JsonUIValueDecoder.integer(value, type, codingPath) }
        func decode(_ type: UInt16.Type) throws -> UInt16 { try JsonUIValueDecoder.integer(value, type, codingPath) }
        func decode(_ type: UInt32.Type) throws -> UInt32 { try JsonUIValueDecoder.integer(value, type, codingPath) }
        func decode(_ type: UInt64.Type) throws -> UInt64 { try JsonUIValueDecoder.integer(value, type, codingPath) }

        func decode<T: Decodable>(_ type: T.Type) throws -> T {
            try JsonUIValueDecoder.decode(type, from: value, at: codingPath)
        }
    }
}
