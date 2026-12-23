/// `matches(text, pattern)` の正規表現。
///
/// プラットフォームの正規表現（ICU・java.util.regex）は `\d` が全角数字に当たるかなど細部が違い、
/// 書き方によっては時間が指数的に伸びる（サーバの JSON は信用できない入力）。そこで、決まった小さな文法を
/// コードポイントの並びに対して自前で解釈する。照合は状態の集合を進める方式（Thompson / Pike VM）で、
/// 時間は「文字列の長さ × 命令の数」に比例する。文法と上限は `docs/spec/schema-v1.md` の 5.6 節。
struct JsonUIPattern: Sendable {
    /// パターンの長さ（コードポイント）の上限。
    static let maxPatternLength = 1000
    /// 組み立てた命令の数の上限。
    static let maxProgramSize = 2000
    /// `{n,m}` の数の上限。
    static let maxRepeat = 1000
    /// 1 回の式の評価の中の照合の仕事量（`(文字列のコードポイント数 + 1) × 命令の数` の合計）の上限。
    static let maxWork = 2_000_000

    struct SyntaxError: Error, Sendable {
        let message: String
    }

    /// コードポイントの範囲の和。`negated` なら補集合。
    ///
    /// 範囲は並べて重なり・隣り合うものをまとめておき、照合では二分探索で引く（大きいクラスでも 1 文字の照合を軽く保つ）。
    struct CharSet: Sendable, Hashable {
        let ranges: [ClosedRange<UInt32>]
        let negated: Bool

        init(ranges: [ClosedRange<UInt32>], negated: Bool = false) {
            var merged: [ClosedRange<UInt32>] = []
            for r in ranges.sorted(by: { $0.lowerBound < $1.lowerBound }) {
                if let last = merged.last, r.lowerBound <= last.upperBound + 1 {
                    merged[merged.count - 1] = last.lowerBound ... Swift.max(last.upperBound, r.upperBound)
                } else {
                    merged.append(r)
                }
            }
            self.ranges = merged
            self.negated = negated
        }

        func contains(_ c: UInt32) -> Bool {
            var lo = 0
            var hi = ranges.count
            while lo < hi {
                let mid = (lo + hi) / 2
                if ranges[mid].upperBound < c {
                    lo = mid + 1
                } else {
                    hi = mid
                }
            }
            let found = lo < ranges.count && ranges[lo].lowerBound <= c
            return found != negated
        }
    }

    enum Instruction: Sendable, Hashable {
        case char(CharSet)
        case split(Int, Int)
        case jump(Int)
        case match
    }

    let program: [Instruction]

    /// これより長いパターン（コードポイント）は、組み立てと照合を大きいスタックのスレッドで行う（#449）。
    static let shallowLength = 64

    /// パターンを解釈します。文法の誤り・上限を超えたら `SyntaxError`。
    init(_ pattern: String) throws {
        let scalars = pattern.unicodeScalars.map(\.value)
        guard scalars.count <= Self.maxPatternLength else {
            throw SyntaxError(message: "pattern is longer than \(Self.maxPatternLength) code points")
        }
        var parser = PatternParser(scalars)
        let node = try parser.parseWhole()
        guard Self.size(node) <= Self.maxProgramSize - 1 else {
            throw SyntaxError(message: "pattern is too complex (more than \(Self.maxProgramSize) instructions)")
        }
        var out: [Instruction] = []
        Self.emit(node, into: &out)
        out.append(.match)
        program = out
    }

    /// 文字列全体がパターンに当たるか。仕事量が `budget` を超えるなら `nil`。超えなければ `budget` から引く。
    func matches(_ text: String, budget: inout Int) -> Bool? {
        let input = text.unicodeScalars.map(\.value)
        let (work, overflow) = (input.count + 1).multipliedReportingOverflow(by: program.count)
        guard !overflow, work <= budget else { return nil }
        budget -= work
        var marks = [Int](repeating: 0, count: program.count)
        var generation = 1
        var current: [Int] = []
        add(0, to: &current, marks: &marks, generation: generation)
        for c in input {
            generation += 1
            var next: [Int] = []
            for pc in current {
                if case let .char(set) = program[pc], set.contains(c) {
                    add(pc + 1, to: &next, marks: &marks, generation: generation)
                }
            }
            current = next
            if current.isEmpty { return false }
        }
        return current.contains { program[$0] == .match }
    }

