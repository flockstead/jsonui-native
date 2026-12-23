import Foundation

/// `mode` が `append` のデータソースが、購読で届いた値を今の値に足す規則（仕様 11.4 節。表は `schema/samples/stream/append.json`。
/// Kotlin の `JsonUIStreamAppend` と同じ）。
enum JsonUIStreamAppend {
    /// 足した結果。`problem` は型が合わない・`null` が届いたときの報告の文言（無ければ `nil`）。
    struct Result: Equatable {
        let value: JsonValue
        let problem: String?
    }

    /// `current` に `incoming` を足し、`limit`（項目の数・コードポイントの数）を超えた古い側を捨てる。
    static func append(_ current: JsonValue, _ incoming: JsonValue, limit: Int) -> Result {
        if incoming == .null { return Result(value: current, problem: "a null value cannot be appended") }
        if let joined = joined(current, incoming) { return Result(value: trimmed(joined, limit: limit), problem: nil) }
        // 型が合わない。今の値が null だったとして足し直す（null となら必ず足せる）。
        let fresh = joined(.null, incoming) ?? incoming
        return Result(value: trimmed(fresh, limit: limit), problem: "cannot append \(kind(incoming)) to \(kind(current))")
    }

    /// つないだ値。型が合わなければ `nil`。
    private static func joined(_ current: JsonValue, _ incoming: JsonValue) -> JsonValue? {
        switch (current, incoming) {
        case let (.array(a), .array(b)): return .array(a + b)
        case (.null, .array): return incoming
        case let (.string(a), .string(b)): return .string(a + b)
        case (.null, .string): return incoming
        case let (.array(a), _): return .array(a + [incoming])
        case (.null, _): return .array([incoming])
        default: return nil
        }
    }

    private static func trimmed(_ value: JsonValue, limit: Int) -> JsonValue {
        switch value {
        case let .array(items) where items.count > limit: return .array(Array(items.suffix(max(limit, 0))))
        case let .string(text): return .string(trimmedText(text, limit: limit))
        default: return value
        }
    }

    /// 最後の `limit` コードポイントを残す。切った先頭が結合文字なら、それも捨てる（文字の途中から始めない）。
    private static func trimmedText(_ text: String, limit: Int) -> String {
        let scalars = Array(text.unicodeScalars)
        guard scalars.count > limit else { return text }
        var kept = scalars.suffix(max(limit, 0))[...]
        while let first = kept.first, isCombining(first.value) { kept = kept.dropFirst() }
        var out = String.UnicodeScalarView()
        out.append(contentsOf: kept)
        return String(out)
    }

    /// 前の文字と組になるコードポイント（結合文字・異体字セレクタ・ZWJ・肌の色の修飾）。表の説明と同じ範囲。
    private static func isCombining(_ c: UInt32) -> Bool {
        (0x0300...0x036F).contains(c) || (0x3099...0x309A).contains(c) || (0xFE00...0xFE0F).contains(c) || c == 0x200D
            || (0x1F3FB...0x1F3FF).contains(c) || (0xE0100...0xE01EF).contains(c)
    }

    private static func kind(_ value: JsonValue) -> String {
        switch value {
        case .null: return "null"
        case .bool: return "a boolean"
        case .number: return "a number"
        case .string: return "a string"
        case .array: return "an array"
        case .object: return "an object"
        }
    }
}
