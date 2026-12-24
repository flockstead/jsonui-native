/// `markdown` の 1 つのかたまり（仕様 13.7 節）。Kotlin の `SduiMarkdownBlock` と同じ。
public indirect enum SduiMarkdownBlock: Sendable, Hashable {
    /// 段落。行の区切りはそのまま改行として描く。
    case paragraph([SduiTextSpan])
    /// 見出し。`level` は 1〜6。
    case heading(level: Int, spans: [SduiTextSpan])
    /// 箇条書き。`ordered` なら番号付きで、最初の番号は `start`。`items` は項目ごとの部分の並び。
    case listBlock(ordered: Bool, start: Int64, items: [[SduiTextSpan]])
    /// コードのかたまり。`text` はそのまま（装飾しない）。`language` は囲みの後ろの最初の語（無ければ `nil`）。
    case code(text: String, language: String?)
    /// 区切り線。
    case divider
    /// 画像（`html` だけが作る。仕様 13.7.1 節）。
    case image(SduiMarkdownImage)
    /// 表（`html` だけが作る。仕様 13.7.1 節）。
    case table(SduiMarkdownTable)
    /// 字下げしたかたまり（`html` だけが作る。箇条書きの中・引用など）。`level` は段（1 から）。`block` は字下げを含まない。
    case indented(level: Int, block: SduiMarkdownBlock)

    /// 1 段の字下げ（pt / dp。Kotlin では `Indented.WIDTH`）。
    public static let indentWidth: Double = 20

    /// 箇条書きの `index` 番目（0 から）の項目の印（`•`・`3.`）。箇条書きでなければ空文字（Kotlin では `ListBlock.marker`）。
    public func marker(_ index: Int) -> String {
        guard case let .listBlock(ordered, start, _) = self else { return "" }
        return ordered ? "\(start + Int64(index))." : "•"
    }
}

/// `html` の中の表（仕様 13.7.1 節）。Kotlin の `SduiMarkdownBlock.Table` と同じ。
public struct SduiMarkdownTable: Sendable, Hashable {
    /// マス。
    public struct Cell: Sendable, Hashable {
        /// 行・列の番号（0 から）と、またぐ数（1 以上）。
        public var row: Int
        public var column: Int
        public var rowSpan: Int
        public var columnSpan: Int
        /// 見出し（`th`）か。
        public var header: Bool
        /// 横の揃え（書いていなければ `nil`。ノードの `textAlign` に従う）。
        public var align: SduiAlignment?
        public var spans: [SduiTextSpan]

        public init(
            row: Int, column: Int, rowSpan: Int = 1, columnSpan: Int = 1, header: Bool = false, align: SduiAlignment? = nil,
            spans: [SduiTextSpan]
        ) {
            self.row = row
            self.column = column
            self.rowSpan = rowSpan
            self.columnSpan = columnSpan
            self.header = header
            self.align = align
            self.spans = spans
        }

        /// 途中で折り返すと読みにくいマスか（``SduiTableCellAppearance/keepsOneLine``）。
        public var keepsOneLine: Bool { SduiTableCellAppearance(text: spans.map(\.text).joined()).keepsOneLine }
    }

    /// 列の数（2 以上）。
    public var columnCount: Int
    public var rowCount: Int
    /// 結合を解いた置き場所を持つマス。行の順・列の順。
    public var cells: [Cell]

    public init(columnCount: Int, rowCount: Int, cells: [Cell]) {
        self.columnCount = columnCount
        self.rowCount = rowCount
        self.cells = cells
    }
}

/// `html` の中の画像（仕様 13.7.1 節）。Kotlin の `SduiMarkdownBlock.Image` と同じ。
public struct SduiMarkdownImage: Sendable, Hashable {
    /// 大きさの分からない画像の枠の幅 ÷ 高さ。
    public static let defaultAspectRatio: Double = 1.5
    /// 幅 ÷ 高さの上限（逆数が下限）。サーバの文字列だけで、画面に置けない大きさの枠を作らせない。
    public static let maxAspectRatio: Double = 20

    public var url: String
    /// 読み上げの名前。無い・空なら `nil`（飾り）。
    public var alt: String?
    /// `img` に書いた幅（無ければ `nil`）。
    public var width: Int?
    /// `img` に書いた高さ（無ければ `nil`）。
    public var height: Int?
    /// リンクの中の画像の URL（押すと `onLink`）。
    public var link: String?

    public init(url: String, alt: String? = nil, width: Int? = nil, height: Int? = nil, link: String? = nil) {
        self.url = url
        self.alt = alt
        self.width = width
        self.height = height
        self.link = link
    }

