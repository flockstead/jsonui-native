import Foundation

/// 数値・金額を整形する組み込み関数（仕様 5.4 節の `formatNumber`・`formatCurrency`）。
///
/// OS の整形器（`NumberFormatter`）を使わず、決まった書き方で出す。端末のロケールや ICU の版で、空白の種類・記号の
/// 位置が変わらないように。書き方は `ja`・`en` の形（3 桁ごとに `,`、小数点は `.`、負の数は先頭に `-`）。
///
/// 丸めは、数値の最短の 10 進表記（`JsonNumberFormat.canonical` と同じ桁）を四捨五入する（0 から遠い方へ）。
/// `1.005` は 2 進では 1.00499… だが、書いた桁どおり `1.01` になる。丸めて 0 になった値には `-` を付けない。
/// 引数の数・型が合わないときは、ほかの関数と同じく報告なしで `null`。
enum JsonUINumberFormat {
    /// 小数の桁数の上限。
    static let maxFraction = 20

    /// 通貨の記号と小数の桁数。ここに無い ISO 4217 のコードは、コードと空白を前に付け、小数 2 桁で出す。
    static let currencies: [String: (symbol: String, fraction: Int)] = [
        "JPY": ("¥", 0),
        "USD": ("$", 2),
        "EUR": ("€", 2),
        "GBP": ("£", 2),
        "KRW": ("₩", 0),
        "CNY": ("CN¥", 2),
    ]

    static let table: [String: @Sendable ([JsonValue]) -> JsonValue] = [
        "formatNumber": formatNumber,
        "formatCurrency": formatCurrency,
    ]

    /// `formatNumber(x)`・`formatNumber(x, 小数の桁数)`。
    static func formatNumber(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 1 || args.count == 2, case let .number(x) = args[0], x.isFinite else { return .null }
        var fraction: Int?
        if args.count == 2 {
            guard let f = digitsCount(args[1]) else { return .null }
            fraction = f
        }
        let (negative, body) = format(x, fraction: fraction)
        return .string((negative ? "-" : "") + body)
    }

    /// `formatCurrency(x, 通貨のコード)`。コードは ASCII の大文字 3 文字（ISO 4217）。
    static func formatCurrency(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, case let .number(x) = args[0], x.isFinite, case let .string(code) = args[1],
              isCurrencyCode(code) else { return .null }
        let known = currencies[code]
        let (negative, body) = format(x, fraction: known?.fraction ?? 2)
        let prefix = known.map(\.symbol) ?? code + " "
        return .string((negative ? "-" : "") + prefix + body)
    }

    /// 0〜`maxFraction` の整数の数値なら、その数。
    private static func digitsCount(_ v: JsonValue) -> Int? {
        guard case let .number(n) = v, n.rounded(.towardZero) == n, n >= 0, n <= Double(maxFraction) else { return nil }
        return Int(n)
    }

    private static func isCurrencyCode(_ s: String) -> Bool {
        let bytes = Array(s.utf8)
        return bytes.count == 3 && bytes.allSatisfy { (0x41 ... 0x5A).contains($0) }
    }

    /// 符号と、符号を除いた整形した文字。`fraction` が `nil` なら、最短の表記の桁をそのまま出す。
    static func format(_ x: Double, fraction: Int?) -> (negative: Bool, body: String) {
        let (negative, digits, point) = decimal(JsonNumberFormat.canonical(x))
        // 整数部と小数部の数字（ASCII の 0〜9 を 0〜9 の数で持つ）。
        var whole: [Int]
        var frac: [Int]
        if point <= 0 {
            whole = [0]
            frac = Array(repeating: 0, count: -point) + digits
        } else if point >= digits.count {
            whole = digits + Array(repeating: 0, count: point - digits.count)
            frac = []
        } else {
            whole = Array(digits[..<point])
            frac = Array(digits[point...])
        }
        if let f = fraction {
            if frac.count > f {
                let up = frac[f] >= 5
                frac = Array(frac[..<f])
                if up { increment(&whole, &frac) }
            } else {
                frac += Array(repeating: 0, count: f - frac.count)
            }
        }
        while whole.count > 1, whole[0] == 0 { whole.removeFirst() }
        let zero = whole.allSatisfy { $0 == 0 } && frac.allSatisfy { $0 == 0 }
        var out = ""
        for (i, d) in whole.enumerated() {
            if i > 0, (whole.count - i) % 3 == 0 { out += "," }
            out += String(d)
        }
        if !frac.isEmpty { out += "." + frac.map(String.init).joined() }
        return (negative && !zero, out)
    }

    /// 末尾の桁に 1 を足す（繰り上がりは整数部の頭まで）。
    private static func increment(_ whole: inout [Int], _ frac: inout [Int]) {
        var i = frac.count - 1
        while i >= 0 {
            if frac[i] < 9 {
                frac[i] += 1
                return
            }
            frac[i] = 0
            i -= 1
        }
        var j = whole.count - 1
        while j >= 0 {
            if whole[j] < 9 {
                whole[j] += 1
                return
            }
            whole[j] = 0
            j -= 1
        }
        whole.insert(1, at: 0)
    }

    /// `canonical` の文字（`-1.5`・`0.000001`・`1e+21`・`1.5e-7`）を、符号・数字の並び・小数点の位置
    /// （数字の並びの頭から数えた位置）にする。
    static func decimal(_ s: String) -> (negative: Bool, digits: [Int], point: Int) {
        var chars = Array(s.utf8)
        var negative = false
        if chars.first == 0x2D {
            negative = true
            chars.removeFirst()
        }
        var exponent = 0
        if let e = chars.firstIndex(of: 0x65) {
            exponent = Int(String(decoding: chars[(e + 1)...], as: UTF8.self).replacingOccurrences(of: "+", with: "")) ?? 0
            chars = Array(chars[..<e])
        }
        var digits: [Int] = []
        var point: Int?
        for c in chars {
            if c == 0x2E {
                point = digits.count
            } else {
                digits.append(Int(c) - 0x30)
            }
        }
        return (negative, digits, (point ?? digits.count) + exponent)
    }
}
