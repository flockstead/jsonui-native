import Foundation

/// アプリが型で宣言した名前と値（`custom` の `name` と `params`、`request` の `endpoint` と `params`）を、型に読んだ結果。
/// Kotlin の `JsonUIAppDecoding` と同じ。
enum JsonUIAppDecoding<Value> {
    /// 読めた。
    case decoded(Value)
    /// その名前が型に無い。
    case unknown
    /// 名前はあるが、`params` の形が合わない（キーが無い・型が違う・`params` がオブジェクトでない）。値は理由。
    case mismatch(String)
}

extension JsonUIAppDecoding: Sendable where Value: Sendable {}

/// 合成した `Decodable` の enum に、名前と `params` を読む（``JsonUIAppActions``・``JsonUIAppRequests`` が使う）。
enum JsonUIAppDecoder {
    /// 合成した enum の形か（読める型か）。
    static func isSynthesizedEnum<Value: Decodable>(_ type: Value.Type) -> Bool {
        JsonUIAppProbe.isSynthesizedEnum(type)
    }

    /// `name` が型の case にあるか（中身は読まない）。
    static func knows<Value: Decodable>(_ name: String, in type: Value.Type) -> Bool {
        JsonUIAppProbe.knows(name, in: type)
    }

    /// `name` と `params` を `Value` に読む。
    static func decode<Value: Decodable>(_ type: Value.Type, name: String, params: JsonValue) -> JsonUIAppDecoding<Value> {
        // 名前が case にあるかは、先に名前だけを見る（エラーの形からは見分けない。OS で場所の付き方が違うため）。
        guard JsonUIAppProbe.knows(name, in: Value.self) else { return .unknown }
        // 合成した enum の Decodable は { "<case の名前>": { <値のラベル>: … } } の形を読む。
        let wrapped = JsonValue.object([name: params])
        do {
            // 文字列を経由せずに値をそのまま読む（数の桁・NaN・キーの綴り・日時の形を変えない。``JsonUIValueDecoder``）。
            return .decoded(try Value(from: JsonUIValueDecoder(wrapped)))
        } catch let error as DecodingError {
            return .mismatch(describe(error))
        } catch {
            return .mismatch("\(error)")
        }
    }

    /// 理由の文言（場所はキーをドットでつなぐ。case の名前は除く）。
    private static func describe(_ error: DecodingError) -> String {
        func at(_ path: [any CodingKey]) -> String {
            path.dropFirst().map { $0.intValue.map(String.init) ?? $0.stringValue }.joined(separator: ".")
        }
        switch error {
        case let .keyNotFound(key, context):
            let place = at(context.codingPath + [key])
            return "'\(place)' is missing"
        case let .valueNotFound(_, context):
            return "'\(at(context.codingPath))' is null"
        case let .typeMismatch(_, context):
            let place = at(context.codingPath)
            return place.isEmpty ? "params must be an object" : "'\(place)' has a wrong type"
        case let .dataCorrupted(context):
            // 数が型に入らない（小数を整数に読む）など。場所が無いときは説明を添える。
            let place = at(context.codingPath)
            return place.isEmpty ? context.debugDescription : "'\(place)' has a wrong value"
        @unknown default:
            return "\(error)"
        }
    }
}

/// 名前が型の case にあるかだけを見る、中身を読まない `Decoder`。合成した enum の `init(from:)` は、外のキーの一覧
/// （`allKeys`）を読んでから case の中を読むので、一覧を読んだところで名前を確かめ、中を読む前に止める。
private final class JsonUIAppProbe: Decoder {
    struct Stop: Error {}

    let name: String
    var known = false
    var listed = false
    var codingPath: [any CodingKey] { [] }
    var userInfo: [CodingUserInfoKey: Any] { [:] }

    init(name: String) {
        self.name = name
    }

    static func knows<Value: Decodable>(_ name: String, in type: Value.Type) -> Bool {
        let probe = JsonUIAppProbe(name: name)
        _ = try? Value(from: probe)
        return probe.known
    }

    /// 合成した enum の形か（外のキーの一覧を読みに来るか）。
    static func isSynthesizedEnum<Value: Decodable>(_ type: Value.Type) -> Bool {
        let probe = JsonUIAppProbe(name: "")
        _ = try? Value(from: probe)
        return probe.listed
    }

    func container<Key: CodingKey>(keyedBy type: Key.Type) throws -> KeyedDecodingContainer<Key> {
        KeyedDecodingContainer(Keyed<Key>(probe: self))
    }

    func unkeyedContainer() throws -> any UnkeyedDecodingContainer { throw Stop() }
    func singleValueContainer() throws -> any SingleValueDecodingContainer { throw Stop() }

    struct Keyed<Key: CodingKey>: KeyedDecodingContainerProtocol {
        let probe: JsonUIAppProbe
        var codingPath: [any CodingKey] { [] }

        var allKeys: [Key] {
            probe.listed = true
            // 合成した CodingKeys は String の == で引くので、正準等価な別の綴り（NFD の「か + U+3099」と「が」）も通る。
            // Kotlin とそろえて、スカラーの並びが同じときだけ型にあるとみなす。
            let name = probe.name
            let key = Key(stringValue: name).flatMap { $0.stringValue.unicodeScalars.elementsEqual(name.unicodeScalars) ? $0 : nil }
            if key != nil { probe.known = true }
            return key.map { [$0] } ?? []
        }

        func contains(_ key: Key) -> Bool { key.stringValue == probe.name }
        func decodeNil(forKey key: Key) throws -> Bool { throw Stop() }
        func decode(_ type: Bool.Type, forKey key: Key) throws -> Bool { throw Stop() }
        func decode(_ type: String.Type, forKey key: Key) throws -> String { throw Stop() }
        func decode(_ type: Double.Type, forKey key: Key) throws -> Double { throw Stop() }
        func decode(_ type: Float.Type, forKey key: Key) throws -> Float { throw Stop() }
        func decode(_ type: Int.Type, forKey key: Key) throws -> Int { throw Stop() }
        func decode(_ type: Int8.Type, forKey key: Key) throws -> Int8 { throw Stop() }
        func decode(_ type: Int16.Type, forKey key: Key) throws -> Int16 { throw Stop() }
        func decode(_ type: Int32.Type, forKey key: Key) throws -> Int32 { throw Stop() }
        func decode(_ type: Int64.Type, forKey key: Key) throws -> Int64 { throw Stop() }
        func decode(_ type: UInt.Type, forKey key: Key) throws -> UInt { throw Stop() }
        func decode(_ type: UInt8.Type, forKey key: Key) throws -> UInt8 { throw Stop() }
        func decode(_ type: UInt16.Type, forKey key: Key) throws -> UInt16 { throw Stop() }
        func decode(_ type: UInt32.Type, forKey key: Key) throws -> UInt32 { throw Stop() }
        func decode(_ type: UInt64.Type, forKey key: Key) throws -> UInt64 { throw Stop() }
        func decode<T: Decodable>(_ type: T.Type, forKey key: Key) throws -> T { throw Stop() }

        func nestedContainer<NestedKey: CodingKey>(
            keyedBy type: NestedKey.Type, forKey key: Key
        ) throws -> KeyedDecodingContainer<NestedKey> { throw Stop() }

        func nestedUnkeyedContainer(forKey key: Key) throws -> any UnkeyedDecodingContainer { throw Stop() }
        func superDecoder() throws -> any Decoder { throw Stop() }
        func superDecoder(forKey key: Key) throws -> any Decoder { throw Stop() }
    }
}
