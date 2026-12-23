import Foundation

/// 1 次元のバーコードの線（仕様 13 節の `barcode`）。今は Code 128 だけ。値は ASCII の表示できる文字（U+0020〜U+007E）を
/// 1〜`maxLength` 文字。符号の組は B から始め、数字が続く所だけ C にする（決め方は共有の表 `schema/samples/barcode/code128.json`）。
/// Kotlin の `JsonUIBarcode` と同じ線になる。
public struct JsonUIBarcode: Sendable, Hashable {
    /// 開始・中身・検査の値（終了は含まない）。
    let symbols: [Int]
    private let modules: [Bool]

    /// 横に並ぶ升の数（終了の線まで。前後の余白は含まない）。
    public var size: Int { modules.count }

    /// 左から `x` 番目（0 から）の升が黒か。範囲の外は白。
    public func isDark(x: Int) -> Bool { modules.indices.contains(x) && modules[x] }

    /// バーコードの種類。
    public enum Format: String, Sendable, CaseIterable {
        case code128
    }

    /// 描く枠の中での線の置き方（画素）。`module` は 1 升の幅、`x` は左端。
    public struct Layout: Sendable, Hashable {
        public var module: Double
        public var x: Double
    }

    /// 符号にできる文字の数の上限。
    static let maxLength = 80

    /// 幅 `width`（画素）に `modules` 升を並べるときの置き方（Kotlin の `JsonUIBarcode.layout` と同じ。共有の表の `layout`）。
    /// 1 升は幅を `modules` で割って切り捨てた整数の画素（線の間に細い隙間が出ないように）。それが 0 になる狭い枠だけ端数。
    /// 余りは半分ずつ空け、左端は画素に切り捨てる。
    public static func layout(width: Double, modules: Int) -> Layout {
        // 幅の無い枠・NaN・無限大は何も描かない置き方にする（Kotlin と同じ）。
        guard width.isFinite, width > 0 else { return Layout(module: 0, x: 0) }
        let n = Double(max(modules, 1))
        let whole = (width / n).rounded(.down)
        let module = whole >= 1 ? whole : width / n
        // 端数の升では余りが丸めの誤差でわずかに負になりうるので、左端は 0 より左にしない。
        return Layout(module: module, x: max(0, ((width - module * n) / 2).rounded(.down)))
    }

    /// `text` を `format` で符号にする。符号にできなければ `nil`。
    static func encode(_ text: String, format: Format) -> JsonUIBarcode? {
        switch format {
        case .code128: code128(text)
        }
    }

    private static func code128(_ text: String) -> JsonUIBarcode? {
        // UTF-16 で数える（ASCII だけなら文字の数と同じ。ASCII でない値はここで断る）。
        let units = Array(text.utf16)
        guard !units.isEmpty, units.count <= maxLength, units.allSatisfy({ (32...126).contains($0) }) else { return nil }
        let (start, values) = code128Body(units.map { Int($0) })
        var sum = start
        for (i, v) in values.enumerated() { sum += v * (i + 1) }
        let sequence = [start] + values + [sum % 103]
        var bits: [Bool] = []
        var dark = true
        for width in sequence.flatMap({ code128Patterns[$0] }) + code128Stop {
            bits.append(contentsOf: repeatElement(dark, count: width))
            dark.toggle()
        }
        return JsonUIBarcode(symbols: sequence, modules: bits)
    }

    /// 開始の値と、中身の値の列（Kotlin の `code128Body` と同じ手順）。`s` は ASCII の符号の値。
    private static func code128Body(_ s: [Int]) -> (Int, [Int]) {
        var out: [Int] = []
        var start: Int?
        var inC = false
        func use(_ c: Bool) {
            if start == nil {
                start = c ? startC : startB
            } else if c != inC {
                out.append(c ? codeC : codeB)
            }
            inC = c
        }
        func isDigit(_ u: Int) -> Bool { (48...57).contains(u) }
        var i = 0
        while i < s.count {
            var n = 0
            while i + n < s.count, isDigit(s[i + n]) { n += 1 }
            let atStart = i == 0
            let atEnd = i + n == s.count
            let useC = (n >= 4 && (atStart || atEnd)) || n >= 6 || (atStart && atEnd && n >= 2 && n % 2 == 0)
            if useC {
                if n % 2 == 1, !atStart {
                    // 途中・末尾の奇数けた: 1 けた目を B で書いてから C にする。
                    use(false)
                    out.append(s[i] - 32)
                    i += 1
                    n -= 1
                }
                // 先頭の奇数けたは、偶数ぶんを C で書き、残りの 1 けたは次の回に B で書く。
                use(true)
                for _ in 0..<(n / 2) {
                    out.append((s[i] - 48) * 10 + (s[i + 1] - 48))
                    i += 2
                }
                continue
            }
            use(false)
            out.append(s[i] - 32)
            i += 1
        }
        // 不変条件: s は空でないので、ループの 1 回目で start が決まる。
        return (start ?? startB, out)
    }

    private static let startB = 104
    private static let startC = 105
    private static let codeB = 100
    private static let codeC = 99
    private static let code128Stop = [2, 3, 3, 1, 1, 1, 2]

    /// 値 0〜105 の線と隙間の幅（黒から始めて 6 本。どれも合計 11 升）。
    private static let code128Patterns: [[Int]] = (
        "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 "
            + "123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 "
            + "232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 "
            + "313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 "
            + "111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 "
            + "111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 "
            + "114311 411113 411311 113141 114131 311141 411131 211412 211214 211232"
    ).split(separator: " ").map { $0.compactMap { $0.wholeNumberValue } }
}

extension JsonUIComponent {
    /// 1 次元のバーコード（13 節）。`value` が空なら何も描かない。線は `code`（空・符号にできないときは `nil`）。
    public struct Barcode: Sendable, Hashable {
        /// 符号にする文字列。
        public var value: String
        /// バーコードの種類。既定は `code128`。
        public var format: JsonUIBarcode.Format
        /// 線の色。`nil` なら黒（`#000000`）。隙間は塗らない（背景が見える）。
        public var color: JsonUIColor?

        public init(value: String, format: JsonUIBarcode.Format = .code128, color: JsonUIColor? = nil) {
            self.value = value
            self.format = format
            self.color = color
        }

        /// 線。符号にするのは軽い（80 文字まで）ので覚えない。
        public var code: JsonUIBarcode? { value.isEmpty ? nil : JsonUIBarcode.encode(value, format: format) }

        /// 大きさを書かないときの幅と高さ（pt / dp）。
        public static let defaultWidth: Double = 240
        public static let defaultHeight: Double = 80
    }
}

extension PropReader {
    /// `barcode` の `props`。`value` は文字（数値・bool は文字にする）、`format` は `code128`（既定）、`color` は色。`value` が空でなく
    /// 符号にできないときは、`value` の場所に報告する（何も描かない）。
    func barcode() -> JsonUIComponent.Barcode {
        let value = text("value")
        let format = choice("format", JsonUIBarcode.Format.allCases) ?? .code128
        if !value.isEmpty, JsonUIBarcode.encode(value, format: format) == nil {
            report?(JsonUIIssue(
                .invalidProp, at: "\(location).value",
                "cannot be a \(format.rawValue) barcode (1 to \(JsonUIBarcode.maxLength) printable ASCII characters, U+0020 to U+007E)"
            ))
        }
        return JsonUIComponent.Barcode(value: value, format: format, color: color("color"))
    }
}
