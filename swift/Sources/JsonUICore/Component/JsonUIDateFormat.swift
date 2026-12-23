/// `datePicker` の `format`・`locale`（`docs/spec/schema-v1.md` の 13.1 節）。選んでいる日を、書式の文字列どおりに出します。
///
/// 端末のロケール・暦・タイムゾーンは使わず、書式と言語（`locale`）だけで結果が決まります（同じ JSON なら iOS と Android で
/// 同じ文字列になるように）。書式は Unicode の日付の書式の一部です。
///
/// - `y`: 年（`y` は 0 を詰めない、`yy` は下 2 桁、`yyy`・`yyyy` はその桁数まで 0 を詰める）
/// - `M`: 月（`M`・`MM` は数字、`MMM` は短い名前、`MMMM` は長い名前）
/// - `d`: 日（`d`・`dd`）
/// - `E`: 曜日（`E`〜`EEE` は短い名前、`EEEE` は長い名前）
/// - `'…'` の中はそのまま出す（`''` は `'` 1 つ）。ほかの ASCII の英字は使えない。英字でない文字はそのまま出す。
public struct JsonUIDateFormat: Sendable, Hashable {
    /// 月・曜日の名前の言語。
    public enum Language: String, Sendable, CaseIterable {
        case en
        case ja

        /// 言語のタグ（`"ja"`・`"ja-JP"`・`"en_US"` など）の最初の部分を、ASCII の大文字小文字を区別せずに読みます。
        /// 対応していない言語・空の文字列は `nil`。
        public static func of(tag: String) -> Language? {
            var primary = ""
            for scalar in tag.unicodeScalars {
                if scalar == "-" || scalar == "_" { break }
                // ASCII の大文字だけを小文字にする（端末のロケールに左右されないように）。
                primary.unicodeScalars.append((0x41...0x5A).contains(scalar.value) ? Unicode.Scalar(UInt8(scalar.value + 0x20)) : scalar)
            }
            return allCases.first { $0.rawValue.unicodeScalars.elementsEqual(primary.unicodeScalars) }
        }
    }

    /// 読んだ書式の文字列。
    public let pattern: String
    /// 月・曜日の名前の言語（`locale`）。
    public let language: Language
    let tokens: [Token]

    enum Token: Sendable, Hashable {
        case literal(String)
        case year(Int)
        case month(Int)
        case day(Int)
        case weekday(Int)
        // 時刻（`formatDate` の書式だけで使える。5.4 節）。
        case hour24(Int)
        case hour12(Int)
        case minute(Int)
        case second(Int)
        case dayPeriod
    }

    /// 書式の文字列を読みます。使えない英字・字数（`MMMMM` など）・閉じていない `'`・空の文字列は `nil`。
    public static func parse(_ pattern: String, language: Language = .en) -> JsonUIDateFormat? {
        parse(pattern, language: language, allowsTime: false)
    }

    /// `allowsTime` なら、時刻の字（`H`・`h`・`m`・`s`・`a`）も読む（`formatDate`）。`datePicker` の書式では使えない。
    static func parse(_ pattern: String, language: Language, allowsTime: Bool) -> JsonUIDateFormat? {
        let scalars = Array(pattern.unicodeScalars)
        guard !scalars.isEmpty else { return nil }
        var tokens: [Token] = []
        var literal = String.UnicodeScalarView()
        func flush() {
            if !literal.isEmpty { tokens.append(.literal(String(literal))) }
            literal = String.UnicodeScalarView()
        }
        var i = 0
        while i < scalars.count {
            let c = scalars[i]
            if c == "'" {
                // `''` は `'` 1 つ。`'…'` の中はそのまま（中の `''` も `'` 1 つ）。
                if i + 1 < scalars.count, scalars[i + 1] == "'" {
                    literal.append("'")
                    i += 2
                    continue
                }
                i += 1
                var closed = false
                while i < scalars.count {
                    if scalars[i] == "'" {
                        if i + 1 < scalars.count, scalars[i + 1] == "'" {
                            literal.append("'")
                            i += 2
                            continue
                        }
                        closed = true
                        i += 1
                        break
                    }
                    literal.append(scalars[i])
                    i += 1
                }
                if !closed { return nil }
                continue
            }
            let isLetter = (0x41...0x5A).contains(c.value) || (0x61...0x7A).contains(c.value)
            guard isLetter else {
                literal.append(c)
                i += 1
                continue
            }
            var count = 1
            while i + count < scalars.count, scalars[i + count] == c { count += 1 }
            let token: Token
            switch (c, count) {
            case ("y", 1...4): token = .year(count)
            case ("M", 1...4): token = .month(count)
            case ("d", 1...2): token = .day(count)
            case ("E", 1...4): token = .weekday(count)
            case ("H", 1...2) where allowsTime: token = .hour24(count)
            case ("h", 1...2) where allowsTime: token = .hour12(count)
            case ("m", 1...2) where allowsTime: token = .minute(count)
            case ("s", 1...2) where allowsTime: token = .second(count)
            case ("a", 1) where allowsTime: token = .dayPeriod
            default: return nil
            }
            flush()
            tokens.append(token)
            i += count
        }
        flush()
        return JsonUIDateFormat(pattern: pattern, language: language, tokens: tokens)
    }

