import Foundation

/// アプリの型の `Date` が読む ISO 8601（RFC 3339）の日時の文字列を読む小さなパーサ。
///
/// Foundation の書式（OS・Linux で受ける形が違う）に頼らず、Kotlin の `kotlin.time.Instant.parse` と同じ形を受ける。
/// - 日付は `YYYY-MM-DD`。年は符号なしなら 4 桁ちょうど、`-` なら 4 桁以上、`+` なら 5 桁以上（どちらも 9 桁まで）。
///   月ごとの日数・うるう年（先発グレゴリオ暦）を確かめる。
/// - 日付と時刻の区切りは `T`（小文字の `t` も受ける。Kotlin・RFC 3339 と同じ）。
/// - 時刻は `HH:MM:SS`（秒は省けない。時は 0〜23、分・秒は 0〜59。うるう秒の 60 は断る）。秒の小数は `.` と 1〜9 桁。
/// - 時差は `Z`（`z`）か `±HH`・`±HH:MM`・`±HH:MM:SS`（2 桁ずつ。大きさは 18:00 まで）。時差は省けない。
enum JsonUIDateParsing {
    /// 読めなければ `nil`。
    static func parse(_ text: String) -> Date? {
        var reader = Reader(Array(text.utf8))
        guard let (seconds, nanos) = reader.instant(), reader.isAtEnd else { return nil }
        return Date(timeIntervalSince1970: Double(seconds) + Double(nanos) / 1_000_000_000)
    }

    private struct Reader {
        let bytes: [UInt8]
        var index = 0

        init(_ bytes: [UInt8]) { self.bytes = bytes }

        var isAtEnd: Bool { index >= bytes.count }

        /// 基準日（1970-01-01T00:00:00Z）からの秒と、秒の小数（ナノ秒）。
        mutating func instant() -> (Int64, Int64)? {
            guard let year = year(), take("-"), let month = digits(2), take("-"), let day = digits(2),
                  (1...12).contains(month), day >= 1, day <= Self.daysIn(month: month, year: year),
                  take("T") || take("t"),
                  let hour = digits(2), take(":"), let minute = digits(2), take(":"), let second = digits(2),
                  hour < 24, minute < 60, second < 60
            else { return nil }
            var nanos: Int64 = 0
            if take(".") {
                var count = 0
                while !isAtEnd, let d = Self.digit(bytes[index]) {
                    guard count < 9 else { return nil }
                    nanos = nanos * 10 + Int64(d)
                    count += 1
                    index += 1
                }
                guard count >= 1 else { return nil }
                for _ in count..<9 { nanos *= 10 }
            }
            guard let offset = offset() else { return nil }
            let days = Self.daysFromCivil(year: year, month: month, day: day)
            let seconds = days * 86_400 + hour * 3_600 + minute * 60 + second - offset
            return (seconds, nanos)
        }

        /// 年。符号なしは 4 桁ちょうど、`-` は 4〜9 桁、`+` は 5〜9 桁。
        private mutating func year() -> Int64? {
            var sign: Int64 = 1
            var minimum = 4
            var maximum = 4
            if take("-") {
                sign = -1
                maximum = 9
            } else if take("+") {
                minimum = 5
                maximum = 9
            }
            let start = index
            var value: Int64 = 0
            while !isAtEnd, let d = Self.digit(bytes[index]) {
                guard index - start < maximum else { return nil }
                value = value * 10 + Int64(d)
                index += 1
            }
            guard index - start >= minimum else { return nil }
            return sign * value
        }

        /// 時差の秒（東が正）。
        private mutating func offset() -> Int64? {
            if take("Z") || take("z") { return 0 }
            let sign: Int64
            if take("+") {
                sign = 1
            } else if take("-") {
                sign = -1
            } else {
                return nil
            }
            guard let hours = digits(2) else { return nil }
            var minutes: Int64 = 0
            var seconds: Int64 = 0
            if take(":") {
                guard let m = digits(2), m < 60 else { return nil }
                minutes = m
                if take(":") {
                    guard let s = digits(2), s < 60 else { return nil }
                    seconds = s
                }
            }
            let total = hours * 3_600 + minutes * 60 + seconds
            guard total <= 18 * 3_600 else { return nil }
            return sign * total
        }

        /// ちょうど `count` 桁の数字。
        private mutating func digits(_ count: Int) -> Int64? {
            guard index + count <= bytes.count else { return nil }
            var value: Int64 = 0
            for i in index..<(index + count) {
                guard let d = Self.digit(bytes[i]) else { return nil }
                value = value * 10 + Int64(d)
            }
            index += count
            return value
        }

        private mutating func take(_ character: Unicode.Scalar) -> Bool {
            guard !isAtEnd, bytes[index] == UInt8(character.value) else { return false }
            index += 1
            return true
        }

        /// ASCII の数字だけ（全角の数字などは断る）。
        private static func digit(_ byte: UInt8) -> Int? {
            (0x30...0x39).contains(byte) ? Int(byte - 0x30) : nil
        }

        private static func daysIn(month: Int64, year: Int64) -> Int64 {
            switch month {
            case 2: return (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 ? 29 : 28
            case 4, 6, 9, 11: return 30
            default: return 31
            }
        }

        /// 先発グレゴリオ暦の日付から、1970-01-01 からの日数（H. Hinnant の days_from_civil）。
        private static func daysFromCivil(year: Int64, month: Int64, day: Int64) -> Int64 {
            let y = month <= 2 ? year - 1 : year
            let era = (y >= 0 ? y : y - 399) / 400
            let yoe = y - era * 400
            let mp = (month + 9) % 12
            let doy = (153 * mp + 2) / 5 + day - 1
            let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
            return era * 146_097 + doe - 719_468
        }
    }
}
