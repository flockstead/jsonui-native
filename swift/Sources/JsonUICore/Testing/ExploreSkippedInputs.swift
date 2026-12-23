import Foundation

/// 入れる値の候補を作れず、状態をたどる検査が値を入れなかった入力部品 1 つ（仕様 `docs/spec/screen-explore.md` の `notExplored`、#1480）。
/// `node` はノードの `id`（無ければ `nil`）、`location` はノードの場所、`reason` は値を入れなかった訳。Kotlin と同じ。
public struct JsonUIScreenExploreSkippedInput: Sendable, Hashable {
    /// 値を入れなかった訳。
    public enum Reason: String, Sendable, Hashable, CaseIterable {
        /// 範囲を選ぶ `slider`・`calendar`。
        case range
        /// `bind` が無い・読めない。
        case noBind
        /// 選択肢が無い、`min`・`max`・`today` の無い日付の入力など。
        case noValues
    }

    public let node: String?
    public let location: String
    public let reason: Reason

    public init(node: String?, location: String, reason: Reason) {
        self.node = node
        self.location = location
        self.reason = reason
    }
}

/// たどった状態のどれでも値を入れられなかった入力部品を集める（どこかの状態で値を入れられたものは外す）。Kotlin と同じ。
struct ExploreSkippedInputs {
    private var skipped: [String: JsonUIScreenExploreSkippedInput] = [:]
    private var entered: Set<String> = []

    /// 出ていて押せる入力部品 1 つを見た。`input` は作れた値の候補（作れなければ `nil`）。
    mutating func note(id: String?, location: String, type: String, props: [String: JsonValue], input: ExploreInputs.Input?) {
        guard ExploreInputs.inputTypes.contains(type) else { return }
        if input != nil {
            entered.insert(location)
            return
        }
        guard skipped[location] == nil, let reason = Self.reason(type: type, props: props, location: location) else { return }
        skipped[location] = JsonUIScreenExploreSkippedInput(node: id, location: location, reason: reason)
    }

    /// 場所の順（UTF-16）に並べた結果。
    func result() -> [JsonUIScreenExploreSkippedInput] {
        skipped.values.filter { !entered.contains($0.location) }.sorted { JsonValue.utf16Less($0.location, $1.location) }
    }

    /// `ExploreInputs.of` が候補を作らなかった訳（同じ順で調べる）。
    private static func reason(type: String, props: [String: JsonValue], location: String) -> JsonUIScreenExploreSkippedInput.Reason? {
        let bound: Bool
        switch JsonUIComponent.resolve(type: type, props: props, location: location, report: nil) {
        case let .toggle(c): bound = c.bind != nil
        case let .picker(c): bound = c.bind != nil
        case let .slider(c):
            if c.isRange { return .range }
            bound = c.bind != nil
        case let .textField(c): bound = c.bind != nil
        case let .datePicker(c): bound = c.bind != nil
        case let .calendar(c):
            if c.isRange { return .range }
            bound = c.bind != nil
        default: return nil
        }
        return bound ? .noValues : .noBind
    }
}
