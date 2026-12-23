import Foundation

/// アプリの能力宣言（`schema/app-capabilities.schema.json`。#1069）が、アプリの型（``JsonUIAppAction``・``JsonUIAppRoute``）と
/// 合っているかを確かめる（Kotlin の `JsonUIAppCapabilities.differences` に当たる。#1081）。
///
/// 宣言は公開前の検査（`check-screens --capabilities`）が読み、アプリが受けない `custom`・書き忘れた `params` を使う画面を
/// 知らせる。手で書くとアプリとずれるので、アプリのユニットテストで型と突き合わせる（ずれたらアプリの CI が落ちる）。
///
/// ```swift
/// func testCapabilitiesMatchTheTypes() throws {
///     let declared = try JsonValue.parse(String(contentsOf: url, encoding: .utf8))
///     XCTAssertEqual(JsonUIAppCapabilities.differences(declared, actions: AppAction.self, names: AppAction.names), [])
///     XCTAssertEqual(JsonUIAppCapabilities.differences(declared, routes: AppRoute.self), [])
/// }
/// ```
///
/// Swift の `Decodable` の enum からは case の一覧を取り出せないので、宣言の名前ごとに型へ読ませて探ります。
///
/// - 宣言の名前が型に無いと「宣言にあるが型に無い」。
/// - 型にあって宣言に無い名前は、`names` に型の名前を全部渡したときだけ分かる（渡さなければ見ない）。
/// - 名前ごとに、合成した `Decodable` が読むキーとその型を並べ、宣言の `params` と比べる。
///   - 型の名前は Kotlin と同じで、string（文字列・`String` の raw value の enum）・integer（整数の型）・number（`Double`・`Float`）・
///     boolean・object（struct・辞書）・array（配列）・any（`Optional`・それ以外）。
///     日時（`Date`）・`URL` は ISO 8601・URL の文字列で読むので string。
///   - 必須は `Optional` でないキー。
/// - キーの値は見本の JSON か、既定の値（空の文字列・0・false・空の配列、struct はキーごとに同じ、raw value の enum は
///   `CaseIterable` の最初）で作る。どちらでも作れない型（`CaseIterable` でなく `""` を受けない raw value の enum など）があると、
///   そのキーより後ろのキーは読めないので「最後まで読めない」と返す。
/// - 合成した enum でない型は「型が読めない」と返す。
public enum JsonUIAppCapabilities {
    /// 宣言の `custom` と、アプリのアクションの型の違い（無ければ空）。`names` は型の case の名前（JSON の `name`）の全部。
    public static func differences<Action: JsonUIAppAction>(
        _ declared: JsonValue, actions type: Action.Type, names: [String]? = nil
    ) -> [String] {
        compare("custom", declared["custom"], type, names: names)
    }

    /// 宣言の `routes` と、アプリの画面の型の違い（無ければ空）。`names` は型の case の名前（`navigate` の `route`）の全部。
    public static func differences<Route: JsonUIAppRoute>(
        _ declared: JsonValue, routes type: Route.Type, names: [String]? = nil
    ) -> [String] {
        compare("routes", declared["routes"], type, names: names)
    }

    private static func compare<Value: Decodable>(_ kind: String, _ declared: JsonValue?, _ type: Value.Type, names: [String]?) -> [String] {
        guard JsonUIAppDecoder.isSynthesizedEnum(type) else {
            return ["\(kind): 型が読めない（\(type) is not an enum with a synthesized Decodable）"]
        }
        guard let have = declared?.objectValue else {
            return ["\(kind): 宣言に無い"]
        }
        var out: [String] = []
        let listed = Set(names ?? [])
        for name in Set(have.keys).union(listed).sorted(by: utf16Order) {
            guard let rule = have[name] else {
                let known = JsonUIAppDecoder.knows(name, in: type)
                out.append("\(kind).\(name): \(known ? "型にあるが宣言に無い" : "names にあるが型に無い")")
                continue
            }
            guard JsonUIAppDecoder.knows(name, in: type) else {
                out.append("\(kind).\(name): 宣言にあるが型に無い（アプリは受けない）")
                continue
            }
            if names != nil, !listed.contains(name) {
                out.append("\(kind).\(name): 型にあるが names に無い")
            }
            let read = JsonUIAppParamsSpy.read(type, name: name)
            compareParams("\(kind).\(name)", rule["params"]?.objectValue, read, into: &out)
        }
        return out
    }