    /// 書式の文字列をコードポイントの並びで比べる（`String` の `==` は正規等価で比べ、Kotlin と食い違うため）。
    public static func == (a: JsonUIDateFormat, b: JsonUIDateFormat) -> Bool {
        a.language == b.language && a.pattern.unicodeScalars.elementsEqual(b.pattern.unicodeScalars)
    }

    public func hash(into hasher: inout Hasher) {
        hasher.combine(language)
        for scalar in pattern.unicodeScalars { hasher.combine(scalar) }
    }

    /// `date` を書式どおりの文字列にします。
    public func format(_ date: JsonUIDate) -> String {
        format(date, hour: 0, minute: 0, second: 0)
    }

    /// 日付と時刻（`hour` は 0〜23、`minute`・`second` は 0〜59）を書式どおりの文字列にします。
    func format(_ date: JsonUIDate, hour: Int, minute: Int, second: Int) -> String {
        var out = ""
        for token in tokens {
            switch token {
            case let .literal(s): out += s
            case let .year(n):
                // `yy` は下 2 桁。ほかは n 桁まで 0 を詰める（`y` は詰めない）。
                out += n == 2 ? Self.pad(date.year % 100, 2) : Self.pad(date.year, n)
            case let .month(n):
                switch n {
                case 1, 2: out += Self.pad(date.month, n)
                default: out += Self.monthName(date.month, long: n == 4, language: language)
                }
            case let .day(n): out += Self.pad(date.day, n)
            case let .weekday(n): out += Self.weekdayName(date.weekday, long: n == 4, language: language)
            case let .hour24(n): out += Self.pad(hour, n)
            // 12 時間制は 0 時・12 時を 12 と書く。
            case let .hour12(n): out += Self.pad(hour % 12 == 0 ? 12 : hour % 12, n)
            case let .minute(n): out += Self.pad(minute, n)
            case let .second(n): out += Self.pad(second, n)
            case .dayPeriod:
                switch language {
                case .en: out += hour < 12 ? "AM" : "PM"
                case .ja: out += hour < 12 ? "午前" : "午後"
                }
            }
        }
        return out
    }

    private static func pad(_ n: Int, _ width: Int) -> String {
        let s = String(n)
        return String(repeating: "0", count: Swift.max(0, width - s.count)) + s
    }

    private static let enMonths = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
    private static let enWeekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
    private static let jaWeekdays = ["日", "月", "火", "水", "木", "金", "土"]

    // 月は 1〜12、曜日は 0〜6（`JsonUIDate` の不変条件）なので、添字は配列の中に収まる。
    private static func monthName(_ month: Int, long: Bool, language: Language) -> String {
        switch language {
        case .en:
            let name = enMonths[month - 1]
            return long ? name : String(name.prefix(3))
        case .ja:
            return "\(month)月"
        }
    }

    private static func weekdayName(_ weekday: Int, long: Bool, language: Language) -> String {
        switch language {
        case .en:
            let name = enWeekdays[weekday]
            return long ? name : String(name.prefix(3))
        case .ja:
            return long ? jaWeekdays[weekday] + "曜日" : jaWeekdays[weekday]
        }
    }
}

extension JsonUIDate {
    /// 曜日。0 が日曜、6 が土曜（先発グレゴリオ暦で数える）。
    public var weekday: Int {
        // Sakamoto の方法。年は 1〜9999 なので、途中の値は負にならない。
        let offsets = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4]
        let y = month < 3 ? year - 1 : year
        return (y + y / 4 - y / 100 + y / 400 + offsets[month - 1] + day) % 7
    }
}

extension PropReader {
    /// `datePicker` の `format`・`locale`。`format` が無ければ `nil`（`"YYYY-MM-DD"` で出す）。読めなければ報告して `nil`。
    /// `locale` が読めなければ報告して `en`。
    func dateFormat() -> JsonUIDateFormat? {
        let language = read("locale", "a language tag such as \"ja\" or \"en\"") { $0.stringValue.flatMap(JsonUIDateFormat.Language.of(tag:)) } ?? .en
        return read("format", "a date format such as \"M/d (E)\" (letters y, M, d and E)") {
            $0.stringValue.flatMap { JsonUIDateFormat.parse($0, language: language) }
        }
    }
}
