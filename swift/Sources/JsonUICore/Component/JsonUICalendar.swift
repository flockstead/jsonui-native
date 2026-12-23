/// その場に出す月のカレンダー `calendar`（`docs/spec/schema-v1.md` の 13.1 節）。
///
/// 日付は `datePicker` と同じ `"YYYY-MM-DD"`（先発グレゴリオ暦、時刻もタイムゾーンも持たない）。月の升目・選べる日・選んだ日の印・
/// 押したときに書く値はここで決め、レンダラは升目を描いて押された日を渡すだけにします（端末の暦・ロケールに左右されないように）。
extension JsonUIComponent {
    public struct Calendar: Sendable, Hashable {
        /// 選んだ日を書く Store のパス（`state.` から始まる）。読めなければ `nil` で、選べない。
        public var bind: JsonPath?
        /// `true` なら始まりと終わりの 2 日を選ぶ（`bind` の値は `{"start": …, "end": …}`）。
        public var isRange: Bool
        /// 選べる最初の日（含む）。`nil` なら制限しない。
        public var min: JsonUIDate?
        /// 選べる最後の日（含む）。`nil` なら制限しない。
        public var max: JsonUIDate?
        /// 選べない日（`disabledDates`）。
        public var disabledDates: Set<JsonUIDate>
        /// 日ごとの小さな文字（`labels`）。
        public var labels: [JsonUIDate: String]
        /// 週の始まりの曜日。
        public var weekStart: JsonUIWeekStart
        /// 月・曜日の名前の言語（`locale`）。
        public var language: JsonUIDateFormat.Language
        /// 今日の印を付ける日（`today`）。`nil` なら端末の今日。
        public var today: JsonUIDate?
        /// `true` なら選べない。
        public var disabled: Bool
        /// 選んだ日の色（`tint`）。`nil` なら OS の既定。
        public var tint: JsonUIColor?

        /// `disabledDates`・`labels` に書ける日の数の上限。
        public static let maxDates = 1000

        public init(
            bind: JsonPath?, isRange: Bool = false, min: JsonUIDate? = nil, max: JsonUIDate? = nil, disabledDates: Set<JsonUIDate> = [],
            labels: [JsonUIDate: String] = [:], weekStart: JsonUIWeekStart = .sunday, language: JsonUIDateFormat.Language = .en,
            today: JsonUIDate? = nil, disabled: Bool = false, tint: JsonUIColor? = nil
        ) {
            self.bind = bind
            self.isRange = isRange
            self.min = min
            self.max = max
            self.disabledDates = disabledDates
            self.labels = labels
            self.weekStart = weekStart
            self.language = language
            self.today = today
            self.disabled = disabled
            self.tint = tint
        }

        // MARK: 選んでいる日

        /// `bind` の値から、選んでいる日を読みます。`null` は `nil`（報告しない）。
        ///
        /// 1 日のときは `"YYYY-MM-DD"`（`start` と `end` が同じ日）。範囲のときは `{"start": 日, "end": 日か null}`（`end` が `null`・無い
        /// ときは始まりだけ選んだ途中）。読めない値は `invalidProp` を `location`（`<ノード>.props.bind`）に報告して `nil`。範囲で `end` だけ
        /// 読めないときは報告して始まりだけ、`end` が `start` より前なら報告して入れ替える。範囲（`min`・`max`）の外でも、そのまま返す。
        public func selection(of value: JsonValue, location: String, report: JsonUIIssueReporter?) -> JsonUICalendarSelection? {
            if value.isNull { return nil }
            guard isRange else {
                if let day = value.stringValue.flatMap(JsonUIDate.init(parsing:)) { return JsonUICalendarSelection(start: day, end: day) }
                report?(JsonUIIssue(.invalidProp, at: location, "a calendar shows a date as \"YYYY-MM-DD\""))
                return nil
            }
            let expected = "a range calendar shows {\"start\": \"YYYY-MM-DD\", \"end\": \"YYYY-MM-DD\" or null}"
            guard let object = value.objectValue,
                  let start = object.exactValue(forKey: "start")?.stringValue.flatMap(JsonUIDate.init(parsing:))
            else {
                report?(JsonUIIssue(.invalidProp, at: location, expected))
                return nil
            }
            let rawEnd = object.exactValue(forKey: "end") ?? .null
            if rawEnd.isNull { return JsonUICalendarSelection(start: start, end: nil) }
            guard let end = rawEnd.stringValue.flatMap(JsonUIDate.init(parsing:)) else {
                report?(JsonUIIssue(.invalidProp, at: location, expected))
                return JsonUICalendarSelection(start: start, end: nil)
            }
            if end < start {
                report?(JsonUIIssue(.invalidProp, at: location, "the end of a range must not be before the start"))
                return JsonUICalendarSelection(start: end, end: start)
            }
            return JsonUICalendarSelection(start: start, end: end)
        }