    private static func compareParams(_ at: String, _ have: [String: JsonValue]?, _ read: JsonUIAppParamsSpy.Reading, into out: inout [String]) {
        let want = read.keys
        // params を書かない宣言は、検査が params を見ない（型と比べられない）。
        guard let have else {
            let keys = want.keys.sorted(by: utf16Order).joined(separator: ", ")
            out.append("\(at).params: 宣言に無い（型から作ると \(keys.isEmpty ? "キー無し" : keys)）")
            return
        }
        for key in Set(have.keys).union(want.keys).sorted(by: utf16Order) {
            switch (have[key], want[key]) {
            case (nil, _):
                out.append("\(at).params.\(key): 型にあるが宣言に無い")
            case (_, nil):
                // 読めたところより後ろのキーは、型に無いとは言えない。
                if read.stopped == nil { out.append("\(at).params.\(key): 宣言にあるが型に無い") }
            case let (h?, w?):
                let hType = h["type"]?.stringValue ?? "any"
                if hType != w.type { out.append("\(at).params.\(key): 型は \(w.type)（宣言は \(hType)）") }
                let hRequired = h["required"]?.boolValue ?? false
                if hRequired != w.required {
                    out.append("\(at).params.\(key): 型では\(w.required ? "必須" : "省ける")（宣言は\(hRequired ? "必須" : "省ける")）")
                }
            }
        }
        if let stopped = read.stopped {
            out.append("\(at).params: 最後まで読めない（キー \(stopped) の値を見本から作れない）")
        }
    }

    /// Kotlin と同じ並び（UTF-16 の単位の順）。
    private static func utf16Order(_ a: String, _ b: String) -> Bool {
        a.utf16.lexicographicallyPrecedes(b.utf16)
    }
}

/// 合成した enum の `Decodable` が 1 つの case で読むキーと型を、値を作りながら並べる `Decoder`。
private final class JsonUIAppParamsSpy: Decoder {
    struct Stop: Error {}
    struct Rule { let type: String; let required: Bool }
    struct Reading {
        var keys: [String: Rule] = [:]
        /// 値を作れずに止まったキー（そこより後ろは読めていない）。
        var stopped: String?
    }

    let name: String
    var result = Reading()
    var codingPath: [any CodingKey] { [] }
    var userInfo: [CodingUserInfoKey: Any] { [:] }

    init(name: String) {
        self.name = name
    }

    static func read<Value: Decodable>(_ type: Value.Type, name: String) -> Reading {
        let spy = JsonUIAppParamsSpy(name: name)
        _ = try? Value(from: spy)
        return spy.result
    }

    func container<K: CodingKey>(keyedBy type: K.Type) throws -> KeyedDecodingContainer<K> {
        KeyedDecodingContainer(Outer<K>(spy: self))
    }

    func unkeyedContainer() throws -> any UnkeyedDecodingContainer { throw Stop() }
    func singleValueContainer() throws -> any SingleValueDecodingContainer { throw Stop() }

    func record(_ key: some CodingKey, _ type: String, required: Bool) {
        result.keys[key.stringValue] = Rule(type: type, required: required)
    }

    /// いちばん外（case の名前のキー）。
    struct Outer<K: CodingKey>: KeyedDecodingContainerProtocol {
        let spy: JsonUIAppParamsSpy
        var codingPath: [any CodingKey] { [] }
        var allKeys: [K] {
            // JsonUIAppProbe と同じく、スカラーの並びが同じ名前だけ。
            let name = spy.name
            return K(stringValue: name).flatMap { $0.stringValue.unicodeScalars.elementsEqual(name.unicodeScalars) ? [$0] : nil } ?? []
        }