    /// 枠の幅 ÷ 高さ（1/``maxAspectRatio``〜``maxAspectRatio``）。大きさが 2 つそろっていなければ ``defaultAspectRatio``。
    public var aspectRatio: Double {
        guard let width, let height, width > 0, height > 0 else { return Self.defaultAspectRatio }
        return min(max(Double(width) / Double(height), 1 / Self.maxAspectRatio), Self.maxAspectRatio)
    }
}

/// Markdown（CommonMark の一部と、取り消し線の `~~`）を、かたまりと部分の並びにする（仕様 13.7 節）。Kotlin の `SduiMarkdown` と同じ。
///
/// 文字はコードポイント（Unicode scalar）で数える。記号はどれも ASCII なので、日本語・絵文字・結合文字は、そのまま文字として通す。
public enum SduiMarkdown {
    /// 読む長さの上限（コードポイント）。超えた分は読まずに報告する。
    static let maxLength = 20_000
    /// リンクの文字（`[` と `]` の間）の長さの上限（コードポイント）。超えたらリンクにしない。
    static let maxLinkText = 500
    /// 強調の閉じから、開きを探す深さ。
    static let maxLookback = 32
    /// 文字の大きさの指定が無いときの大きさ（仕様 13 節）。
    static let defaultFontSize = 17.0

    /// 見出しの文字の大きさ（pt / sp。`level` 1〜6）。
    static func headingFontSize(_ level: Int) -> Double {
        switch level {
        case 1: 28
        case 2: 22
        case 3: 20
        default: 17
        }
    }

    /// 見出しの文字の太さ。
    static func headingFontWeight(_ level: Int) -> Int { level <= 2 ? 700 : 600 }

    /// 見出しを描く文字の見た目（ノードの見た目に、見出しの大きさと太さを重ねる）。
    public static func headingStyle(base: SduiTextStyle, level: Int) -> SduiTextStyle {
        var style = base
        style.fontSize = headingFontSize(level)
        style.fontWeight = headingFontWeight(level)
        style.maxLines = nil
        return style
    }

    /// コードのかたまりを描く文字の見た目（等幅で、ノードの大きさより 2 小さい。下限は 1）。
    public static func codeStyle(base: SduiTextStyle) -> SduiTextStyle {
        var style = base
        style.fontFamily = .monospace
        style.fontSize = max(1, (base.fontSize ?? defaultFontSize) - 2)
        style.maxLines = nil
        return style
    }

    /// `text` を読みます。リンクの部分は `linkColor` で塗り、`link` に URL の文字列を入れる。文の中のコードは等幅で
    /// `codeBackground` を敷く。長さは呼ぶ側が `maxLength` で切る。1 つの段落・見出し・項目の部分が
    /// `SduiTextSpan.maxSpans` を超えたら、超えた所から後ろを飾らない 1 つの部分にまとめ、`onCapped` を呼ぶ。
    static func parse(
        _ text: String, linkColor: SduiColor?, codeBackground: SduiColor?, onCapped: @escaping () -> Void = {}
    ) -> [SduiMarkdownBlock] {
        let lines = scalars(text).split(separator: nl, omittingEmptySubsequences: false).map(Array.init)
        var parser = BlockParser(lines: lines, inline: Inline(linkColor: linkColor, codeBackground: codeBackground, onCapped: onCapped))
        return parser.parse()
    }

    /// `text` の `format: markdown`（仕様 13.6 節）: 文の中の記法だけを読み、かたまり（見出し・箇条書き・コードの囲み）は作らない。
    /// 改行・行頭と行末の空白は文字のまま残す。部分が `SduiTextSpan.maxSpans` を超えたら `parse` と同じくまとめて `onCapped` を呼ぶ。
    static func inline(
        _ text: String, linkColor: SduiColor?, codeBackground: SduiColor?, onCapped: @escaping () -> Void = {}
    ) -> [SduiTextSpan] {
        Inline(linkColor: linkColor, codeBackground: codeBackground, onCapped: onCapped, readsValueMarks: true).spans(scalars(text))
    }

    /// 埋め込んだ値の ASCII の記号の前に置く印（U+FFFF。Unicode の非文字で、文字としては使わない）。`inline` は、印の直後の
    /// ASCII の記号を、どこにあっても（コードの中・リンクの URL の中を含む）ただの文字として読み、印は描かない。
    static let valueMark: UInt32 = 0xFFFF

    /// `${}` で埋め込んだ値 `value` を、記法として読ませない形にする（`text` の `format: markdown`。仕様 13.6 節）。
    /// ASCII の記号の前に `valueMark` を置く。日本語・絵文字・結合文字・空白・改行はそのまま。
    static func markValue(_ value: String) -> String {
        var scalars = String.UnicodeScalarView()
        for s in value.unicodeScalars {
            // 不変条件: valueMark（U+FFFF）は代用対の範囲の外なので、Unicode.Scalar はいつも作れる。
            if isPunct(s.value), let mark = Unicode.Scalar(valueMark) { scalars.append(mark) }
            scalars.append(s)
        }
        return String(scalars)
    }

