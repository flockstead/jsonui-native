import Foundation

/// 時刻の差を扱う組み込み関数（仕様 5.4 節の「時刻の差」）: `timestamp`・`durationParts`・`formatDuration`・`relativeTime`。
///
/// 時刻はエポック（1970-01-01T00:00:00Z）からのミリ秒の数値。今の時刻は関数の中で読まず、引数で渡す（`env.now` など）。
/// 同じ引数なら iOS と Android で同じ結果になる。引数の数・型が合わない・読めない値は、報告なしで `null`。
enum JsonUITimeFunctions {
    static let table: [String: @Sendable ([JsonValue]) -> JsonValue] = [
        "timestamp": timestamp,
        "durationParts": durationParts,
        "formatDuration": formatDuration,
        "relativeTime": relativeTime,
    ]

    /// 扱う時刻の絶対値の上限（ミリ秒）。0001 年〜9999 年がこの中に収まる。これより大きい数は読めない。
    static let maxMillis: Double = 1e15

    /// `timestamp(値)`: 時差の付いた日時の文字列（`formatDate` と同じ形。`Z` か `±HH:MM` が要る）をミリ秒に。数値はそのまま。
    static func timestamp(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 1, let ms = millis(args[0]) else { return .null }
        return .number(ms)
    }

    /// 数値（有限で絶対値が `maxMillis` 以下）か、時差の付いた日時の文字列。日付だけ・時差の無い日時は、いつか決まらないので `nil`。
    static func millis(_ v: JsonValue) -> Double? {
        switch v {
        case let .number(n): return n.isFinite && abs(n) <= maxMillis ? n : nil
        case let .string(s):
            guard let m = JsonUIDateFunctions.Moment(parsing: s), let offset = m.offset else { return nil }
            let minutes = JsonUIDateFunctions.days(m.date) * 1440 + m.minutes - offset
            return Double(minutes) * 60_000 + Double(m.second * 1000 + m.millisecond)
        default: return nil
        }
    }

    /// 差（ミリ秒）を秒に。負は 0、小数の秒は切り捨てる。
    private static func seconds(_ v: JsonValue) -> Int? {
        guard case let .number(n) = v, n.isFinite, abs(n) <= maxMillis * 2 else { return nil }
        return n <= 0 ? 0 : Int((n / 1000).rounded(.down))
    }

    /// `durationParts(差)` → `{days, hours, minutes, seconds}`（時は 0〜23、分・秒は 0〜59）。
    static func durationParts(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 1, let t = seconds(args[0]) else { return .null }
        return .object([
            "days": .number(Double(t / 86400)),
            "hours": .number(Double(t / 3600 % 24)),
            "minutes": .number(Double(t / 60 % 60)),
            "seconds": .number(Double(t % 60)),
        ])
    }

    /// 書式の字と、その単位の秒の数。大きい順。
    private static let units: [(letter: Unicode.Scalar, size: Int, maxCount: Int)] = [("d", 86400, 1), ("H", 3600, 2), ("m", 60, 2), ("s", 1, 2)]

    private enum Piece {
        case literal(String)
        case unit(index: Int, count: Int)
    }

    /// `formatDuration(差, 書式)`: `d`（日）・`H`/`HH`（時）・`m`/`mm`（分）・`s`/`ss`（秒）と `'…'`。
    /// 各単位は、書式にあるそれより大きい単位で割った余り（大きい単位が無ければ全部。`'mm:ss'` で 90 分は `90:00`）。
    static func formatDuration(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, let t = seconds(args[0]), case let .string(pattern) = args[1], let pieces = parse(pattern) else { return .null }
        var present = Set<Int>()
        for case let .unit(index, _) in pieces { present.insert(index) }
        var out = ""
        for piece in pieces {
            switch piece {
            case let .literal(s): out += s
            case let .unit(index, count):
                let size = units[index].size
                var value = t / size
                // 書式にある、すぐ上の単位で割った余りにする。
                if let larger = (0..<index).reversed().first(where: { present.contains($0) }) {
                    value %= units[larger].size / size
                }
                let s = String(value)
                out += String(repeating: "0", count: max(0, count - s.count)) + s
            }
        }
        return .string(out)
    }

    /// 書式を読む。使えない英字・数、閉じていない `'`、空の文字列は `nil`（`formatDate` と同じ引用の規則）。
    private static func parse(_ pattern: String) -> [Piece]? {
        let s = Array(pattern.unicodeScalars)
        guard !s.isEmpty else { return nil }
        var pieces: [Piece] = []
        var i = 0
        while i < s.count {
            let c = s[i]
            if c == "'" {
                if i + 1 < s.count, s[i + 1] == "'" {
                    pieces.append(.literal("'"))
                    i += 2
                    continue
                }
                i += 1
                var text = String.UnicodeScalarView()
                var closed = false
                while i < s.count {
                    if s[i] == "'" {
                        if i + 1 < s.count, s[i + 1] == "'" {
                            text.append("'")
                            i += 2
                            continue
                        }
                        closed = true
                        i += 1
                        break
                    }
                    text.append(s[i])
                    i += 1
                }
                guard closed else { return nil }
                pieces.append(.literal(String(text)))
                continue
            }
            guard (0x41...0x5A).contains(c.value) || (0x61...0x7A).contains(c.value) else {
                pieces.append(.literal(String(c)))
                i += 1
                continue
            }
            var count = 1
            while i + count < s.count, s[i + count] == c { count += 1 }
            guard let index = units.firstIndex(where: { $0.letter == c }), count <= units[index].maxCount else { return nil }
            pieces.append(.unit(index: index, count: count))
            i += count
        }
        return pieces
    }

    /// `relativeTime(時刻, 今, 言語?)`: `時刻` が `今` からどれだけ前・後か（「3分前」「in 2 hours」）。
    static func relativeTime(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2 || args.count == 3, let time = millis(args[0]), let now = millis(args[1]) else { return .null }
        var language = JsonUIDateFormat.Language.en
        if args.count == 3 {
            switch args[2] {
            case .null: break
            case let .string(tag): language = JsonUIDateFormat.Language.of(tag: tag) ?? .en
            default: return .null
            }
        }
        let diff = time - now
        let future = diff > 0
        let t = Int((abs(diff) / 1000).rounded(.down))
        if t < 60 {
            switch language {
            case .ja: return .string(future ? "まもなく" : "たった今")
            case .en: return .string(future ? "in a moment" : "just now")
            }
        }
        let days = t / 86400
        let (n, ja, en): (Int, String, String) =
            if t < 3600 { (t / 60, "分", "minute") }
            else if t < 86400 { (t / 3600, "時間", "hour") }
            else if days < 30 { (days, "日", "day") }
            else if days < 365 { (days / 30, "か月", "month") }
            else { (days / 365, "年", "year") }
        switch language {
        case .ja: return .string("\(n)\(ja)\(future ? "後" : "前")")
        case .en:
            let unit = n == 1 ? en : en + "s"
            return .string(future ? "in \(n) \(unit)" : "\(n) \(unit) ago")
        }
    }
}