        /// `day` を押せるか。`disabled` でなく、`min`〜`max` の中で、`disabledDates` に無い日。
        public func isSelectable(_ day: JsonUIDate) -> Bool {
            if disabled { return false }
            if let min, day < min { return false }
            if let max, day > max { return false }
            return !disabledDates.contains(day)
        }

        /// `day` が押されたときに `bind` に書く値。押せない日、今の値 `current` と同じ値になるときは `nil`（Store を変えず、`onChange` も
        /// 実行しない）。
        ///
        /// 1 日のときは `"YYYY-MM-DD"`。範囲のときは、始まりだけ選んでいて、押した日が始まりの日以後で、間に `disabledDates` の日が無ければ
        /// 終わりにする（`{"start": 始まり, "end": 押した日}`。同じ日を 2 回押すと 1 日の範囲）。それ以外（何も選んでいない・両方選んである・
        /// 始まりより前・間に選べない日がある）は、押した日を新しい始まりにする（`{"start": 押した日, "end": null}`）。
        public func select(_ day: JsonUIDate, current: JsonValue) -> JsonValue? {
            guard isSelectable(day) else { return nil }
            let next: JsonValue
            if isRange {
                let now = selection(of: current, location: "", report: nil)
                if let now, now.end == nil, now.start <= day, !disabledDates.contains(where: { $0 > now.start && $0 < day }) {
                    next = .object(["start": .string(now.start.description), "end": .string(day.description)])
                } else {
                    next = .object(["start": .string(day.description), "end": .null])
                }
            } else {
                next = .string(day.description)
            }
            return next == current ? nil : next
        }

        /// 升目の `day` に付ける選んだ印。
        public func mark(_ day: JsonUIDate, selection: JsonUICalendarSelection?) -> JsonUICalendarMark {
            guard let selection else { return .unselected }
            guard let end = selection.end, end != selection.start else { return day == selection.start ? .single : .unselected }
            if day == selection.start { return .start }
            if day == end { return .end }
            return day > selection.start && day < end ? .middle : .unselected
        }

        // MARK: 月

        /// 送れる最初の月（`min` の月。無ければ 0001 年 1 月）。
        public var firstMonth: JsonUICalendarMonth { min.map { JsonUICalendarMonth($0) } ?? .first }
        /// 送れる最後の月（`max` の月。無ければ 9999 年 12 月）。
        public var lastMonth: JsonUICalendarMonth { max.map { JsonUICalendarMonth($0) } ?? .last }

        /// 初めに出す月。選んでいる日（範囲なら始まり）の月、無ければ今日（`today`、無ければ端末の今日 `deviceToday`）の月を、
        /// `firstMonth`〜`lastMonth` に収めた月。
        public func openingMonth(selection: JsonUICalendarSelection?, deviceToday: JsonUIDate?) -> JsonUICalendarMonth {
            guard let day = selection?.start ?? today ?? deviceToday else { return firstMonth }
            return Swift.min(Swift.max(JsonUICalendarMonth(day), firstMonth), lastMonth)
        }

        /// `month` から `delta` か月送った月。`firstMonth`〜`lastMonth` の外なら `nil`（送れない）。
        public func month(_ month: JsonUICalendarMonth, movedBy delta: Int) -> JsonUICalendarMonth? {
            guard let next = month.adding(months: delta), next >= firstMonth, next <= lastMonth else { return nil }
            return next
        }

        /// `month` の升目。週ごとに 7 つ（`weekStart` の曜日から）並べ、月の外の升は `nil`。週の数は 4〜6。
        public func weeks(of month: JsonUICalendarMonth) -> [[JsonUIDate?]] {
            let first = JsonUIDate(validYear: month.year, month: month.month, day: 1)
            let blanks = (first.weekday - weekStart.weekday + 7) % 7
            let days = JsonUIDate.days(year: month.year, month: month.month)
            var cells: [JsonUIDate?] = Array(repeating: nil, count: blanks)
            cells += (1...days).map { JsonUIDate(validYear: month.year, month: month.month, day: $0) }
            cells += Array(repeating: nil, count: (7 - cells.count % 7) % 7)
            return stride(from: 0, to: cells.count, by: 7).map { Array(cells[$0..<($0 + 7)]) }
        }