    /// 印（`valueMark` + ASCII の記号）を 1 文字と数えて、`max` コードポイントまでの前の部分（印と記号の間では切らない）。
    /// `unmarked` はその部分から印を外した文字、`cut` は切ったか。
    static func prefixCountingMarks(_ text: String, max: Int) -> (text: String, unmarked: String, cut: Bool) {
        let cps = Array(text.unicodeScalars)
        var kept = String.UnicodeScalarView()
        var unmarked = String.UnicodeScalarView()
        var count = 0
        var k = 0
        while k < cps.count, count < max {
            if cps[k].value == valueMark, k + 1 < cps.count, isPunct(cps[k + 1].value) {
                kept.append(cps[k])
                k += 1
            }
            kept.append(cps[k])
            unmarked.append(cps[k])
            k += 1
            count += 1
        }
        return (String(kept), String(unmarked), k < cps.count)
    }

    /// CRLF と CR を LF にそろえたコードポイントの並び。
    private static func scalars(_ text: String) -> [UInt32] {
        var scalars: [UInt32] = []
        scalars.reserveCapacity(text.unicodeScalars.count)
        var previousCR = false
        for s in text.unicodeScalars {
            // CRLF と CR は LF にそろえる。
            if s.value == 0x0D {
                scalars.append(nl)
                previousCR = true
                continue
            }
            if s.value == nl, previousCR {
                previousCR = false
                continue
            }
            previousCR = false
            scalars.append(s.value)
        }
        return scalars
    }

    // MARK: - かたまり

    private struct Fence {
        let char: UInt32
        let length: Int
        let indent: Int
        let language: String?
    }

    private struct Item {
        let kind: UInt32
        let ordered: Bool
        let start: Int64
        let content: [UInt32]
    }

    private struct BlockParser {
        let lines: [[UInt32]]
        let inline: Inline
        var out: [SduiMarkdownBlock] = []
        var i = 0

        init(lines: [[UInt32]], inline: Inline) {
            self.lines = lines
            self.inline = inline
        }

        mutating func parse() -> [SduiMarkdownBlock] {
            while i < lines.count {
                let line = lines[i]
                if isBlank(line) {
                    i += 1
                    continue
                }
                if let open = fence(line) {
                    code(open)
                } else if let head = heading(line) {
                    out.append(.heading(level: head.level, spans: inline.spans(head.content)))
                    i += 1
                } else if isBreak(line) {
                    out.append(.divider)
                    i += 1
                } else if let first = item(line) {
                    list(first)
                } else {
                    paragraph()
                }
            }
            return out
        }

        private mutating func paragraph() {
            var buf: [UInt32] = []
            var first = true
            while i < lines.count, !isBlank(lines[i]), first || !interrupts(lines[i]) {
                if !first { buf.append(nl) }
                buf += trim(lines[i])
                first = false
                i += 1
            }
            out.append(.paragraph(inline.spans(buf)))
        }

        private mutating func list(_ first: Item) {
            var items: [[UInt32]] = []
            var current = first.content
            i += 1
            while i < lines.count {
                let line = lines[i]
                if isBlank(line) {
                    var k = i
                    while k < lines.count, isBlank(lines[k]) { k += 1 }
                    if k < lines.count, let after = item(lines[k]), after.kind == first.kind, !isBreak(lines[k]) {
                        i = k
                        continue
                    }
                    break
                }
                if let next = item(line), !isBreak(line) {
                    if next.kind != first.kind { break }
                    items.append(current)
                    current = next.content
                    i += 1
                    continue
                }
                if interrupts(line) { break }
                current.append(nl)
                current += trim(line)
                i += 1
            }
            items.append(current)
            out.append(.listBlock(ordered: first.ordered, start: first.start, items: items.map { inline.spans($0) }))
        }

        private mutating func code(_ open: Fence) {
            var body: [String] = []
            i += 1
            while i < lines.count {
                let line = lines[i]
                if closes(line, open) {
                    i += 1
                    break
                }
                // 開きの囲みの字下げ（3 つまで）だけ、各行の頭の空白を外す。
                var drop = 0
                while drop < open.indent, drop < line.count, line[drop] == space { drop += 1 }
                body.append(string(line[drop...]))
                i += 1
            }
            out.append(.code(text: body.joined(separator: "\n"), language: open.language))
        }

        private func interrupts(_ line: [UInt32]) -> Bool {
            fence(line) != nil || heading(line) != nil || isBreak(line) || item(line) != nil
        }
    }

