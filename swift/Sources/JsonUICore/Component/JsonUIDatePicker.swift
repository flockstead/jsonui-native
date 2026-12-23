/// 日付を選ぶ `datePicker`（`docs/spec/schema-v1.md` の 13.1 節）。
///
/// 値は `"YYYY-MM-DD"` の文字列（グレゴリオ暦、時刻もタイムゾーンも持たない）で `bind` に書きます。端末のロケール・暦・
/// タイムゾーンに左右されないように、日付の読み書きと範囲の判定はここで行い、レンダラは年・月・日を受け渡すだけにします。
extension JsonUIComponent {
    public struct DatePicker: Sendable, Hashable {
        /// 選んだ日付を書く Store のパス（`state.` から始まる）。読めなければ `nil` で、選べない。
        public var bind: JsonPath?
        /// 何も選んでいないときに出す文字。
        public var placeholder: String
        /// 選べる最初の日（含む）。`nil` なら制限しない。
        public var min: JsonUIDate?
        /// 選べる最後の日（含む）。`nil` なら制限しない。
        public var max: JsonUIDate?
        /// `true` なら選べない。
        public var disabled: Bool
        /// 選んでいる日の出し方（`format`・`locale`）。`nil` なら `"YYYY-MM-DD"` のまま出す。
        public var format: JsonUIDateFormat?

        public init(
            bind: JsonPath?, placeholder: String = "", min: JsonUIDate? = nil, max: JsonUIDate? = nil, disabled: Bool = false,
            format: JsonUIDateFormat? = nil
        ) {
            self.bind = bind
            self.placeholder = placeholder
            self.min = min
            self.max = max
            self.disabled = disabled
            self.format = format
        }

        /// 選んでいる日 `date` を出す文字列。`format` があればその書式で、無ければ `"YYYY-MM-DD"`。
        public func display(_ date: JsonUIDate) -> String {
            format?.format(date) ?? date.description
        }

        /// `bind` の値から、選んでいる日付を読みます。`null` は `nil`（報告しない）。`"YYYY-MM-DD"` として読めない値は
        /// `invalidProp` を `location`（`<ノード>.props.bind`）に報告して `nil`。範囲（`min`・`max`）の外でも、そのまま返す。
        public static func date(of value: JsonValue, location: String, report: JsonUIIssueReporter?) -> JsonUIDate? {
            if value.isNull { return nil }
            if let date = value.stringValue.flatMap(JsonUIDate.init(parsing:)) { return date }
            report?(JsonUIIssue(.invalidProp, at: location, "a date picker shows a date as \"YYYY-MM-DD\""))
            return nil
        }

        /// 日付を選ぶ部品で選べる最初の日。これより前は、端末の暦の部品（iOS・Android とも）がユリウス暦で数えるので選ばせない。
        public static let earliestPickable = JsonUIDate(validYear: 1582, month: 10, day: 15)
        /// 日付を選ぶ部品で選べる最後の日（`JsonUIDate` の最後の日）。
        public static let latestPickable = JsonUIDate(validYear: 9999, month: 12, day: 31)

        /// 日付を選ぶ部品に渡す範囲（両端を含む）。`min`・`max` を `earliestPickable`〜`latestPickable` に収める。
        /// `max` が `earliestPickable` より前なら、`max` の 1 日だけ（`min` が `latestPickable` より後なら `min` の 1 日だけ）。
        /// 値そのもの（`bind`）は、範囲の外でも読み書きできる。
        public var pickableRange: ClosedRange<JsonUIDate> {
            let lower = Swift.max(min ?? Self.earliestPickable, Self.earliestPickable)
            let upper = Swift.min(max ?? Self.latestPickable, Self.latestPickable)
            if lower <= upper { return lower...upper }
            return max.map { $0...$0 } ?? (lower...lower)
        }

        /// 日付を選ぶ部品を開くときに選んでおく日。選んでいる日 `value`（無ければ端末の今日 `today`、それも無ければ範囲の最初の日）を
        /// `pickableRange` に収めた日。
        public func openingDay(value: JsonUIDate?, today: JsonUIDate?) -> JsonUIDate {
            let range = pickableRange
            guard let day = value ?? today else { return range.lowerBound }
            return Swift.min(Swift.max(day, range.lowerBound), range.upperBound)
        }