        func contains(_ key: K) -> Bool { key.stringValue == spy.name }
        func decodeNil(forKey key: K) throws -> Bool { throw Stop() }
        func decode(_ type: Bool.Type, forKey key: K) throws -> Bool { throw Stop() }
        func decode(_ type: String.Type, forKey key: K) throws -> String { throw Stop() }
        func decode(_ type: Double.Type, forKey key: K) throws -> Double { throw Stop() }
        func decode(_ type: Float.Type, forKey key: K) throws -> Float { throw Stop() }
        func decode(_ type: Int.Type, forKey key: K) throws -> Int { throw Stop() }
        func decode(_ type: Int8.Type, forKey key: K) throws -> Int8 { throw Stop() }
        func decode(_ type: Int16.Type, forKey key: K) throws -> Int16 { throw Stop() }
        func decode(_ type: Int32.Type, forKey key: K) throws -> Int32 { throw Stop() }
        func decode(_ type: Int64.Type, forKey key: K) throws -> Int64 { throw Stop() }
        func decode(_ type: UInt.Type, forKey key: K) throws -> UInt { throw Stop() }
        func decode(_ type: UInt8.Type, forKey key: K) throws -> UInt8 { throw Stop() }
        func decode(_ type: UInt16.Type, forKey key: K) throws -> UInt16 { throw Stop() }
        func decode(_ type: UInt32.Type, forKey key: K) throws -> UInt32 { throw Stop() }
        func decode(_ type: UInt64.Type, forKey key: K) throws -> UInt64 { throw Stop() }
        func decode<T: Decodable>(_ type: T.Type, forKey key: K) throws -> T { throw Stop() }
        func nestedContainer<N: CodingKey>(keyedBy type: N.Type, forKey key: K) throws -> KeyedDecodingContainer<N> {
            KeyedDecodingContainer(Params<N>(spy: spy))
        }
        func nestedUnkeyedContainer(forKey key: K) throws -> any UnkeyedDecodingContainer { throw Stop() }
        func superDecoder() throws -> any Decoder { throw Stop() }
        func superDecoder(forKey key: K) throws -> any Decoder { throw Stop() }
    }

    /// case の値（`params` のキー）。読まれたキーと型を書き留め、見本の値を返す。
    struct Params<K: CodingKey>: KeyedDecodingContainerProtocol {
        let spy: JsonUIAppParamsSpy
        var codingPath: [any CodingKey] { [] }
        var allKeys: [K] { [] }

        /// `decodeIfPresent`（`Optional` の値）は、まずここを聞く。省けて null も受けるので any として書き留め、無いと答える。
        func contains(_ key: K) -> Bool {
            spy.record(key, "any", required: false)
            return false
        }

        func decodeNil(forKey key: K) throws -> Bool {
            spy.record(key, "any", required: false)
            return true
        }

        func decode(_ type: Bool.Type, forKey key: K) throws -> Bool { spy.record(key, "boolean", required: true); return false }
        func decode(_ type: String.Type, forKey key: K) throws -> String { spy.record(key, "string", required: true); return "" }
        func decode(_ type: Double.Type, forKey key: K) throws -> Double { spy.record(key, "number", required: true); return 0 }
        func decode(_ type: Float.Type, forKey key: K) throws -> Float { spy.record(key, "number", required: true); return 0 }
        func decode(_ type: Int.Type, forKey key: K) throws -> Int { spy.record(key, "integer", required: true); return 0 }
        func decode(_ type: Int8.Type, forKey key: K) throws -> Int8 { spy.record(key, "integer", required: true); return 0 }
        func decode(_ type: Int16.Type, forKey key: K) throws -> Int16 { spy.record(key, "integer", required: true); return 0 }
        func decode(_ type: Int32.Type, forKey key: K) throws -> Int32 { spy.record(key, "integer", required: true); return 0 }
        func decode(_ type: Int64.Type, forKey key: K) throws -> Int64 { spy.record(key, "integer", required: true); return 0 }
        func decode(_ type: UInt.Type, forKey key: K) throws -> UInt { spy.record(key, "integer", required: true); return 0 }
        func decode(_ type: UInt8.Type, forKey key: K) throws -> UInt8 { spy.record(key, "integer", required: true); return 0 }
        func decode(_ type: UInt16.Type, forKey key: K) throws -> UInt16 { spy.record(key, "integer", required: true); return 0 }
        func decode(_ type: UInt32.Type, forKey key: K) throws -> UInt32 { spy.record(key, "integer", required: true); return 0 }
        func decode(_ type: UInt64.Type, forKey key: K) throws -> UInt64 { spy.record(key, "integer", required: true); return 0 }