    private static func indent(_ line: [UInt32]) -> Int {
        var n = 0
        while n < line.count, line[n] == space || line[n] == tab { n += 1 }
        return n
    }

    private static func fence(_ line: [UInt32]) -> Fence? {
        let ind = indent(line)
        guard ind <= 3, ind < line.count else { return nil }
        let c = line[ind]
        guard c == backtick || c == tilde else { return nil }
        var n = 0
        while ind + n < line.count, line[ind + n] == c { n += 1 }
        guard n >= 3 else { return nil }
        let info = trim(Array(line[(ind + n)...]))
        if c == backtick, info.contains(backtick) { return nil }
        let word = info.prefix { $0 != space && $0 != tab }
        return Fence(char: c, length: n, indent: ind, language: word.isEmpty ? nil : string(word))
    }

    private static func closes(_ line: [UInt32], _ open: Fence) -> Bool {
        let ind = indent(line)
        guard ind <= 3 else { return false }
        var n = 0
        while ind + n < line.count, line[ind + n] == open.char { n += 1 }
        guard n >= open.length else { return false }
        return line[(ind + n)...].allSatisfy { $0 == space || $0 == tab }
    }

    private static func heading(_ line: [UInt32]) -> (level: Int, content: [UInt32])? {
        let ind = indent(line)
        guard ind <= 3 else { return nil }
        var n = 0
        while ind + n < line.count, line[ind + n] == hash { n += 1 }
        guard (1...6).contains(n) else { return nil }
        let rest = ind + n
        if rest < line.count, line[rest] != space, line[rest] != tab { return nil }
        var content = trim(Array(line[rest...]))
        // 閉じの # の並び（前に空白があるか、それだけのもの）を外す。
        var end = content.count
        while end > 0, content[end - 1] == hash { end -= 1 }
        if end == 0 || content[end - 1] == space || content[end - 1] == tab { content = trim(Array(content[..<end])) }
        return (n, content)
    }

    private static func isBreak(_ line: [UInt32]) -> Bool {
        guard indent(line) <= 3 else { return false }
        var mark: UInt32 = 0
        var count = 0
        for c in line {
            if c == space || c == tab { continue }
            if c == dash || c == star || c == underscore, mark == 0 || mark == c {
                mark = c
                count += 1
            } else {
                return false
            }
        }
        return count >= 3
    }

    private static func item(_ line: [UInt32]) -> Item? {
        let ind = indent(line)
        guard ind <= 3, ind < line.count else { return nil }
        let c = line[ind]
        var after: Int
        let kind: UInt32
        var start: Int64 = 0
        let ordered: Bool
        if c == dash || c == star || c == plus {
            after = ind + 1
            kind = c
            ordered = false
        } else {
            var n = 0
            while ind + n < line.count, (digit0...digit9).contains(line[ind + n]), n < 10 { n += 1 }
            guard (1...9).contains(n), ind + n < line.count else { return nil }
            let d = line[ind + n]
            guard d == dot || d == parenClose else { return nil }
            for k in ind..<(ind + n) { start = start * 10 + Int64(line[k] - digit0) }
            after = ind + n + 1
            kind = d
            ordered = true
        }
        if after < line.count, line[after] != space, line[after] != tab { return nil }
        while after < line.count, line[after] == space || line[after] == tab { after += 1 }
        return Item(kind: kind, ordered: ordered, start: start, content: trim(Array(line[after...])))
    }

    // MARK: - 文の中

    /// 強調の記号の並び。
    private final class Delim {
        let char: UInt32
        let length: Int
        let canOpen: Bool
        let canClose: Bool
        /// 閉じとして使った数（使った順。内側から）。
        var closes: [Int] = []
        /// 開きとして使った数（使った順。内側から）。
        var opens: [Int] = []
        var left: Int

        init(char: UInt32, length: Int, canOpen: Bool, canClose: Bool) {
            self.char = char
            self.length = length
            self.canOpen = canOpen
            self.canClose = canClose
            left = length
        }
    }

    private indirect enum Token {
        case text([UInt32])
        case delim(Delim)
        case code(String)
        case link(url: String, children: [Token])
    }

    /// 字句を 1 つ読んだ結果。飾らない文字（`char` を `count` 個）か、トークン。
    private enum Lexeme {
        case text(UInt32, count: Int)
        case token(Token)
    }

    private struct Style: Equatable {
        var bold = 0
        var italic = 0
        var strike = 0

        func applying(_ char: UInt32, _ use: Int, _ sign: Int) -> Style {
            var s = self
            if char == tilde {
                s.strike += sign
            } else if use == 2 {
                s.bold += sign
            } else {
                s.italic += sign
            }
            return s
        }
    }

