import Foundation

/// QR コードの升目（仕様 13 節の `qrCode`）。文字列を UTF-8 のバイトモードで符号化し（ECI は付けない）、型番は誤り訂正の段階で
/// 入る最小のもの、マスクは JIS X 0510（ISO/IEC 18004）の失点がいちばん小さいもの（同点なら番号の小さいもの）にする。
/// Kotlin の `JsonUIQRCode` と同じ升目になる（共有の表 `schema/samples/qr/codes.json`）。
public struct JsonUIQRCode: Sendable, Hashable {
    /// 型番（1〜40）。
    public let version: Int
    /// 選んだマスクの番号（0〜7）。
    let mask: Int
    private let modules: [Bool]

    /// 一辺の升目の数（`version × 4 + 17`。静かな余白は含まない）。
    public var size: Int { version * 4 + 17 }

    /// 誤り訂正の段階（復元できる割合はおよそ L 7%・M 15%・Q 25%・H 30%）。
    public enum ErrorCorrection: String, Sendable, CaseIterable {
        case low, medium, quartile, high

        /// 形式情報に入れる 2 ビット。
        var formatBits: Int {
            switch self {
            case .low: 1
            case .medium: 0
            case .quartile: 3
            case .high: 2
            }
        }

        /// 表の行（L・M・Q・H の順）。
        var row: Int {
            switch self {
            case .low: 0
            case .medium: 1
            case .quartile: 2
            case .high: 3
            }
        }
    }

    fileprivate init(version: Int, mask: Int, modules: [Bool]) {
        self.version = version
        self.mask = mask
        self.modules = modules
    }

    /// 升目 (`x`, `y`)（左上が 0, 0）が黒か。範囲の外は白。
    public func isDark(x: Int, y: Int) -> Bool {
        x >= 0 && x < size && y >= 0 && y < size && modules[y * size + x]
    }

    /// 描く枠の中での升目の置き方（画素）。`module` は 1 升の一辺、`x`・`y` は左上。
    public struct Layout: Sendable, Hashable {
        public var module: Double
        public var x: Double
        public var y: Double
    }

    /// 幅 `width`・高さ `height`（画素）の枠に一辺 `modules` 升を描くときの置き方（Kotlin の `JsonUIQRCode.layout` と同じ。
    /// 共有の表 `schema/samples/qr/codes.json` の `layout`）。1 升は短い辺を `modules` で割って切り捨てた整数の画素
    /// （升目の間に細い線が出ないように）。それが 0 になる小さな枠だけ端数にする。余りは半分ずつ空け、左上は画素に切り捨てる。
    public static func layout(width: Double, height: Double, modules: Int) -> Layout {
        // 大きさの無い枠・NaN・無限大は何も描かない置き方にする（Kotlin と同じ）。
        guard width.isFinite, height.isFinite, width > 0, height > 0 else { return Layout(module: 0, x: 0, y: 0) }
        let n = Double(max(modules, 1))
        let side = min(width, height)
        let whole = (side / n).rounded(.down)
        let module = whole >= 1 ? whole : side / n
        // 端数の升では余りが丸めの誤差でわずかに負になりうるので、左上は 0 より左にしない。
        return Layout(
            module: module, x: max(0, ((width - module * n) / 2).rounded(.down)), y: max(0, ((height - module * n) / 2).rounded(.down))
        )
    }

    /// `text` を `errorCorrection` で符号化する。型番 40 にも入らなければ `nil`。
    static func encode(_ text: String, errorCorrection: ErrorCorrection) -> JsonUIQRCode? {
        QRBuilder.encode(Array(text.utf8), errorCorrection)
    }

    /// `byteCount` バイトが入る最小の型番。入らなければ `nil`。
    static func version(byteCount: Int, errorCorrection: ErrorCorrection) -> Int? {
        // 先に上限で切る（大きな数でビット数の計算があふれないように）。
        guard byteCount >= 0, byteCount <= maxBytes(errorCorrection) else { return nil }
        return (1...40).first { QRBuilder.dataBits(byteCount, $0) <= QRBuilder.dataCodewords($0, errorCorrection) * 8 }
    }
}