        /// ほかの型は、見本の値を順に読ませ、読めた見本で型を決める（null が読めれば any、0.5 が読めれば number、0 なら integer。
        /// 日時・URL は ISO 8601 の文字列で読める）。
        func decode<T: Decodable>(_ type: T.Type, forKey key: K) throws -> T {
            let samples: [(JsonValue, String)] = [
                (.null, "any"), (.string(""), "string"), (.string("1970-01-01T00:00:00Z"), "string"), (.string("https://example.com"), "string"), (.number(0.5), "number"), (.number(0), "integer"),
                (.bool(false), "boolean"), (.array([]), "array"), (.object([:]), "object"),
            ]
            for (sample, name) in samples {
                // 日時・URL などの決まり（JsonUIValueDecoder.decode）も通す（`T(from:)` を直に呼ぶと Foundation の既定の読み方になる）。
                if let value = try? JsonUIValueDecoder.decode(T.self, from: sample, at: []) {
                    spy.record(key, name, required: true)
                    return value
                }
            }
            // 見本の JSON で作れない型（必須のキーを持つ struct・`""` を受けない raw value の enum）は、型の名前を読み方から決め
            // （String の raw value の enum なら string、struct なら object）、既定の値（空・0・false・CaseIterable の最初）で作る。
            spy.record(key, JsonUIAppShape.of(type), required: true)
            if let value = JsonUIAppDefaults.make(type) { return value }
            spy.result.stopped = key.stringValue
            throw Stop()
        }

        func nestedContainer<N: CodingKey>(keyedBy type: N.Type, forKey key: K) throws -> KeyedDecodingContainer<N> {
            spy.record(key, "object", required: true)
            spy.result.stopped = key.stringValue
            throw Stop()
        }

        func nestedUnkeyedContainer(forKey key: K) throws -> any UnkeyedDecodingContainer {
            spy.record(key, "array", required: true)
            spy.result.stopped = key.stringValue
            throw Stop()
        }

        func superDecoder() throws -> any Decoder { throw Stop() }
        func superDecoder(forKey key: K) throws -> any Decoder { throw Stop() }
    }
}

/// 値を作れない型の、能力宣言の型の名前（`Decodable` がどの入れ物を読みに来るかで決める）。
private final class JsonUIAppShape: Decoder {
    struct Stop: Error {}
    var shape = "any"
    /// 入れ子の深さ（自分を単一値で読む型で止まらなくならないように、上限を超えたら any）。
    let depth: Int
    var codingPath: [any CodingKey] { [] }
    var userInfo: [CodingUserInfoKey: Any] { [:] }

    init(depth: Int = 0) {
        self.depth = depth
    }

    static func of<T: Decodable>(_ type: T.Type, depth: Int = 0) -> String {
        guard depth < 16 else { return "any" }
        let probe = JsonUIAppShape(depth: depth)
        _ = try? T(from: probe)
        return probe.shape
    }

    func container<K: CodingKey>(keyedBy type: K.Type) throws -> KeyedDecodingContainer<K> {
        shape = "object"
        throw Stop()
    }

    func unkeyedContainer() throws -> any UnkeyedDecodingContainer {
        shape = "array"
        throw Stop()
    }