    private final class Inline {
        let linkColor: SduiColor?
        let codeBackground: SduiColor?
        /// 逆引用符の並び（両端まで続くもの）の始まりを、長さごとに前から並べたもの。閉じを探すのを二分探索にする。
        private var runs: [Int: [Int]] = [:]

        let onCapped: () -> Void
        /// 埋め込んだ値の印（`valueMark` + ASCII の記号）を読むか（`text` の `format: markdown`）。`markdown` の部品は読まない。
        let readsValueMarks: Bool

        init(linkColor: SduiColor?, codeBackground: SduiColor?, onCapped: @escaping () -> Void, readsValueMarks: Bool = false) {
            self.readsValueMarks = readsValueMarks
            self.linkColor = linkColor
            self.codeBackground = codeBackground
            self.onCapped = onCapped
        }

        /// `k` が値の印（`valueMark` + ASCII の記号）の始まりか。
        private func isMark(_ cps: [UInt32], _ k: Int, _ to: Int) -> Bool {
            readsValueMarks && cps[k] == valueMark && k + 1 < to && isPunct(cps[k + 1])
        }

        /// `from..<to` の文字から、値の印を外す（印の直後の記号だけを残す）。
        private func unmarked(_ cps: [UInt32], _ from: Int, _ to: Int) -> [UInt32] {
            var out: [UInt32] = []
            var k = from
            while k < to {
                if isMark(cps, k, to) { k += 1 }
                out.append(cps[k])
                k += 1
            }
            return out
        }

        func spans(_ cps: [UInt32]) -> [SduiTextSpan] {
            runs = backtickRuns(cps)
            let tokens = tokenize(cps, 0, cps.count, inLink: false)
            match(tokens)
            var out: [SduiTextSpan] = []
            emit(tokens, Style(), nil, &out)
            return cap(merge(out))
        }

        /// 部分が多すぎるときは、上限の 1 つ前までを残し、残りの文字を飾らない 1 つの部分にまとめる（描く手間を抑える）。
        private func cap(_ spans: [SduiTextSpan]) -> [SduiTextSpan] {
            let limit = SduiTextSpan.maxSpans
            guard spans.count > limit else { return spans }
            onCapped()
            let rest = spans[(limit - 1)...].map(\.text).joined()
            return Array(spans.prefix(limit - 1)) + [SduiTextSpan(text: rest)]
        }

        private func tokenize(_ cps: [UInt32], _ from: Int, _ to: Int, inLink: Bool) -> [Token] {
            var tokens: [Token] = []
            var buf: [UInt32] = []
            var p = from
            while p < to {
                let (lexeme, next) = lex(cps, p, from: from, to: to, inLink: inLink)
                switch lexeme {
                case let .text(char, count):
                    buf += repeatElement(char, count: count)
                case let .token(token):
                    if !buf.isEmpty {
                        tokens.append(.text(buf))
                        buf.removeAll()
                    }
                    tokens.append(token)
                }
                p = next
            }
            if !buf.isEmpty { tokens.append(.text(buf)) }
            return tokens
        }

        /// `p` から始まる字句を 1 つ読み、その結果と次の位置を返す。字句: 文字の印・`\` のエスケープ・コード・
        /// 自動リンク（`<…>`）・リンク（`[…](…)`）・強調の記号・ふつうの文字。リンクの中ではリンクを読まない。
        private func lex(_ cps: [UInt32], _ p: Int, from: Int, to: Int, inLink: Bool) -> (Lexeme, next: Int) {
            let c = cps[p]
            if isMark(cps, p, to) { return (.text(cps[p + 1], count: 1), p + 2) }
            if c == backslash, p + 1 < to, isPunct(cps[p + 1]) { return (.text(cps[p + 1], count: 1), p + 2) }
            if c == backtick {
                let n = run(cps, p, to)
                guard let close = codeClose(p + n, to, n) else { return (.text(backtick, count: n), p + n) }
                return (.token(.code(codeText(cps, p + n, close))), close + n)
            }
            if c == less, !inLink, let q = autolinkEnd(cps, p + 1, to) {
                let url = Array(cps[(p + 1)..<q])
                return (.token(.link(url: string(url), children: [.text(url)])), q + 1)
            }
            if c == bracketOpen, !inLink, let link = link(cps, p, to) {
                let children = tokenize(cps, p + 1, link.textEnd, inLink: true)
                match(children)
                return (.token(.link(url: url(cps, link.urlFrom, link.urlTo), children: children)), link.urlTo + 1)
            }
            if c == star || c == underscore || c == tilde {
                let n = run(cps, p, to)
                // `~` は 2 つ以上続いたときだけ打ち消し線の記号。
                if c == tilde, n < 2 { return (.text(c, count: 1), p + 1) }
                return (.token(.delim(delimiter(cps, p, n, from: from, to: to))), p + n)
            }
            return (.text(c, count: 1), p + 1)
        }