    /// `pc` から空の遷移でたどれる命令を、文字を読む命令と `match` だけ `list` に足す。
    private func add(_ start: Int, to list: inout [Int], marks: inout [Int], generation: Int) {
        var stack = [start]
        while let pc = stack.popLast() {
            if marks[pc] == generation { continue }
            marks[pc] = generation
            switch program[pc] {
            case let .jump(to):
                stack.append(to)
            case let .split(a, b):
                // 優先順位は結果に影響しない（当たるかどうかだけを見る）。
                stack.append(b)
                stack.append(a)
            case .char, .match:
                list.append(pc)
            }
        }
    }

    // MARK: - 組み立て

    indirect enum Node: Sendable {
        case set(CharSet)
        case concat([Node])
        case alternation([Node])
        /// `max` が `nil` なら上限なし。
        case repeating(Node, min: Int, max: Int?)
    }

    /// 組み立てたときの命令の数。大きくなりすぎたら `Int.max` で止める。
    static func size(_ node: Node) -> Int {
        func add(_ a: Int, _ b: Int) -> Int {
            let (r, o) = a.addingReportingOverflow(b)
            return o ? Int.max : r
        }
        func mul(_ a: Int, _ b: Int) -> Int {
            let (r, o) = a.multipliedReportingOverflow(by: b)
            return o ? Int.max : r
        }
        switch node {
        case .set:
            return 1
        case let .concat(items):
            return items.reduce(0) { add($0, size($1)) }
        case let .alternation(items):
            return add(items.reduce(0) { add($0, size($1)) }, mul(items.count - 1, 2))
        case let .repeating(body, min, max):
            let s = size(body)
            // 必ず繰り返す回数は、本体が 0 命令（`()` など）でも 1 回を 1 と数える（組み立ては本体を回数だけたどるので、
            // 空の本体の繰り返しを重ねても上限に当たるように。仕様 5.6 節）。
            let required = mul(min, Swift.max(s, 1))
            if let max {
                return add(required, mul(max - min, add(s, 1)))
            }
            return add(required, add(s, 2))
        }
    }

    static func emit(_ node: Node, into out: inout [Instruction]) {
        switch node {
        case let .set(set):
            out.append(.char(set))
        case let .concat(items):
            for item in items { emit(item, into: &out) }
        case let .alternation(items):
            // split(a, 次) a jump(終わり) split(b, 次) b jump(終わり) … 最後
            var jumps: [Int] = []
            for (i, item) in items.enumerated() {
                if i == items.count - 1 {
                    emit(item, into: &out)
                } else {
                    let split = out.count
                    out.append(.split(0, 0))
                    emit(item, into: &out)
                    jumps.append(out.count)
                    out.append(.jump(0))
                    out[split] = .split(split + 1, out.count)
                }
            }
            for j in jumps { out[j] = .jump(out.count) }
        case let .repeating(body, min, max):
            for _ in 0 ..< min { emit(body, into: &out) }
            if let max {
                // split(本体, 終わり) 本体 split(本体, 終わり) 本体 …
                var splits: [Int] = []
                for _ in 0 ..< (max - min) {
                    splits.append(out.count)
                    out.append(.split(0, 0))
                    emit(body, into: &out)
                }
                for s in splits { out[s] = .split(s + 1, out.count) }
            } else {
                // L: split(本体, 終わり) 本体 jump(L)
                let loop = out.count
                out.append(.split(0, 0))
                emit(body, into: &out)
                out.append(.jump(loop))
                out[loop] = .split(loop + 1, out.count)
            }
        }
    }
}

/// パターンの構文解析。文法は 5.6 節。
struct PatternParser {
    typealias Node = JsonUIPattern.Node
    typealias CharSet = JsonUIPattern.CharSet

    private let s: [UInt32]
    private var i = 0
    private var end: Int
    private var depth = 0

    /// 括弧の入れ子の上限（パターンの長さの上限より小さいので、実際には長さで止まる。再帰の深さを抑える）。
    static let maxDepth = 100

    init(_ scalars: [UInt32]) {
        s = scalars
        end = scalars.count
    }

    private static let digits: [ClosedRange<UInt32>] = [0x30 ... 0x39]
    private static let word: [ClosedRange<UInt32>] = [0x30 ... 0x39, 0x41 ... 0x5A, 0x5F ... 0x5F, 0x61 ... 0x7A]
    private static let space: [ClosedRange<UInt32>] = [
        0x09 ... 0x0D, 0x20 ... 0x20, 0x85 ... 0x85, 0xA0 ... 0xA0, 0x1680 ... 0x1680, 0x2000 ... 0x200A,
        0x2028 ... 0x2029, 0x202F ... 0x202F, 0x205F ... 0x205F, 0x3000 ... 0x3000,
    ]