    func singleValueContainer() throws -> any SingleValueDecodingContainer {
        Single(probe: self)
    }

    struct Single: SingleValueDecodingContainer {
        let probe: JsonUIAppShape
        var codingPath: [any CodingKey] { [] }
        func decodeNil() -> Bool { false }
        func decode(_ type: Bool.Type) throws -> Bool { probe.shape = "boolean"; throw Stop() }
        func decode(_ type: String.Type) throws -> String { probe.shape = "string"; throw Stop() }
        func decode(_ type: Double.Type) throws -> Double { probe.shape = "number"; throw Stop() }
        func decode(_ type: Float.Type) throws -> Float { probe.shape = "number"; throw Stop() }
        func decode(_ type: Int.Type) throws -> Int { probe.shape = "integer"; throw Stop() }
        func decode(_ type: Int8.Type) throws -> Int8 { probe.shape = "integer"; throw Stop() }
        func decode(_ type: Int16.Type) throws -> Int16 { probe.shape = "integer"; throw Stop() }
        func decode(_ type: Int32.Type) throws -> Int32 { probe.shape = "integer"; throw Stop() }
        func decode(_ type: Int64.Type) throws -> Int64 { probe.shape = "integer"; throw Stop() }
        func decode(_ type: UInt.Type) throws -> UInt { probe.shape = "integer"; throw Stop() }
        func decode(_ type: UInt8.Type) throws -> UInt8 { probe.shape = "integer"; throw Stop() }
        func decode(_ type: UInt16.Type) throws -> UInt16 { probe.shape = "integer"; throw Stop() }
        func decode(_ type: UInt32.Type) throws -> UInt32 { probe.shape = "integer"; throw Stop() }
        func decode(_ type: UInt64.Type) throws -> UInt64 { probe.shape = "integer"; throw Stop() }
        func decode<T: Decodable>(_ type: T.Type) throws -> T { probe.shape = JsonUIAppShape.of(type, depth: probe.depth + 1); throw Stop() }
    }
}

/// 値を既定の値（空の文字列・0・false・空の配列と辞書、`Optional` は nil、raw value の enum は `CaseIterable` の最初）で作る `Decoder`。
/// 見本の JSON で作れない引数の型（必須のキーを持つ struct など）を作り、その後ろのキーも読めるようにする。
private struct JsonUIAppDefaults: Decoder {
    struct Stop: Error {}
    let depth: Int
    var codingPath: [any CodingKey] { [] }
    var userInfo: [CodingUserInfoKey: Any] { [:] }

    static func make<T: Decodable>(_ type: T.Type, depth: Int = 0) -> T? {
        guard depth < 16 else { return nil }
        if type == URL.self { return URL(string: "https://example.com") as? T }
        if let cases = type as? any CaseIterable.Type, let first = firstCase(cases) as? T { return first }
        return try? T(from: JsonUIAppDefaults(depth: depth))
    }

    private static func firstCase<C: CaseIterable>(_ type: C.Type) -> Any? {
        type.allCases.first
    }

    func container<K: CodingKey>(keyedBy type: K.Type) throws -> KeyedDecodingContainer<K> {
        KeyedDecodingContainer(Keyed<K>(depth: depth))
    }

    func unkeyedContainer() throws -> any UnkeyedDecodingContainer { Unkeyed() }
    func singleValueContainer() throws -> any SingleValueDecodingContainer { Single(depth: depth) }

