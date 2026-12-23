/// 選択肢から 1 つを選ぶ `picker`（`docs/spec/schema-v1.md` の 13.1 節）。
///
/// 選んだ選択肢の `value` を `bind` の Store のパスに書きます。レンダラは `bind` の値から `selectedIndex(of:options:location:report:)` で
/// 選んでいる選択肢を決めて表示し、選ばれたら `select(_:current:)` で書くかを決めて `JsonUIStore.set` で書き、その後で `onChange` を実行します。
extension JsonUIComponent {
    public struct Picker: Sendable, Hashable {
        /// `options` の数の上限。超えた分は報告して読まない。
        public static let maxOptions = 1000

        /// 選択肢。
        public struct Option: Sendable, Hashable {
            /// 選んだときに `bind` に書く値（文字列・数値・bool）。
            public var value: JsonValue
            /// 表示する文字。
            public var label: String

            public init(value: JsonValue, label: String) {
                self.value = value
                self.label = label
            }
        }

        /// 選んだ値を書く Store のパス（`state.` から始まる）。読めなければ `nil` で、選べない。
        public var bind: JsonPath?
        /// 選択肢（読めないもの・`value` が前と同じものは除いた後）。
        public var options: [Option]
        /// どれも選んでいないときに出す文字。
        public var placeholder: String
        /// `true` なら選べない。
        public var disabled: Bool

        public init(bind: JsonPath?, options: [Option] = [], placeholder: String = "", disabled: Bool = false) {
            self.bind = bind
            self.options = options
            self.placeholder = placeholder
            self.disabled = disabled
        }

        /// `bind` の値から、選んでいる選択肢の添字を決めます。`value` が式の `==` で等しい選択肢（文字列はコードポイントの並び、
        /// 数値は整数・小数を区別しない）。`null`・どれとも等しくない値は `nil`（報告しない。選択肢が後から読み込まれることがあるため）。
        /// 配列・オブジェクトは `invalidProp` を `location`（`<ノード>.props.bind`）に報告して `nil`。
        public static func selectedIndex(of value: JsonValue, options: [Option], location: String, report: JsonUIIssueReporter?) -> Int? {
            switch value {
            case .null: return nil
            case .array, .object:
                report?(JsonUIIssue(.invalidProp, at: location, "a picker shows a string, number or bool"))
                return nil
            default: return options.firstIndex { $0.value.strictlyEquals(value) }
            }
        }

        /// `index` の選択肢が選ばれたときに、`bind` に書く値を返します。`nil` なら Store を変えず、`onChange` も実行しません
        /// （範囲の外の添字・今の値 `current` と等しい値）。
        public func select(_ index: Int, current: JsonValue) -> JsonValue? {
            guard options.indices.contains(index) else { return nil }
            let value = options[index].value
            // `cond ? nil : value` と書かない。`JsonValue` は `ExpressibleByNilLiteral` なので、その `nil` は `.null` と読まれ、
            // 「null を書く」になる（#523）。
            if value.strictlyEquals(current) { return nil }
            return value
        }
    }
}

extension PropReader {
    /// `picker` の `options`。無い・`null` は空。配列でなければ報告して空。要素は `{value, label}` で、読めない要素・
    /// `value` が前の要素と等しい要素は報告して除く。`maxOptions` を超えた分は `options` に 1 回報告して読まない。
    func pickerOptions() -> [JsonUIComponent.Picker.Option] {
        let key = "options"
        let at = "\(location).\(key)"
        guard let items = read(key, "an array of {value, label}", { $0.arrayValue }) else { return [] }
        let cap = JsonUIComponent.Picker.maxOptions
        if items.count > cap {
            report?(JsonUIIssue(.invalidProp, at: at, "at most \(cap) options"))
        }
        var options: [JsonUIComponent.Picker.Option] = []
        // 式の `==` で等しい値を同じキーにする（描き直しのたびに読むので、前の要素すべてとは比べない）。
        var seen = Set<OptionKey>()
        for (i, item) in items.prefix(cap).enumerated() {
            let itemAt = "\(at).\(i)"
            guard let fields = item.objectValue else {
                report?(JsonUIIssue(.invalidProp, at: itemAt, "expected {value, label}"))
                continue
            }
            let value = fields.exactValue(forKey: "value") ?? .null
            switch value {
            case .string, .number, .bool: break
            default:
                report?(JsonUIIssue(.invalidProp, at: "\(itemAt).value", "expected a string, number or bool"))
                continue
            }
            // 不変条件: すぐ上で文字列・数値・bool だけを通しているので、キーは必ず作れる。
            guard let key = OptionKey(value) else { continue }
            if !seen.insert(key).inserted {
                report?(JsonUIIssue(.invalidProp, at: "\(itemAt).value", "the same value is already an option"))
                continue
            }
            let label = read(fields.exactValue(forKey: "label"), at: "\(itemAt).label", "a string, number or bool") { label -> String? in
                switch label {
                case .array, .object: nil
                default: JsonUITemplate.embed(label)
                }
            } ?? JsonUITemplate.embed(value)
            options.append(.init(value: value, label: label))
        }
        return options
    }
}

/// 選択肢の `value` の重なりを調べるキー。式の `==` と同じく、文字列はコードポイントの並び、数値は `-0` と `0` を同じにする。
/// 文字列と数値（`"1"` と `1`）は別。
private enum OptionKey: Hashable {
    case string([UInt32])
    case number(Double)
    case bool(Bool)

    init?(_ value: JsonValue) {
        switch value {
        case let .string(s): self = .string(s.unicodeScalars.map(\.value))
        case let .number(n): self = .number(n == 0 ? 0 : n)
        case let .bool(b): self = .bool(b)
        default: return nil
        }
    }
}