    /// 範囲の補集合（0〜U+10FFFF の中で）。
    static func complement(_ ranges: [ClosedRange<UInt32>]) -> [ClosedRange<UInt32>] {
        var out: [ClosedRange<UInt32>] = []
        var next: UInt32 = 0
        for r in ranges.sorted(by: { $0.lowerBound < $1.lowerBound }) {
            if r.lowerBound > next { out.append(next ... r.lowerBound - 1) }
            if r.upperBound >= next { next = r.upperBound + 1 }
        }
        if next <= 0x10FFFF { out.append(next ... 0x10FFFF) }
        return out
    }

    /// `\` の後に書ける、そのままの文字。
    private static let escapable: Set<UInt32> = Set("\\.[](){}*+?|^$-/".unicodeScalars.map(\.value))

    private func error(_ message: String) -> JsonUIPattern.SyntaxError {
        JsonUIPattern.SyntaxError(message: "\(message) at \(i)")
    }

    private var atEnd: Bool { i >= end }
    private func peek() -> UInt32? { i < end ? s[i] : nil }

    mutating func parseWhole() throws -> Node {
        // 先頭の `^` と末尾の `$` は書いてもよい（いつも全体に当てるので意味はない）。
        if i < end, s[i] == ch("^") { i += 1 }
        if end > i, s[end - 1] == ch("$") {
            var backslashes = 0
            var k = end - 2
            while k >= i, s[k] == ch("\\") {
                backslashes += 1
                k -= 1
            }
            if backslashes % 2 == 0 { end -= 1 }
        }
        let node = try parseAlternation()
        if !atEnd { throw error("unexpected ')'") }
        return node
    }

    private func ch(_ c: Unicode.Scalar) -> UInt32 { c.value }

    private mutating func parseAlternation() throws -> Node {
        var items = [try parseConcat()]
        while peek() == ch("|") {
            i += 1
            items.append(try parseConcat())
        }
        return items.count == 1 ? items[0] : .alternation(items)
    }

    private mutating func parseConcat() throws -> Node {
        var items: [Node] = []
        while let c = peek(), c != ch("|"), c != ch(")") {
            var atom = try parseAtom()
            while let q = try parseQuantifier() {
                atom = .repeating(atom, min: q.min, max: q.max)
            }
            items.append(atom)
        }
        return items.count == 1 ? items[0] : .concat(items)
    }

    private mutating func parseQuantifier() throws -> (min: Int, max: Int?)? {
        guard let c = peek() else { return nil }
        switch c {
        case ch("*"): i += 1; return (0, nil)
        case ch("+"): i += 1; return (1, nil)
        case ch("?"): i += 1; return (0, 1)
        case ch("{"):
            i += 1
            guard let lo = parseNumber() else { throw error("expected a number after '{'") }
            var hi: Int? = lo
            if peek() == ch(",") {
                i += 1
                hi = peek() == ch("}") ? nil : parseNumber()
                if hi == nil, peek() != ch("}") { throw error("expected a number or '}'") }
            }
            guard peek() == ch("}") else { throw error("expected '}'") }
            i += 1
            if lo > JsonUIPattern.maxRepeat || (hi ?? 0) > JsonUIPattern.maxRepeat {
                throw error("{n,m} must be at most \(JsonUIPattern.maxRepeat)")
            }
            if let hi, hi < lo { throw error("{n,m} with m < n") }
            return (lo, hi)
        default:
            return nil
        }
    }

    /// 10 進の数（`maxRepeat` まで）。数字が無ければ `nil`。上限を超えたら `maxRepeat + 1` にして後で断る。
    private mutating func parseNumber() -> Int? {
        var value = 0
        var any = false
        while let c = peek(), c >= 0x30, c <= 0x39 {
            any = true
            value = Swift.min(value * 10 + Int(c - 0x30), JsonUIPattern.maxRepeat + 1)
            i += 1
        }
        return any ? value : nil
    }

    private mutating func parseAtom() throws -> Node {
        guard let c = peek() else { throw error("unexpected end") }
        switch c {
        case ch("("):
            i += 1
            if i + 1 < end, s[i] == ch("?"), s[i + 1] == ch(":") { i += 2 }
            depth += 1
            if depth > Self.maxDepth { throw error("groups are nested too deeply") }
            let inner = try parseAlternation()
            depth -= 1
            guard peek() == ch(")") else { throw error("expected ')'") }
            i += 1
            return inner
        case ch("["):
            i += 1
            return .set(try parseClass())
        case ch("."):
            i += 1
            return .set(CharSet(ranges: [], negated: true))
        case ch("\\"):
            i += 1
            return .set(try parseEscape().set)
        case ch("*"), ch("+"), ch("?"), ch("{"):
            throw error("nothing to repeat")
        case ch("]"), ch("}"), ch("^"), ch("$"):
            throw error("'\(Unicode.Scalar(c).map(String.init) ?? "")' must be escaped")
        default:
            i += 1
            return .set(CharSet(ranges: [c ... c]))
        }
    }