    struct Keyed<K: CodingKey>: KeyedDecodingContainerProtocol {
        let depth: Int
        var codingPath: [any CodingKey] { [] }
        var allKeys: [K] { [] }
        func contains(_ key: K) -> Bool { false }
        func decodeNil(forKey key: K) throws -> Bool { true }
        func decode(_ type: Bool.Type, forKey key: K) throws -> Bool { false }
        func decode(_ type: String.Type, forKey key: K) throws -> String { "" }
        func decode(_ type: Double.Type, forKey key: K) throws -> Double { 0 }
        func decode(_ type: Float.Type, forKey key: K) throws -> Float { 0 }
        func decode(_ type: Int.Type, forKey key: K) throws -> Int { 0 }
        func decode(_ type: Int8.Type, forKey key: K) throws -> Int8 { 0 }
        func decode(_ type: Int16.Type, forKey key: K) throws -> Int16 { 0 }
        func decode(_ type: Int32.Type, forKey key: K) throws -> Int32 { 0 }
        func decode(_ type: Int64.Type, forKey key: K) throws -> Int64 { 0 }
        func decode(_ type: UInt.Type, forKey key: K) throws -> UInt { 0 }
        func decode(_ type: UInt8.Type, forKey key: K) throws -> UInt8 { 0 }
        func decode(_ type: UInt16.Type, forKey key: K) throws -> UInt16 { 0 }
        func decode(_ type: UInt32.Type, forKey key: K) throws -> UInt32 { 0 }
        func decode(_ type: UInt64.Type, forKey key: K) throws -> UInt64 { 0 }
        func decode<T: Decodable>(_ type: T.Type, forKey key: K) throws -> T {
            guard let value = JsonUIAppDefaults.make(type, depth: depth + 1) else { throw Stop() }
            return value
        }
        func nestedContainer<N: CodingKey>(keyedBy type: N.Type, forKey key: K) throws -> KeyedDecodingContainer<N> {
            KeyedDecodingContainer(Keyed<N>(depth: depth + 1))
        }
        func nestedUnkeyedContainer(forKey key: K) throws -> any UnkeyedDecodingContainer { Unkeyed() }
        func superDecoder() throws -> any Decoder { JsonUIAppDefaults(depth: depth + 1) }
        func superDecoder(forKey key: K) throws -> any Decoder { JsonUIAppDefaults(depth: depth + 1) }
    }

    /// 空の配列。
    struct Unkeyed: UnkeyedDecodingContainer {
        var codingPath: [any CodingKey] { [] }
        var count: Int? { 0 }
        var isAtEnd: Bool { true }
        var currentIndex: Int { 0 }
        mutating func decodeNil() throws -> Bool { throw Stop() }
        mutating func decode<T: Decodable>(_ type: T.Type) throws -> T { throw Stop() }
        mutating func nestedContainer<N: CodingKey>(keyedBy type: N.Type) throws -> KeyedDecodingContainer<N> { throw Stop() }
        mutating func nestedUnkeyedContainer() throws -> any UnkeyedDecodingContainer { throw Stop() }
        mutating func superDecoder() throws -> any Decoder { throw Stop() }
    }

    struct Single: SingleValueDecodingContainer {
        let depth: Int
        var codingPath: [any CodingKey] { [] }
        func decodeNil() -> Bool { false }
        func decode(_ type: Bool.Type) throws -> Bool { false }
        func decode(_ type: String.Type) throws -> String { "" }
        func decode(_ type: Double.Type) throws -> Double { 0 }
        func decode(_ type: Float.Type) throws -> Float { 0 }
        func decode(_ type: Int.Type) throws -> Int { 0 }
        func decode(_ type: Int8.Type) throws -> Int8 { 0 }
        func decode(_ type: Int16.Type) throws -> Int16 { 0 }
        func decode(_ type: Int32.Type) throws -> Int32 { 0 }
        func decode(_ type: Int64.Type) throws -> Int64 { 0 }
        func decode(_ type: UInt.Type) throws -> UInt { 0 }
        func decode(_ type: UInt8.Type) throws -> UInt8 { 0 }
        func decode(_ type: UInt16.Type) throws -> UInt16 { 0 }
        func decode(_ type: UInt32.Type) throws -> UInt32 { 0 }
        func decode(_ type: UInt64.Type) throws -> UInt64 { 0 }
        func decode<T: Decodable>(_ type: T.Type) throws -> T {
            guard let value = JsonUIAppDefaults.make(type, depth: depth + 1) else { throw Stop() }
            return value
        }
    }
}