        /// 曜日の見出し（`weekStart` から 7 つ。`en` は `Sun`〜`Sat`、`ja` は `日`〜`土`）。
        public var weekdayNames: [String] {
            // 2023-01-01 は日曜。
            (0..<7).map { Self.weekdayFormat(language).format(JsonUIDate(validYear: 2023, month: 1, day: 1 + ($0 + weekStart.weekday) % 7)) }
        }

        /// 月の見出し（`en` は `December 2026`、`ja` は `2026年12月`）。
        public func title(of month: JsonUICalendarMonth) -> String {
            Self.titleFormat(language).format(JsonUIDate(validYear: month.year, month: month.month, day: 1))
        }

        /// 升目の日の読み上げ（`en` は `Saturday, December 5, 2026`、`ja` は `2026年12月5日(土)`）。`labels` の文字は後ろに続ける。
        public func accessibilityLabel(of day: JsonUIDate) -> String {
            let name = Self.spokenFormat(language).format(day)
            guard let label = labels[day], !label.isEmpty else { return name }
            return "\(name), \(label)"
        }

        /// 前の月・次の月へ送るボタンの読み上げ。
        public var previousMonthLabel: String { language == .ja ? "前の月" : "Previous month" }
        public var nextMonthLabel: String { language == .ja ? "次の月" : "Next month" }

        // 描くたびに読み直さないよう、言語ごとに 1 回だけ読む。不変条件: 固定の書式は y・M・d・E だけで書いてあり、いつも読める。
        private static let weekdayFormats = formats(ja: "E", en: "E")
        private static let titleFormats = formats(ja: "y年M月", en: "MMMM y")
        private static let spokenFormats = formats(ja: "y年M月d日(E)", en: "EEEE, MMMM d, y")

        private static func formats(ja: String, en: String) -> [JsonUIDateFormat.Language: JsonUIDateFormat] {
            [.ja: JsonUIDateFormat.parse(ja, language: .ja)!, .en: JsonUIDateFormat.parse(en, language: .en)!]
        }

        private static func weekdayFormat(_ language: JsonUIDateFormat.Language) -> JsonUIDateFormat { weekdayFormats[language]! }
        private static func titleFormat(_ language: JsonUIDateFormat.Language) -> JsonUIDateFormat { titleFormats[language]! }
        private static func spokenFormat(_ language: JsonUIDateFormat.Language) -> JsonUIDateFormat { spokenFormats[language]! }
    }
}

/// `calendar` で選んでいる日。1 日のときは `start` と `end` が同じ日。範囲で始まりだけ選んだ途中は `end` が `nil`。
public struct JsonUICalendarSelection: Sendable, Hashable {
    public let start: JsonUIDate
    public let end: JsonUIDate?

    public init(start: JsonUIDate, end: JsonUIDate?) {
        self.start = start
        self.end = end
    }
}

/// 升目の日に付ける選んだ印。
public enum JsonUICalendarMark: String, Sendable, Hashable, CaseIterable {
    /// 選んでいない（Optional の `.none` と取り違えないよう、`none` にしない）。
    case unselected
    /// 選んだ 1 日（範囲の始まりだけ選んだ途中、1 日の範囲も）。
    case single
    /// 範囲の始まり。
    case start
    /// 範囲の間。
    case middle
    /// 範囲の終わり。
    case end
}

/// `calendar` の週の始まりの曜日。
public enum JsonUIWeekStart: String, Sendable, Hashable, CaseIterable {
    case sunday, monday

    /// `JsonUIDate.weekday` と同じ数え方（0 が日曜）。
    var weekday: Int { self == .sunday ? 0 : 1 }
}

/// 年と月（`calendar` で出す月）。JSON では `"YYYY-MM"`。
public struct JsonUICalendarMonth: Sendable, Hashable, Comparable, CustomStringConvertible {
    public let year: Int
    /// 1〜12。
    public let month: Int

    /// 年（1〜9999）・月（1〜12）から作ります。範囲の外は `nil`。
    public init?(year: Int, month: Int) {
        guard (1...9999).contains(year), (1...12).contains(month) else { return nil }
        self.year = year
        self.month = month
    }

    /// `day` の月。
    public init(_ day: JsonUIDate) {
        year = day.year
        month = day.month
    }