    /// `\` の後を読む。`single` は 1 文字のとき（クラスの範囲の端に使える）。
    private mutating func parseEscape() throws -> (set: CharSet, single: UInt32?) {
        guard let c = peek() else { throw error("'\\' at end") }
        i += 1
        switch c {
        case ch("d"): return (CharSet(ranges: Self.digits), nil)
        case ch("D"): return (CharSet(ranges: Self.digits, negated: true), nil)
        case ch("w"): return (CharSet(ranges: Self.word), nil)
        case ch("W"): return (CharSet(ranges: Self.word, negated: true), nil)
        case ch("s"): return (CharSet(ranges: Self.space), nil)
        case ch("S"): return (CharSet(ranges: Self.space, negated: true), nil)
        case ch("n"): return (CharSet(ranges: [0x0A ... 0x0A]), 0x0A)
        case ch("r"): return (CharSet(ranges: [0x0D ... 0x0D]), 0x0D)
        case ch("t"): return (CharSet(ranges: [0x09 ... 0x09]), 0x09)
        case ch("u"):
            guard peek() == ch("{") else { throw error("expected '{' after \\u") }
            i += 1
            var value: UInt32 = 0
            var count = 0
            while let h = peek(), let d = Self.hex(h) {
                count += 1
                if count > 6 { throw error("too many hex digits") }
                value = value * 16 + d
                i += 1
            }
            guard count > 0, peek() == ch("}") else { throw error("expected hex digits and '}'") }
            i += 1
            guard value <= 0x10FFFF, !(0xD800 ... 0xDFFF).contains(value) else {
                throw error("not a Unicode scalar value")
            }
            return (CharSet(ranges: [value ... value]), value)
        default:
            guard Self.escapable.contains(c) else { throw error("unknown escape") }
            return (CharSet(ranges: [c ... c]), c)
        }
    }

    private static func hex(_ c: UInt32) -> UInt32? {
        switch c {
        case 0x30 ... 0x39: c - 0x30
        case 0x41 ... 0x46: c - 0x41 + 10
        case 0x61 ... 0x66: c - 0x61 + 10
        default: nil
        }
    }

    /// `[` の後から `]` までを読む。
    private mutating func parseClass() throws -> CharSet {
        var negated = false
        if peek() == ch("^") {
            negated = true
            i += 1
        }
        var ranges: [ClosedRange<UInt32>] = []
        var first = true
        while true {
            guard let c = peek() else { throw error("expected ']'") }
            if c == ch("]") {
                if first { throw error("empty class") }
                i += 1
                break
            }
            let start = try parseClassItem(first: first)
            first = false
            // `a-z`。`-` が最後（`]` の直前）ならそのままの文字。
            if peek() == ch("-"), i + 1 < end, s[i + 1] != ch("]") {
                i += 1
                guard let lo = start.single else { throw error("a range must start with one character") }
                let stop = try parseClassItem(first: false)
                guard let hi = stop.single else { throw error("a range must end with one character") }
                guard lo <= hi else { throw error("range out of order") }
                ranges.append(lo ... hi)
            } else {
                ranges.append(contentsOf: start.set.negated ? Self.complement(start.set.ranges) : start.set.ranges)
            }
        }
        return CharSet(ranges: ranges, negated: negated)
    }

    private mutating func parseClassItem(first: Bool) throws -> (set: CharSet, single: UInt32?) {
        guard let c = peek() else { throw error("expected ']'") }
        switch c {
        case ch("\\"):
            i += 1
            return try parseEscape()
        case ch("["):
            throw error("'[' in a class must be escaped")
        case ch("-") where !first:
            // 先頭・末尾以外の、範囲にならない `-`（`a--`、`\d-z` など）は書き間違いとして断る。
            if i + 1 < end, s[i + 1] == ch("]") {
                i += 1
                return (CharSet(ranges: [c ... c]), c)
            }
            throw error("'-' must be escaped here")
        default:
            i += 1
            return (CharSet(ranges: [c ... c]), c)
        }
    }
}