        /// `p` から `n` 個続く強調の記号。前後の文字から、開き・閉じになれるかを決める（前後が空白や端ならなれない。
        /// `_` は語の中では開き・閉じにならない）。
        private func delimiter(_ cps: [UInt32], _ p: Int, _ n: Int, from: Int, to: Int) -> Delim {
            let c = cps[p]
            let before: UInt32? = p > from ? cps[p - 1] : nil
            let after: UInt32? = p + n < to ? cps[p + n] : nil
            var canOpen = after.map { !isSpace($0) } ?? false
            var canClose = before.map { !isSpace($0) } ?? false
            if c == underscore {
                canOpen = canOpen && !(before.map(isAlnum) ?? false)
                canClose = canClose && !(after.map(isAlnum) ?? false)
            }
            return Delim(char: c, length: n, canOpen: canOpen, canClose: canClose)
        }

        /// 強調の開きと閉じを組にする。記号ごとの積み上げで、交差する組は作らない（間の開きは捨てる）。開きは上から
        /// `maxLookback` 個まで探す。開きと閉じのどちらかが両方になれる記号で、長さの和が 3 の倍数なら組にしない
        /// （どちらも 3 の倍数のときを除く。CommonMark の「3 の規則」）。
        private func match(_ tokens: [Token]) {
            var stacks: [UInt32: [Int]] = [:]
            for (index, token) in tokens.enumerated() {
                guard case let .delim(closer) = token else { continue }
                if closer.canClose {
                    while closer.left > 0 {
                        let own = stacks[closer.char] ?? []
                        guard let found = openerDepth(for: closer, in: own, tokens),
                              case let .delim(opener) = tokens[own[found]] else { break }
                        let top = own[found]
                        let use = used(opener, closer)
                        // 間にある開きは、もう閉じられない（組が交差しないように）。
                        var kept = Array(own[...found])
                        // 積み上げは添字の昇順なので、末尾から外すだけでよい（写し直さない）。
                        for char in Array(stacks.keys) where char != closer.char {
                            while let last = stacks[char]?.last, last > top { stacks[char]?.removeLast() }
                        }
                        opener.opens.append(use)
                        opener.left -= use
                        closer.closes.append(use)
                        closer.left -= use
                        if opener.left == 0 { kept.removeLast() }
                        stacks[closer.char] = kept
                    }
                }
                if closer.canOpen, closer.left > 0 { stacks[closer.char, default: []].append(index) }
            }
        }

        /// `closer` と組になれる開きを、積み上げ `own`（`tokens` の添字）の上から `maxLookback` 個まで探し、`own` の中の位置を返す。
        private func openerDepth(for closer: Delim, in own: [Int], _ tokens: [Token]) -> Int? {
            var depth = own.count - 1
            while depth >= 0, own.count - depth <= maxLookback {
                if case let .delim(opener) = tokens[own[depth]], pairs(opener, closer) { return depth }
                depth -= 1
            }
            return nil
        }

        /// 組にした開きと閉じで使う記号の数。`~~` は 2、`*`・`_` は両方に 2 つ以上残っていれば 2（太字）、でなければ 1（斜体）。
        private func used(_ opener: Delim, _ closer: Delim) -> Int {
            closer.char == tilde ? 2 : (opener.left >= 2 && closer.left >= 2 ? 2 : 1)
        }

        private func pairs(_ opener: Delim, _ closer: Delim) -> Bool {
            if closer.char == tilde { return opener.left >= 2 && closer.left >= 2 }
            let both = (opener.canOpen && opener.canClose) || (closer.canOpen && closer.canClose)
            return !(both && (opener.length + closer.length) % 3 == 0 && !(opener.length % 3 == 0 && closer.length % 3 == 0))
        }

        private func emit(_ tokens: [Token], _ outer: Style, _ link: String?, _ out: inout [SduiTextSpan]) {
            var style = outer
            for token in tokens {
                switch token {
                case let .text(cps): out.append(span(string(cps), style, link, code: false))
                case let .code(text): out.append(span(text, style, link, code: true))
                case let .link(url, children): emit(children, style, url, &out)
                case let .delim(d):
                    for use in d.closes { style = style.applying(d.char, use, -1) }
                    if d.left > 0 { out.append(span(string([UInt32](repeating: d.char, count: d.left)), style, link, code: false)) }
                    for use in d.opens { style = style.applying(d.char, use, 1) }
                }
            }
        }