extension JsonUIQRCode {
    /// `errorCorrection` で入るバイト数の上限（型番 40。モード 4 ビットと文字数 16 ビットの 20 ビットを引いて切り捨て）。
    static func maxBytes(_ errorCorrection: ErrorCorrection) -> Int { QRBuilder.dataCodewords(40, errorCorrection) - 3 }
}

/// 符号化の手順（Kotlin の `QRBuilder` と同じ）。
private struct QRBuilder {
    let version: Int
    let ecl: JsonUIQRCode.ErrorCorrection
    let size: Int
    var modules: [Bool]
    var function: [Bool]

    init(version: Int, ecl: JsonUIQRCode.ErrorCorrection) {
        self.version = version
        self.ecl = ecl
        size = version * 4 + 17
        modules = Array(repeating: false, count: size * size)
        function = Array(repeating: false, count: size * size)
    }

    mutating func setFunction(_ x: Int, _ y: Int, _ dark: Bool) {
        modules[y * size + x] = dark
        function[y * size + x] = true
    }

    mutating func build(_ data: [Int]) -> JsonUIQRCode {
        drawFunctionPatterns()
        drawCodewords(interleave(data))
        var best = 0
        var bestPenalty = Int.max
        for mask in 0..<8 {
            applyMask(mask)
            drawFormatBits(mask)
            let score = penalty()
            if score < bestPenalty {
                best = mask
                bestPenalty = score
            }
            applyMask(mask)
        }
        applyMask(best)
        drawFormatBits(best)
        return JsonUIQRCode(version: version, mask: best, modules: modules)
    }

    mutating func drawFunctionPatterns() {
        for i in 0..<size {
            setFunction(6, i, i % 2 == 0)
            setFunction(i, 6, i % 2 == 0)
        }
        drawFinder(3, 3)
        drawFinder(size - 4, 3)
        drawFinder(3, size - 4)
        let positions = alignmentPositions()
        let n = positions.count
        for i in 0..<n {
            for j in 0..<n {
                if (i == 0 && j == 0) || (i == 0 && j == n - 1) || (i == n - 1 && j == 0) { continue }
                drawAlignment(positions[i], positions[j])
            }
        }
        drawFormatBits(0)
        drawVersion()
    }

    mutating func drawFinder(_ x: Int, _ y: Int) {
        for dy in -4...4 {
            for dx in -4...4 {
                let dist = max(abs(dx), abs(dy))
                let xx = x + dx
                let yy = y + dy
                if xx >= 0 && xx < size && yy >= 0 && yy < size { setFunction(xx, yy, dist != 2 && dist != 4) }
            }
        }
    }

    mutating func drawAlignment(_ x: Int, _ y: Int) {
        for dy in -2...2 {
            for dx in -2...2 { setFunction(x + dx, y + dy, max(abs(dx), abs(dy)) != 1) }
        }
    }

    func alignmentPositions() -> [Int] {
        if version == 1 { return [] }
        let n = version / 7 + 2
        let step = (version * 8 + n * 3 + 5) / (n * 4 - 4) * 2
        var result = Array(repeating: 0, count: n)
        result[0] = 6
        var pos = size - 7
        for i in stride(from: n - 1, through: 1, by: -1) {
            result[i] = pos
            pos -= step
        }
        return result
    }

    mutating func drawFormatBits(_ mask: Int) {
        let data = ecl.formatBits << 3 | mask
        var rem = data
        for _ in 0..<10 { rem = (rem << 1) ^ ((rem >> 9) * 0x537) }
        let bits = (data << 10 | rem) ^ 0x5412
        func bit(_ i: Int) -> Bool { (bits >> i) & 1 != 0 }
        for i in 0...5 { setFunction(8, i, bit(i)) }
        setFunction(8, 7, bit(6))
        setFunction(8, 8, bit(7))
        setFunction(7, 8, bit(8))
        for i in 9..<15 { setFunction(14 - i, 8, bit(i)) }
        for i in 0..<8 { setFunction(size - 1 - i, 8, bit(i)) }
        for i in 8..<15 { setFunction(8, size - 15 + i, bit(i)) }
        setFunction(8, size - 8, true)
    }