    static let first = JsonUICalendarMonth(JsonUIDate(validYear: 1, month: 1, day: 1))
    static let last = JsonUICalendarMonth(JsonUIDate(validYear: 9999, month: 12, day: 1))

    /// `"YYYY-MM"` を読みます（ASCII の数字だけ）。それ以外は `nil`。
    public init?(parsing text: String) {
        guard let day = JsonUIDate(parsing: text + "-01") else { return nil }
        self.init(day)
    }

    /// `months` か月後（負なら前）の月。0001 年 1 月〜9999 年 12 月の外なら `nil`。
    public func adding(months: Int) -> JsonUICalendarMonth? {
        let (sum, overflow) = (year * 12 + month - 1).addingReportingOverflow(months)
        guard !overflow, sum >= 0 else { return nil }
        return JsonUICalendarMonth(year: sum / 12, month: sum % 12 + 1)
    }

    /// `"YYYY-MM"`。
    public var description: String { String(JsonUIDate(validYear: year, month: month, day: 1).description.prefix(7)) }

    public static func < (a: JsonUICalendarMonth, b: JsonUICalendarMonth) -> Bool { (a.year, a.month) < (b.year, b.month) }
}

extension PropReader {
    /// `calendar` の `props` を読む。`min`・`max` は `datePicker` と同じ、`locale` は `datePicker` の `locale` と同じ。
    func calendar() -> JsonUIComponent.Calendar {
        let range = dateRange()
        return JsonUIComponent.Calendar(
            bind: bind(), isRange: bool("range") ?? false, min: range.min, max: range.max, disabledDates: disabledDates(),
            labels: dateLabels(), weekStart: choice("weekStart", JsonUIWeekStart.allCases) ?? .sunday,
            language: read("locale", "a language tag such as \"ja\" or \"en\"") { $0.stringValue.flatMap(JsonUIDateFormat.Language.of(tag:)) } ?? .en,
            today: date("today"), disabled: bool("disabled") ?? false, tint: color("tint")
        )
    }

    /// `disabledDates`: `"YYYY-MM-DD"` の配列。1000 個を超えたら先に 1 回報告して 1001 個目からは読まず、読めない要素は `disabledDates.<i>` に報告して除く。
    func disabledDates() -> Set<JsonUIDate> {
        guard let list = read("disabledDates", "an array of dates as \"YYYY-MM-DD\"", { $0.arrayValue }) else { return [] }
        let cap = JsonUIComponent.Calendar.maxDates
        if list.count > cap { report?(JsonUIIssue(.invalidProp, at: "\(location).disabledDates", "at most \(cap) dates")) }
        var out = Set<JsonUIDate>()
        for (i, element) in list.prefix(cap).enumerated() {
            if let day = element.stringValue.flatMap(JsonUIDate.init(parsing:)) {
                out.insert(day)
            } else {
                report?(JsonUIIssue(.invalidProp, at: "\(location).disabledDates.\(i)", "expected a date as \"YYYY-MM-DD\""))
            }
        }
        return out
    }

    /// `labels`: 日付（`"YYYY-MM-DD"`）→ 文字（`text` と同じ読み方）。キーは UTF-16 の順に読み、日付でないキー・配列・オブジェクトの値は
    /// `labels.<キー>` に報告して除く（`null` の値は報告せずに除く）。1000 個を超えたら先に 1 回報告し、UTF-16 の順で 1001 個目からは読まない。
    func dateLabels() -> [JsonUIDate: String] {
        guard let object = read("labels", "an object from dates (\"YYYY-MM-DD\") to texts", { $0.objectValue }) else { return [:] }
        let cap = JsonUIComponent.Calendar.maxDates
        if object.count > cap { report?(JsonUIIssue(.invalidProp, at: "\(location).labels", "at most \(cap) labels")) }
        var out: [JsonUIDate: String] = [:]
        for key in object.keys.sorted(by: JsonValue.utf16Less).prefix(cap) {
            let value = object[key] ?? .null
            guard let day = JsonUIDate(parsing: key) else {
                report?(JsonUIIssue(.invalidProp, at: "\(location).labels.\(key)", "a label key is a date as \"YYYY-MM-DD\""))
                continue
            }
            switch value {
            case .null: continue
            case .array, .object:
                report?(JsonUIIssue(.invalidProp, at: "\(location).labels.\(key)", "expected a string, number or bool"))
            default:
                out[day] = JsonUITemplate.embed(value)
            }
        }
        return out
    }
}