        private func span(_ text: String, _ style: Style, _ link: String?, code: Bool) -> SduiTextSpan {
            SduiTextSpan(
                text: text,
                fontWeight: style.bold > 0 ? 700 : nil,
                color: link != nil ? linkColor : nil,
                backgroundColor: code ? codeBackground : nil,
                italic: style.italic > 0 ? true : nil,
                fontFamily: code ? .monospace : nil,
                textDecoration: style.strike > 0 ? .strikethrough : nil,
                link: link.map(JsonValue.string)
            )
        }

        /// 見た目とリンクが同じ隣り合う部分をつなぐ。空の部分は捨てる（文字はためておき、つなぐたびに写さない）。
        private func merge(_ spans: [SduiTextSpan]) -> [SduiTextSpan] {
            var out: [SduiTextSpan] = []
            var head: SduiTextSpan?
            var text = ""
            for s in spans where !s.text.isEmpty {
                if let h = head, Self.sameLook(h, s) {
                    text += s.text
                } else {
                    if var h = head {
                        h.text = text
                        out.append(h)
                    }
                    head = s
                    text = s.text
                }
            }
            if var h = head {
                h.text = text
                out.append(h)
            }
            return out
        }

        private static func sameLink(_ a: JsonValue?, _ b: JsonValue?) -> Bool {
            switch (a, b) {
            case (nil, nil): return true
            case let (a?, b?): return a.strictlyEquals(b)
            default: return false
            }
        }

        private static func sameLook(_ a: SduiTextSpan, _ b: SduiTextSpan) -> Bool {
            a.fontWeight == b.fontWeight && a.italic == b.italic && a.textDecoration == b.textDecoration && a.fontFamily == b.fontFamily
                && a.backgroundColor == b.backgroundColor && a.color == b.color && a.fontSize == b.fontSize
                // URL はコードポイントの並びで比べる（`==` は正準等価で、NFC と NFD の URL のリンクをつないでしまう。Kotlin と同じ）。
                && sameLink(a.link, b.link)
        }

        private func run(_ cps: [UInt32], _ p: Int, _ to: Int) -> Int {
            var n = 0
            while p + n < to, cps[p + n] == cps[p] { n += 1 }
            return n
        }

        /// 長さ `n` の逆引用符の並びで閉じる位置（`from` 以降で最初の、ちょうど `n` の並び）。
        /// `from` は開きの並びの直後なので、そこから先の並びは両端まで続く並びだけ。表を引くだけにして、長い入力でも
        /// 開きの数 × 文字数の時間をかけない。
        private func codeClose(_ from: Int, _ to: Int, _ n: Int) -> Int? {
            guard let starts = runs[n] else { return nil }
            var lo = 0
            var hi = starts.count
            while lo < hi {
                let mid = (lo + hi) / 2
                if starts[mid] < from { lo = mid + 1 } else { hi = mid }
            }
            guard lo < starts.count, starts[lo] + n <= to else { return nil }
            return starts[lo]
        }

        private func backtickRuns(_ cps: [UInt32]) -> [Int: [Int]] {
            var out: [Int: [Int]] = [:]
            var k = 0
            while k < cps.count {
                if isMark(cps, k, cps.count) {
                    k += 2
                } else if cps[k] == backtick {
                    let m = run(cps, k, cps.count)
                    out[m, default: []].append(k)
                    k += m
                } else {
                    k += 1
                }
            }
            return out
        }

        /// 文の中のコードの中身。改行は空白にし、両端が空白で中身が空白だけでなければ、1 つずつ外す。
        private func codeText(_ cps: [UInt32], _ from: Int, _ to: Int) -> String {
            var body = unmarked(cps, from, to).map { $0 == nl ? space : $0 }
            if body.count >= 2, body.first == space, body.last == space, body.contains(where: { $0 != space }) {
                body = Array(body.dropFirst().dropLast())
            }
            return string(body)
        }

        /// `<scheme:…>` の `>` の位置。
        private func autolinkEnd(_ cps: [UInt32], _ from: Int, _ to: Int) -> Int? {
            var q = from
            while q < to, cps[q] != greater, cps[q] != less, !isSpace(cps[q]) {
                // 埋め込んだ値の入った <…> は、自動のリンクにしない（値が URL を作らないように）。
                if readsValueMarks, cps[q] == valueMark { return nil }
                q += 1
            }
            guard q < to, cps[q] == greater else { return nil }
            // 名前（英字で始まり、英数字・+ . - が 2〜32 文字）と : が要る。
            var k = from
            guard k < q, isAsciiLetter(cps[k]) else { return nil }
            while k < q, isAlnum(cps[k]) || cps[k] == plus || cps[k] == dot || cps[k] == dash { k += 1 }
            let scheme = k - from
            guard scheme >= 2, scheme <= 32, k < q, cps[k] == colon else { return nil }
            return q
        }