    mutating func drawVersion() {
        guard version >= 7 else { return }
        var rem = version
        for _ in 0..<12 { rem = (rem << 1) ^ ((rem >> 11) * 0x1F25) }
        let bits = version << 12 | rem
        for i in 0..<18 {
            let dark = (bits >> i) & 1 != 0
            let a = size - 11 + i % 3
            let b = i / 3
            setFunction(a, b, dark)
            setFunction(b, a, dark)
        }
    }

    /// データの符号語を誤り訂正のブロックに分け、訂正の符号語を足して交互に並べる。
    func interleave(_ data: [Int]) -> [Int] {
        let blocks = Self.numBlocks[ecl.row][version]
        let eccLength = Self.eccPerBlock[ecl.row][version]
        let raw = Self.rawModules(version) / 8
        let shortBlocks = blocks - raw % blocks
        let shortLength = raw / blocks
        let divisor = Self.divisor(eccLength)
        var all: [[Int]] = []
        var k = 0
        for i in 0..<blocks {
            let length = shortLength - eccLength + (i < shortBlocks ? 0 : 1)
            let block = Array(data[k..<(k + length)])
            k += length
            let ecc = Self.remainder(block, divisor)
            // 短いブロックは、長いブロックと添字をそろえるために 1 つ空けておく（並べるときに飛ばす）。
            all.append(i < shortBlocks ? block + [0] + ecc : block + ecc)
        }
        var result: [Int] = []
        result.reserveCapacity(raw)
        for i in 0..<all[0].count {
            for j in 0..<all.count where i != shortLength - eccLength || j >= shortBlocks {
                result.append(all[j][i])
            }
        }
        return result
    }

    mutating func drawCodewords(_ data: [Int]) {
        var i = 0
        var right = size - 1
        while right >= 1 {
            if right == 6 { right = 5 }
            for vert in 0..<size {
                for j in 0...1 {
                    let x = right - j
                    let upward = (right + 1) & 2 == 0
                    let y = upward ? size - 1 - vert : vert
                    if !function[y * size + x] && i < data.count * 8 {
                        modules[y * size + x] = (data[i >> 3] >> (7 - (i & 7))) & 1 != 0
                        i += 1
                    }
                }
            }
            right -= 2
        }
    }

    mutating func applyMask(_ mask: Int) {
        for y in 0..<size {
            for x in 0..<size {
                let invert: Bool
                switch mask {
                case 0: invert = (x + y) % 2 == 0
                case 1: invert = y % 2 == 0
                case 2: invert = x % 3 == 0
                case 3: invert = (x + y) % 3 == 0
                case 4: invert = (x / 3 + y / 2) % 2 == 0
                case 5: invert = x * y % 2 + x * y % 3 == 0
                case 6: invert = (x * y % 2 + x * y % 3) % 2 == 0
                default: invert = ((x + y) % 2 + x * y % 3) % 2 == 0
                }
                let index = y * size + x
                if invert && !function[index] { modules[index].toggle() }
            }
        }
    }

    /// マスクを選ぶための失点（N1 = 3・N2 = 3・N3 = 40・N4 = 10）。
    func penalty() -> Int {
        var result = 0
        for line in 0..<2 {
            for a in 0..<size {
                var runColor = false
                var run = 0
                var history = Array(repeating: 0, count: 7)
                for b in 0..<size {
                    let dark = line == 0 ? modules[a * size + b] : modules[b * size + a]
                    if dark == runColor {
                        run += 1
                        if run == 5 { result += 3 } else if run > 5 { result += 1 }
                    } else {
                        addHistory(run, &history)
                        if !runColor { result += countFinderLike(history) * 40 }
                        runColor = dark
                        run = 1
                    }
                }
                if runColor {
                    addHistory(run, &history)
                    run = 0
                }
                addHistory(run + size, &history)
                result += countFinderLike(history) * 40
            }
        }
        for y in 0..<(size - 1) {
            for x in 0..<(size - 1) {
                let c = modules[y * size + x]
                if c == modules[y * size + x + 1] && c == modules[(y + 1) * size + x] && c == modules[(y + 1) * size + x + 1] { result += 3 }
            }
        }
        let dark = modules.reduce(0) { $0 + ($1 ? 1 : 0) }
        let total = size * size
        let k = (abs(dark * 20 - total * 10) + total - 1) / total - 1
        return result + k * 10
    }