        /// `date` を範囲（`min`・`max`）に収めた日付。
        public func clamp(_ date: JsonUIDate) -> JsonUIDate {
            if let min, date < min { return min }
            if let max, date > max { return max }
            return date
        }

        /// `date` が選ばれたときに、`bind` に書く文字列を返します。範囲に収めてから `"YYYY-MM-DD"` にし、今の値 `current` と
        /// 同じ文字列なら `nil`（Store を変えず、`onChange` も実行しない）。
        public func select(_ date: JsonUIDate, current: JsonValue) -> String? {
            let text = clamp(date).description
            if case let .string(s) = current, s.unicodeScalars.elementsEqual(text.unicodeScalars) { return nil }
            return text
        }
    }
}

/// 時刻とタイムゾーンを持たない日付（先発グレゴリオ暦。年は 1〜9999）。JSON では `"YYYY-MM-DD"`。
public struct JsonUIDate: Sendable, Hashable, Comparable, CustomStringConvertible {
    public let year: Int
    /// 1〜12。
    public let month: Int
    /// 1〜その月の日数。
    public let day: Int

    /// 年・月・日から作ります。暦に無い日（2 月 30 日など）・範囲の外の年は `nil`。
    public init?(year: Int, month: Int, day: Int) {
        guard (1...9999).contains(year), (1...12).contains(month), day >= 1, day <= Self.days(year: year, month: month) else {
            return nil
        }
        self.year = year
        self.month = month
        self.day = day
    }

    /// 暦にあると分かっている日から作る（定数のため）。
    init(validYear year: Int, month: Int, day: Int) {
        self.year = year
        self.month = month
        self.day = day
    }

    /// `"YYYY-MM-DD"`（ASCII の数字だけ。年は 4 桁、月・日は 2 桁）を読みます。それ以外の形・暦に無い日は `nil`。
    public init?(parsing text: String) {
        let scalars = Array(text.unicodeScalars)
        guard scalars.count == 10, scalars[4] == "-", scalars[7] == "-" else { return nil }
        func number(_ range: Range<Int>) -> Int? {
            var n = 0
            for i in range {
                let v = scalars[i].value
                guard v >= 0x30, v <= 0x39 else { return nil }
                n = n * 10 + Int(v - 0x30)
            }
            return n
        }
        guard let year = number(0..<4), let month = number(5..<7), let day = number(8..<10) else { return nil }
        self.init(year: year, month: month, day: day)
    }

    /// `"YYYY-MM-DD"`。
    public var description: String {
        func pad(_ n: Int, _ width: Int) -> String {
            let s = String(n)
            return String(repeating: "0", count: max(0, width - s.count)) + s
        }
        return "\(pad(year, 4))-\(pad(month, 2))-\(pad(day, 2))"
    }

    public static func < (a: JsonUIDate, b: JsonUIDate) -> Bool {
        (a.year, a.month, a.day) < (b.year, b.month, b.day)
    }

    static func days(year: Int, month: Int) -> Int {
        switch month {
        case 2: (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 ? 29 : 28
        case 4, 6, 9, 11: 30
        default: 31
        }
    }
}

extension PropReader {
    /// `"YYYY-MM-DD"` の日付。無い・`null` は `nil`。読めなければ報告して `nil`。
    func date(_ key: String) -> JsonUIDate? {
        read(key, "a date as \"YYYY-MM-DD\"") { $0.stringValue.flatMap(JsonUIDate.init(parsing:)) }
    }

    /// `datePicker` の `min`・`max`。`min` が `max` より後なら `max` に報告して、`max` を使わない。
    func dateRange() -> (min: JsonUIDate?, max: JsonUIDate?) {
        let min = date("min")
        var max = date("max")
        if let lower = min, let upper = max, upper < lower {
            report?(JsonUIIssue(.invalidProp, at: "\(location).max", "max must not be before min"))
            max = nil
        }
        return (min, max)
    }
}