        /// `[文字](URL)` の `]`・URL の始まり・`)` の位置。リンクの文字は `maxLinkText` コードポイントまで
        /// （閉じの無い `[` が並んでも、`[` の数 × 文字数の時間をかけない）。
        private func link(_ cps: [UInt32], _ open: Int, _ to: Int) -> (textEnd: Int, urlFrom: Int, urlTo: Int)? {
            var level = 1
            var k = open + 1
            var closed = false
            scan: while k < to, k - open - 1 <= maxLinkText {
                let c = cps[k]
                if isMark(cps, k, to) {
                    k += 2
                    continue
                }
                // `\` が飛ばすのは直後の ASCII の記号だけ。値の印（U+FFFF）は記号でないので飛ばさず、次の周で印として読む
                // （飛ばすと印の後ろの値の `]` がリンクを閉じ、印が文字として残る）。
                if c == backslash, k + 1 < to, isPunct(cps[k + 1]) {
                    k += 2
                    continue
                }
                if c == backtick {
                    let n = run(cps, k, to)
                    if let close = codeClose(k + n, to, n) { k = close + n } else { k += n }
                    continue
                }
                if c == bracketOpen { level += 1 }
                if c == bracketClose {
                    level -= 1
                    if level == 0 {
                        closed = true
                        break scan
                    }
                }
                k += 1
            }
            guard closed, k + 1 < to, cps[k + 1] == parenOpen else { return nil }
            let urlFrom = k + 2
            var r = urlFrom
            while r < to, cps[r] != parenClose {
                if isMark(cps, r, to) {
                    r += 2
                    continue
                }
                if isSpace(cps[r]) || cps[r] == less || cps[r] == parenOpen { return nil }
                r += 1
            }
            guard r < to else { return nil }
            return (k, urlFrom, r)
        }

        /// リンクの URL の文字（値の印は外す）。
        private func url(_ cps: [UInt32], _ from: Int, _ to: Int) -> String {
            string(unmarked(cps, from, to))
        }
    }

    // MARK: - 文字の種類（どれも ASCII と全角の空白だけで決め、Unicode の版に依らない）

    private static let nl: UInt32 = 0x0A
    private static let tab: UInt32 = 0x09
    private static let space: UInt32 = 0x20
    private static let ideographicSpace: UInt32 = 0x3000
    private static let hash: UInt32 = 0x23
    private static let star: UInt32 = 0x2A
    private static let underscore: UInt32 = 0x5F
    private static let tilde: UInt32 = 0x7E
    private static let dash: UInt32 = 0x2D
    private static let plus: UInt32 = 0x2B
    private static let dot: UInt32 = 0x2E
    private static let colon: UInt32 = 0x3A
    private static let backtick: UInt32 = 0x60
    private static let backslash: UInt32 = 0x5C
    private static let less: UInt32 = 0x3C
    private static let greater: UInt32 = 0x3E
    private static let bracketOpen: UInt32 = 0x5B
    private static let bracketClose: UInt32 = 0x5D
    private static let parenOpen: UInt32 = 0x28
    private static let parenClose: UInt32 = 0x29
    private static let digit0: UInt32 = 0x30
    private static let digit9: UInt32 = 0x39

    private static func isSpace(_ c: UInt32) -> Bool { c == space || c == tab || c == nl || c == ideographicSpace }
    private static func isAsciiLetter(_ c: UInt32) -> Bool { (0x61...0x7A).contains(c) || (0x41...0x5A).contains(c) }
    private static func isAlnum(_ c: UInt32) -> Bool { isAsciiLetter(c) || (digit0...digit9).contains(c) }
    private static func isPunct(_ c: UInt32) -> Bool {
        (0x21...0x2F).contains(c) || (0x3A...0x40).contains(c) || (0x5B...0x60).contains(c) || (0x7B...0x7E).contains(c)
    }
    private static func isBlank(_ line: [UInt32]) -> Bool { line.allSatisfy { $0 == space || $0 == tab } }

    private static func trim(_ line: [UInt32]) -> [UInt32] {
        var a = 0
        var b = line.count
        while a < b, line[a] == space || line[a] == tab { a += 1 }
        while b > a, line[b - 1] == space || line[b - 1] == tab { b -= 1 }
        return Array(line[a..<b])
    }

    private static func string<S: Sequence>(_ cps: S) -> String where S.Element == UInt32 {
        var s = String.UnicodeScalarView()
        // 入力の Unicode scalar をそのまま戻すだけなので、どれも Unicode.Scalar になる。
        for c in cps { if let scalar = Unicode.Scalar(c) { s.append(scalar) } }
        return String(s)
    }
}