    func addHistory(_ length: Int, _ history: inout [Int]) {
        // 行の始まりの前は、白の余白が続いているとみなす。
        let l = history[0] == 0 ? length + size : length
        history.removeLast()
        history.insert(l, at: 0)
    }

    func countFinderLike(_ h: [Int]) -> Int {
        let n = h[1]
        let core = n > 0 && h[2] == n && h[3] == n * 3 && h[4] == n && h[5] == n
        return (core && h[0] >= n * 4 && h[6] >= n ? 1 : 0) + (core && h[6] >= n * 4 && h[0] >= n ? 1 : 0)
    }

    static func encode(_ bytes: [UInt8], _ ecl: JsonUIQRCode.ErrorCorrection) -> JsonUIQRCode? {
        guard let version = JsonUIQRCode.version(byteCount: bytes.count, errorCorrection: ecl) else { return nil }
        let capacity = dataCodewords(version, ecl) * 8
        var bits: [Bool] = []
        bits.reserveCapacity(capacity)
        func append(_ value: Int, _ count: Int) {
            for i in stride(from: count - 1, through: 0, by: -1) { bits.append((value >> i) & 1 != 0) }
        }
        append(0x4, 4)
        append(bytes.count, countBits(version))
        for b in bytes { append(Int(b), 8) }
        append(0, min(4, capacity - bits.count))
        append(0, (8 - bits.count % 8) % 8)
        var pad = 0xEC
        while bits.count < capacity {
            append(pad, 8)
            pad ^= 0xEC ^ 0x11
        }
        let data = (0..<(bits.count / 8)).map { i in (0..<8).reduce(0) { $0 << 1 | (bits[i * 8 + $1] ? 1 : 0) } }
        var builder = QRBuilder(version: version, ecl: ecl)
        return builder.build(data)
    }

    static func countBits(_ version: Int) -> Int { version <= 9 ? 8 : 16 }

    static func dataBits(_ byteCount: Int, _ version: Int) -> Int { 4 + countBits(version) + byteCount * 8 }

    static func dataCodewords(_ version: Int, _ ecl: JsonUIQRCode.ErrorCorrection) -> Int {
        rawModules(version) / 8 - eccPerBlock[ecl.row][version] * numBlocks[ecl.row][version]
    }

    /// 機能の模様を除いた、データと訂正に使える升目の数。
    static func rawModules(_ version: Int) -> Int {
        var result = (16 * version + 128) * version + 64
        if version >= 2 {
            let n = version / 7 + 2
            result -= (25 * n - 10) * n - 55
            if version >= 7 { result -= 36 }
        }
        return result
    }

    /// GF(2^8)（既約多項式 0x11D）の掛け算。
    static func multiply(_ x: Int, _ y: Int) -> Int {
        var z = 0
        for i in stride(from: 7, through: 0, by: -1) {
            z = (z << 1) ^ ((z >> 7) * 0x11D)
            z ^= ((y >> i) & 1) * x
        }
        return z
    }

    static func divisor(_ degree: Int) -> [Int] {
        var result = Array(repeating: 0, count: degree)
        result[degree - 1] = 1
        var root = 1
        for _ in 0..<degree {
            for j in 0..<degree {
                result[j] = multiply(result[j], root)
                if j + 1 < degree { result[j] ^= result[j + 1] }
            }
            root = multiply(root, 0x02)
        }
        return result
    }

    static func remainder(_ data: [Int], _ divisor: [Int]) -> [Int] {
        var result = Array(repeating: 0, count: divisor.count)
        for b in data {
            let factor = b ^ result[0]
            result.removeFirst()
            result.append(0)
            for i in 0..<result.count { result[i] ^= multiply(divisor[i], factor) }
        }
        return result
    }

