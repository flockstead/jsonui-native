/// ドット区切りのパス（`form.email`、`items.0.done`）。
///
/// 数字だけの区切りは、配列に対しては添字、オブジェクトに対してはキーとして扱います。
public struct JsonPath: Sendable, Hashable, CustomStringConvertible {
    public let segments: [String]

    public init(_ segments: [String]) {
        self.segments = segments
    }

    /// `"a.b.0"` の形からパスを作ります。空・空の区切り（`a..b`、末尾の `.`）を含む場合は `nil`。
    public init?(parsing string: String) {
        // `.` のコードポイントで区切る。`String.split` は文字（書記素）単位なので、`.` の直後に結合文字・ZWJ が
        // あると `.` と 1 つの文字にまとまり、そこで区切れない（Kotlin とずれる）。
        let parts = string.unicodeScalars.split(separator: ".", omittingEmptySubsequences: false).map { String(String.UnicodeScalarView($0)) }
        guard !parts.isEmpty, parts.allSatisfy({ !$0.isEmpty }) else { return nil }
        self.segments = parts
    }

    /// 空のパス（ルートそのもの）。
    public static let root = JsonPath([])

    public var isRoot: Bool { segments.isEmpty }

    public var description: String { segments.joined(separator: ".") }

    public func appending(_ segment: String) -> JsonPath {
        JsonPath(segments + [segment])
    }

    public func appending(_ other: JsonPath) -> JsonPath {
        JsonPath(segments + other.segments)
    }

    /// `prefix` で始まるか（同じパスも含む）。区切りはコードポイントで比べる。
    public func hasPrefix(_ prefix: JsonPath) -> Bool {
        segments.count >= prefix.segments.count
            && zip(segments, prefix.segments).allSatisfy { $0.unicodeScalars.elementsEqual($1.unicodeScalars) }
    }

    /// 区切りをコードポイントで比べる（`String` の `==` は正規等価で比べ、NFC と NFD を同じにするので使わない）。
    public static func == (lhs: JsonPath, rhs: JsonPath) -> Bool {
        lhs.segments.count == rhs.segments.count && lhs.hasPrefix(rhs)
    }

    public func hash(into hasher: inout Hasher) {
        hasher.combine(segments.count)
        for segment in segments {
            hasher.combine(segment.unicodeScalars.count)
            for scalar in segment.unicodeScalars { hasher.combine(scalar.value) }
        }
    }

    /// 配列の添字として読めるか。`0` か、先頭が 0 でない数字だけの並び（`01` や `-1` は添字ではない）。
    static func index(of segment: String) -> Int? {
        guard let first = segment.utf8.first, segment.utf8.allSatisfy({ $0 >= 0x30 && $0 <= 0x39 }) else { return nil }
        if first == 0x30 && segment.utf8.count > 1 { return nil }
        // 桁が多すぎるものは添字として扱わない（範囲外と同じ）。
        guard segment.utf8.count <= 9 else { return nil }
        return Int(segment)
    }
}

/// パスへの書き込みに失敗した理由。
public enum JsonPathError: Error, Sendable, Equatable, CustomStringConvertible {
    /// 途中の値がオブジェクトでも配列でもない（`a.b` で `a` が数値など）。
    case notAContainer(at: JsonPath)
    /// 配列の添字が範囲外、または添字として読めない。
    case indexOutOfRange(at: JsonPath)

    /// 報告に入れる説明（Kotlin の `JsonPathException` と同じ文言）。
    public var description: String {
        switch self {
        case let .notAContainer(at): return "not a container at '\(at)'"
        case let .indexOutOfRange(at): return "index out of range at '\(at)'"
        }
    }
}

extension JsonValue {
    /// パスの値を返します。途中で見つからなければ `nil`。
    public func value(at path: JsonPath) -> JsonValue? {
        var current = self
        for segment in path.segments {
            switch current {
            case let .object(fields):
                guard let next = fields.exactValue(forKey: segment) else { return nil }
                current = next
            case let .array(items):
                guard let i = JsonPath.index(of: segment), i < items.count else { return nil }
                current = items[i]
            default:
                return nil
            }
        }
        return current
    }

    /// パスに値を書いた新しい値を返します。
    ///
    /// - 途中のキーが無い・値が `null` のときは、オブジェクトを作って進みます。
    /// - 配列は、範囲内の添字の置き換えだけができます（末尾への追加はしません）。
    public func setting(_ newValue: JsonValue, at path: JsonPath) throws -> JsonValue {
        try setting(newValue, segments: path.segments[...], walked: [])
    }

    private func setting(_ newValue: JsonValue, segments: ArraySlice<String>, walked: [String]) throws -> JsonValue {
        guard let segment = segments.first else { return newValue }
        let rest = segments.dropFirst()
        let here = walked + [segment]
        switch self {
        case var .object(fields):
            // 正規等価なキーがあれば、その綴りのままその値に書く（`Dictionary` は既存のキーを残す。文書化された保証ではないので、actions/run.json の該当行が見張る）。Kotlin も同じ。
            let child = fields[segment] ?? .null
            fields[segment] = try child.setting(newValue, segments: rest, walked: here)
            return .object(fields)
        case .null:
            let child = try JsonValue.null.setting(newValue, segments: rest, walked: here)
            return .object([segment: child])
        case var .array(items):
            guard let i = JsonPath.index(of: segment), i < items.count else {
                throw JsonPathError.indexOutOfRange(at: JsonPath(here))
            }
            items[i] = try items[i].setting(newValue, segments: rest, walked: here)
            return .array(items)
        default:
            throw JsonPathError.notAContainer(at: JsonPath(walked))
        }
    }
}
