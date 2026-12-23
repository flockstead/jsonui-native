import Foundation

/// 日付と時刻を整形する組み込み関数（仕様 5.4 節の `formatDate`）。
///
/// `formatDate(値, 書式)`・`formatDate(値, 書式, 言語)`・`formatDate(値, 書式, 言語, 時差)`。
/// 端末のロケール・暦・タイムゾーンの表は使わない（同じ JSON と state なら iOS と Android で同じ文字列になるように）。
/// 時差は `Z`・`UTC`・`±HH:MM` の決まった値だけで、夏時間の表は持たない。
/// 引数の数・型が合わない・読めない値は、ほかの関数と同じく報告なしで `null`。
enum JsonUIDateFunctions {
    static let table: [String: @Sendable ([JsonValue]) -> JsonValue] = [
        "formatDate": formatDate,
    ]

    static func formatDate(_ args: [JsonValue]) -> JsonValue {
        guard (2...4).contains(args.count), case let .string(text) = args[0], case let .string(pattern) = args[1],
              var moment = Moment(parsing: text) else { return .null }
        var language = JsonUIDateFormat.Language.en
        if args.count >= 3 {
            switch args[2] {
            case .null: break
            // 対応していない言語は `en`（`datePicker` の `locale` と同じ読み方。関数なので報告はしない）。
            case let .string(tag): language = JsonUIDateFormat.Language.of(tag: tag) ?? .en
            default: return .null
            }
        }
        if args.count == 4 {
            switch args[3] {
            case .null: break
            case let .string(zone):
                guard let offset = offsetMinutes(zone), let shifted = moment.shifted(to: offset) else { return .null }
                moment = shifted
            default: return .null
            }
        }
        guard let format = JsonUIDateFormat.parse(pattern, language: language, allowsTime: true) else { return .null }
        return .string(format.format(moment.date, hour: moment.minutes / 60, minute: moment.minutes % 60, second: moment.second))
    }

    /// `Z`・`UTC`・`±HH:MM`（時は 00〜23、分は 00〜59）の時差を分で。ほかは `nil`。
    static func offsetMinutes(_ zone: String) -> Int? {
        let s = Array(zone.unicodeScalars)
        if s == ["Z"] || s == ["U", "T", "C"] { return 0 }
        guard s.count == 6, s[0] == "+" || s[0] == "-", s[3] == ":",
              let h = digits(s, 1, 2), let m = digits(s, 4, 2), h <= 23, m <= 59 else { return nil }
        return (s[0] == "-" ? -1 : 1) * (h * 60 + m)
    }

    /// `s[from..<from+count]` が ASCII の数字だけなら、その数。
    static func digits(_ s: [Unicode.Scalar], _ from: Int, _ count: Int) -> Int? {
        guard from + count <= s.count else { return nil }
        var n = 0
        for i in from..<(from + count) {
            let v = s[i].value
            guard v >= 0x30, v <= 0x39 else { return nil }
            n = n * 10 + Int(v - 0x30)
        }
        return n
    }

    /// 読んだ日時。`offset` は値に書いてあった時差（分。日付だけ・時差の無い日時は `nil`）。
    struct Moment {
        var date: JsonUIDate
        /// その日の 0 時からの分（0〜1439）。
        var minutes: Int
        var second: Int
        var offset: Int?
        /// 小数の秒の上 3 桁（ミリ秒。書式には出さず、`timestamp` だけが使う）。
        var millisecond = 0

        /// `YYYY-MM-DD`、または `YYYY-MM-DDTHH:mm`（`:ss`・`.` と 1〜9 桁の小数の秒・`Z` か `±HH:MM` を続けてよい）。
        init?(parsing text: String) {
            let s = Array(text.unicodeScalars)
            guard s.count >= 10, let date = JsonUIDate(parsing: String(String.UnicodeScalarView(s[0..<10]))) else { return nil }
            self.date = date
            minutes = 0
            second = 0
            offset = nil
            if s.count == 10 { return }
            guard s.count >= 16, s[10] == "T", s[13] == ":",
                  let h = JsonUIDateFunctions.digits(s, 11, 2), let m = JsonUIDateFunctions.digits(s, 14, 2), h <= 23, m <= 59 else { return nil }
            minutes = h * 60 + m
            var i = 16
            if i < s.count, s[i] == ":" {
                guard let sec = JsonUIDateFunctions.digits(s, i + 1, 2), sec <= 59 else { return nil }
                second = sec
                i += 3
                if i < s.count, s[i] == "." {
                    // 小数の秒は、上 3 桁をミリ秒として持つ（4 桁目からは切り捨てる）。
                    var j = i + 1
                    while j < s.count, (0x30...0x39).contains(s[j].value) { j += 1 }
                    guard (1...9).contains(j - i - 1) else { return nil }
                    var ms = 0
                    for k in 0..<3 {
                        ms = ms * 10 + (i + 1 + k < j ? Int(s[i + 1 + k].value) - 0x30 : 0)
                    }
                    millisecond = ms
                    i = j
                }
            }
            if i == s.count { return }
            guard let zone = JsonUIDateFunctions.offsetMinutes(String(String.UnicodeScalarView(s[i...]))),
                  s[i] != "U" else { return nil }
            offset = zone
        }

        /// 時差 `target`（分）の時刻にする。値に時差が無ければそのまま。暦の外（年が 1〜9999 の外）に出たら `nil`。
        func shifted(to target: Int) -> Moment? {
            guard let offset else { return self }
            let total = JsonUIDateFunctions.days(date) * 1440 + minutes - offset + target
            let day = total >= 0 ? total / 1440 : -((-total + 1439) / 1440)
            guard let shifted = JsonUIDateFunctions.date(days: day) else { return nil }
            var moment = Moment(date: shifted, minutes: total - day * 1440, second: second, offset: target)
            moment.millisecond = millisecond
            return moment
        }

        init(date: JsonUIDate, minutes: Int, second: Int, offset: Int?) {
            self.date = date
            self.minutes = minutes
            self.second = second
            self.offset = offset
        }
    }

    /// 1970-01-01 からの日数（先発グレゴリオ暦。H. Hinnant の days_from_civil）。
    static func days(_ date: JsonUIDate) -> Int {
        let y = date.month <= 2 ? date.year - 1 : date.year
        // 年は 0〜9999 なので、400 年の区切りは負にならない。
        let era = y / 400
        let yoe = y - era * 400
        let mp = date.month > 2 ? date.month - 3 : date.month + 9
        let doy = (153 * mp + 2) / 5 + date.day - 1
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        return era * 146_097 + doe - 719_468
    }

    /// `days` の逆。年が 1〜9999 の外なら `nil`。
    static func date(days: Int) -> JsonUIDate? {
        let z = days + 719_468
        guard z >= 0 else { return nil }
        let era = z / 146_097
        let doe = z - era * 146_097
        let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
        let mp = (5 * doy + 2) / 153
        let day = doy - (153 * mp + 2) / 5 + 1
        let month = mp < 10 ? mp + 3 : mp - 9
        let year = yoe + era * 400 + (month <= 2 ? 1 : 0)
        return JsonUIDate(year: year, month: month, day: day)
    }
}