    // 型番ごとの 1 ブロックの訂正の符号語の数とブロックの数（JIS X 0510 の表 9。添字 0 は使わない）。行は L・M・Q・H。
    static let eccPerBlock: [[Int]] = [
        [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28,
         28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
        [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26,
         26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
        [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30,
         28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
        [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28,
         30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    ]
    static let numBlocks: [[Int]] = [
        [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8,
         8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
        [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16,
         17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
        [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20,
         23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
        [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25,
         25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
    ]
}

extension JsonUIComponent {
    /// QR コード（13 節）。`value` が空なら何も描かない。升目は ``code``（空・長すぎるときは `nil`）。
    public struct QRCode: Sendable, Hashable {
        /// 符号化する文字列（UTF-8。正規化しない）。
        public var value: String
        /// 誤り訂正の段階。既定は `medium`。
        public var errorCorrection: JsonUIQRCode.ErrorCorrection
        /// 黒の升目の色。`nil` なら黒（`#000000`）。白の升目は塗らない（背景が見える）。
        public var color: JsonUIColor?

        public init(value: String, errorCorrection: JsonUIQRCode.ErrorCorrection = .medium, color: JsonUIColor? = nil) {
            self.value = value
            self.errorCorrection = errorCorrection
            self.color = color
        }

        /// 升目。同じ値と段階なら作り直さない（直近のものを覚える）。
        public var code: JsonUIQRCode? { QRCodeCache.shared.code(value, errorCorrection) }

        /// 大きさを書かないときの一辺（pt / dp）。
        public static let defaultSize: Double = 160
    }
}

extension PropReader {
    /// `qrCode` の `props`。`value` は文字（数値・bool は文字にする）、`errorCorrection` は `low` / `medium` / `quartile` / `high`（既定
    /// `medium`）、`color` は色。`value` が UTF-8 でその段階の上限を超えるときは、`value` の場所に報告する（何も描かない）。
    func qrCode() -> JsonUIComponent.QRCode {
        let value = text("value")
        let level = choice("errorCorrection", JsonUIQRCode.ErrorCorrection.allCases) ?? .medium
        if JsonUIQRCode.version(byteCount: value.utf8.count, errorCorrection: level) == nil {
            report?(JsonUIIssue(
                .invalidProp, at: "\(location).value",
                "too long for a QR code at errorCorrection \(level.rawValue) (at most \(JsonUIQRCode.maxBytes(level)) bytes in UTF-8)"
            ))
        }
        return JsonUIComponent.QRCode(value: value, errorCorrection: level, color: color("color"))
    }
}

/// 作った升目を、しばらく使っていないものから捨てて `limit` 件まで覚える（描き直すたびに符号化し直さない。Kotlin と同じ）。
// 不変条件: `entries`・`order` は `lock` を持っている間だけ読み書きする（描画とテストのスレッドから呼ばれうる）。
final class QRCodeCache: @unchecked Sendable {
    static let shared = QRCodeCache()
    private struct Key: Hashable {
        let value: String
        let level: JsonUIQRCode.ErrorCorrection
    }
    private let limit: Int
    private let lock = NSLock()
    private var entries: [Key: JsonUIQRCode] = [:]
    /// 使った順（先頭がいちばん前に使ったもの）。
    private var order: [Key] = []

    init(limit: Int = 32) {
        self.limit = limit
    }

    /// 覚えている件数。
    var count: Int { lock.withLock { entries.count } }

    /// 覚えているか（使った順は変えない）。
    func contains(_ value: String, _ level: JsonUIQRCode.ErrorCorrection) -> Bool {
        lock.withLock { entries[Key(value: value, level: level)] != nil }
    }

    func code(_ value: String, _ level: JsonUIQRCode.ErrorCorrection) -> JsonUIQRCode? {
        if value.isEmpty { return nil }
        let key = Key(value: value, level: level)
        let hit: JsonUIQRCode? = lock.withLock {
            guard let hit = entries[key] else { return nil }
            touch(key)
            return hit
        }
        if let hit { return hit }
        guard let code = JsonUIQRCode.encode(value, errorCorrection: level) else { return nil }
        lock.withLock {
            entries[key] = code
            touch(key)
            while order.count > limit { entries[order.removeFirst()] = nil }
        }
        return code
    }

    /// `key` を使った順の末尾へ移す（`lock` の中で呼ぶ。32 件なので線形でよい）。
    private func touch(_ key: Key) {
        if let index = order.firstIndex(of: key) { order.remove(at: index) }
        order.append(key)
    }
}
