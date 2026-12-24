/// HTML の文字列を、`markdown` と同じかたまりと部分の並びにする（`html` の部品。仕様 13.7.1 節）。Kotlin の `SduiHtml` と同じ。
///
/// ブラウザの組み立てをそのままなぞるのではなく、本文に使うタグだけを前から 1 回で読む。スクリプト・埋め込み・スタイルは捨て、
/// 知らないタグは中の文字だけを出す。どんな入力でも落ちず、長さに比例する手間で終わる（再帰しない）。
enum SduiHtml {
    /// 読む長さの上限（コードポイント）。超えた分は読まずに報告する。
    static let maxLength = 50_000
    /// 開いたままのタグの深さの上限。超えたタグは見た目を足さず、中の文字だけを出す。
    static let maxDepth = 256
    /// 字下げの段の上限。
    static let maxIndent = 8

    static func parse(
        _ text: String, linkColor: SduiColor?, codeBackground: SduiColor?, onCapped: () -> Void = {}
    ) -> [SduiMarkdownBlock] {
        var parser = Parser(scalars: text.unicodeScalars.map(\.value), linkColor: linkColor, codeBackground: codeBackground)
        let blocks = parser.parse()
        if parser.capped { onCapped() }
        return blocks
    }

    /// 中を文字のまま読み、丸ごと捨てるタグ。
    private static let raw: Set<String> = ["script", "style", "title", "textarea", "iframe", "noembed", "noframes", "xmp"]
    /// 中のタグごと捨てるタグ。
    private static let dropped: Set<String> = [
        "svg", "math", "template", "object", "applet", "select", "datalist", "video", "audio", "canvas"
    ]
    /// 中身を持たないタグ（`br`・`hr`・`img` は別に読む）。
    private static let void: Set<String> = [
        "meta", "link", "input", "wbr", "col", "area", "base", "embed", "param", "source", "track"
    ]
    /// 前後で段落を切るタグ。
    private static let blocks: Set<String> = [
        "p", "div", "section", "article", "header", "footer", "main", "nav", "aside", "figure", "figcaption", "address", "blockquote",
        "ul", "ol", "li", "menu", "dl", "dt", "dd", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "hgroup", "fieldset", "legend", "form",
        "details", "summary", "center", "table", "caption", "thead", "tbody", "tfoot", "tr", "td", "th",
        "html", "head", "body"
    ]
    private static let lists: Set<String> = ["ul", "ol", "menu"]

    /// 閉じを省けるタグ（`closes` の開いたままのものを閉じる）と、さかのぼって探すのをやめるタグ（`stops`）。
    private static func implied(_ name: String) -> (closes: Set<String>, stops: Set<String>)? {
        switch name {
        case "li": (["li"], lists)
        case "dt", "dd": (["dt", "dd"], ["dl"])
        default: nil
        }
    }

    /// 表の区切りのタグ。
    private static let sections: [String: SduiHtmlTableSection] = ["thead": .head, "tbody": .body, "tfoot": .foot]
    private static let cellTags: Set<String> = ["td", "th", "caption"]
    private static let rowTags = cellTags.union(["tr"])
    private static let sectionTags = rowTags.union(sections.keys)
    private static let tableOnly: Set<String> = ["table"]
    /// 表のタグでない閉じ・閉じの省略が、越えて探さないタグ（マスの中から外のタグを閉じない）。
    private static let tableScope = cellTags.union(tableOnly)

    /// 表のタグなら、開いたときに閉じるタグ（いちばん内側の表の中の、開いたままのものを全部。`table` は何も閉じない）。ほかは `nil`。
    private static func tableCloses(_ name: String) -> Set<String>? {
        switch name {
        case "table": []
        case "tr": rowTags
        case "td", "th", "caption": cellTags
        case "thead", "tbody", "tfoot": sectionTags
        default: nil
        }
    }

    private struct Look: Equatable {
        var bold = false
        var italic = false
        var strike = false
        var underline = false
        var code = false
        var link: String?

        /// URL は正規化せずに比べる（NFC と NFD は別の URL。`String` の `==` は同じとみなす）。
        static func == (a: Look, b: Look) -> Bool {
            a.bold == b.bold && a.italic == b.italic && a.strike == b.strike && a.underline == b.underline && a.code == b.code
                && (a.link == nil) == (b.link == nil) && SduiHtml.same(a.link ?? "", b.link ?? "")
        }
    }

    /// 正規化せずに、コードポイントの並びで比べる。
    private static func same(_ a: String, _ b: String) -> Bool { a.unicodeScalars.elementsEqual(b.unicodeScalars) }

    private final class ListState {
        let ordered: Bool
        var next: Int64

        init(ordered: Bool, next: Int64) {
            self.ordered = ordered
            self.next = next
        }
    }

    private final class Item {
        let list: ListState
        let number: Int64
        let level: Int
        var used = false

        init(list: ListState, number: Int64, level: Int) {
            self.list = list
            self.number = number
            self.level = level
        }
    }

    /// 今いる所。タグを閉じると開く前のものに戻す。
    private struct State {
        var look = Look()
        var heading = 0
        var pre = false
        var level = 0
        var list: ListState?
        var item: Item?
        var table: TableDraft?
        var section = SduiHtmlTableSection.body
        /// `tr` に書いた揃え。
        var rowAlign: SduiAlignment?
        var cell: CellDraft?

        /// 表・マスの中の初めの様子にする（外の見出し・コード・箇条書きは持ち込まない。飾りと字下げは引き継ぐ）。
        mutating func enter(_ cell: CellDraft?) {
            self.cell = cell
            heading = 0
            pre = false
            list = nil
            item = nil
        }
    }

    /// 読んだかたまりの置き場所（文書か、表のマス・表の外に出す文字）。
    private final class Sink {
        var blocks: [(level: Int, draft: Draft)] = []
    }

    private final class CellDraft {
        let spans: SduiHtmlTable.Spans
        let header: Bool
        let align: SduiAlignment?
        let sink = Sink()

        init(spans: SduiHtmlTable.Spans, header: Bool, align: SduiAlignment?) {
            self.spans = spans
            self.header = header
            self.align = align
        }
    }

    /// 読んでいる表。
    private final class TableDraft {
        /// 並べるための表（`role`）で、表にしない。
        let plain: Bool
        var rows: [(section: SduiHtmlTableSection, group: Int, cells: [CellDraft])] = []
        /// 今の区切りの番号。区切りのタグを開く・閉じるたびに進める。
        private var group = 0
        /// 最後の行に、次のマスを足せるか。`tr` の外のマスは 1 行にまとめる。
        var rowIsOpen = false
        /// `caption` と、マスの外の文字。表の前に出す。
        let loose = Sink()

        init(plain: Bool) { self.plain = plain }

        /// 区切りのタグを開いた・閉じた。
        func crossSection() {
            group += 1
            rowIsOpen = false
        }

        func addRow(_ section: SduiHtmlTableSection) {
            rows.append((section, group, []))
            rowIsOpen = true
        }

        func add(_ cell: CellDraft, _ section: SduiHtmlTableSection) {
            if !rowIsOpen { addRow(section) }
            rows[rows.count - 1].cells.append(cell)
        }
    }

    private struct Frame {
        let name: String
        let block: Bool
        let before: State
    }

    private struct Run {
        let look: Look
        var text = String.UnicodeScalarView()
    }

    /// 作りかけのかたまり。箇条書きは項目を足していく。
    private enum Draft {
        case fixed(SduiMarkdownBlock)
        case spans(heading: Int, runs: [Run])
        case list(ListState, start: Int64, items: [[Run]])
        /// `texts` は `cells` と同じ並び。
        case table(SduiHtmlTable.Grid, cells: [CellDraft], texts: [[Run]])
    }

    private struct Parser {
        let scalars: [UInt32]
        let linkColor: SduiColor?
        let codeBackground: SduiColor?
        var capped = false

        private var p = 0
        private var state = State()
        private var frames: [Frame] = []
        private let out = Sink()
        /// 今のかたまりの文字。
        private var runs: [Run] = []
        private var last: UInt32?
        /// 空白の並びの見た目（次の文字の前に、空白 1 つにして置く）。無ければ `nil`。
        private var space: Look?
        /// 今の置き場所の最後が項目で、まだほかのかたまりを挟んでいないときの、その項目。
        private var openItem: Item?
        /// `pre` の直後の改行 1 つ（CRLF も 1 つ）を捨てるか。`droppedReturn` は、その CR だけを捨てた後。
        private var dropsNewline = false
        private var droppedReturn = false
        /// `ul`・`ol` の外の `li` が使う箇条書き。
        private let orphans = ListState(ordered: false, next: 1)

        init(scalars: [UInt32], linkColor: SduiColor?, codeBackground: SduiColor?) {
            self.scalars = scalars
            self.linkColor = linkColor
            self.codeBackground = codeBackground
        }

        mutating func parse() -> [SduiMarkdownBlock] {
            while p < scalars.count {
                switch scalars[p] {
                case less: markup()
                case amp: text(reference(end: scalars.count))
                default: plain()
                }
            }
            while !frames.isEmpty { pop() }
            flush()
            var blocks: [SduiMarkdownBlock] = []
            for (level, draft) in out.blocks {
                let block = finish(draft)
                blocks.append(level > 0 ? .indented(level: level, block: block) : block)
            }
            return blocks
        }

        // MARK: 字句

        private func at(_ i: Int) -> UInt32? { i < scalars.count ? scalars[i] : nil }

        /// 今の 1 文字を文字として出して進む。
        private mutating func plain() {
            p += 1
            text(scalars[p - 1])
        }

        private mutating func markup() {
            let next = at(p + 1)
            if isLetter(next) {
                tag()
            } else if next == slash, isLetter(at(p + 2)) {
                endTag()
            } else if next == bang, at(p + 2) == dash, at(p + 3) == dash {
                var q = p + 2
                while q < scalars.count, !(scalars[q] == dash && at(q + 1) == dash && at(q + 2) == greater) { q += 1 }
                p = min(q + 3, scalars.count)
            } else if next == bang || next == slash || next == question {
                skip(to: greater)
            } else {
                plain()
            }
        }

        private mutating func skip(to c: UInt32) {
            while p < scalars.count, scalars[p] != c { p += 1 }
            if p < scalars.count { p += 1 }
        }

        /// `p` から始まる `&…;` を読んで進める。文字参照でなければ `&` だけを進める。`end` は読んでよい終わり。
        private mutating func reference(end: Int) -> UInt32 {
            var q = p + 1
            let limit = min(end, p + maxReference)
            while q < limit, scalars[q] != semicolon, isLetter(scalars[q]) || isDigit(scalars[q]) || scalars[q] == hash { q += 1 }
            if q < limit, scalars[q] == semicolon {
                let name = scalars[(p + 1)..<q]
                let found: UInt32?
                if name.first == hash {
                    let digits = name.dropFirst()
                    let hex = digits.first == 0x78 || digits.first == 0x58
                    found = hex ? number(digits.dropFirst(), radix: 16) : number(digits, radix: 10)
                } else {
                    found = SduiHtmlEntities.named(string(name))
                }
                if let found {
                    p = q + 1
                    return found
                }
            }
            p += 1
            return amp
        }

        /// 番号の参照。数でなければ `nil`。大きすぎる数は範囲の外（U+FFFD）にする。
        private func number(_ digits: ArraySlice<UInt32>, radix: UInt32) -> UInt32? {
            if digits.isEmpty { return nil }
            var n: UInt32 = 0
            for c in digits {
                let d: UInt32
                switch c {
                case 0x30...0x39: d = c - 0x30
                case 0x61...0x66: d = c - 0x61 + 10
                case 0x41...0x46: d = c - 0x41 + 10
                default: return nil
                }
                if d >= radix { return nil }
                n = min(n * radix + d, 0x110000)
            }
            return SduiHtmlEntities.numbered(n)
        }

        private mutating func name() -> String {
            let from = p
            while p < scalars.count, !isWhite(scalars[p]), scalars[p] != slash, scalars[p] != greater { p += 1 }
            return lower(from, p)
        }

        private func lower(_ from: Int, _ to: Int) -> String {
            string(scalars[from..<to].map { 0x41...0x5A ~= $0 ? $0 + 0x20 : $0 })
        }

        /// タグの名前の後から `>` までの属性。同じ名前は先のもの。閉じていなければ（文の終わりまで来たら）`nil`。
        private mutating func attributes() -> [String: String]? {
            var out: [String: String] = [:]
            while true {
                while p < scalars.count, isWhite(scalars[p]) || scalars[p] == slash { p += 1 }
                if p >= scalars.count { return nil }
                if scalars[p] == greater {
                    p += 1
                    return out
                }
                let from = p
                p += 1 // 先頭の `=` も名前の文字（HTML の決まり）。
                while p < scalars.count, !isWhite(scalars[p]), scalars[p] != slash, scalars[p] != greater, scalars[p] != equals { p += 1 }
                let name = lower(from, p)
                while p < scalars.count, isWhite(scalars[p]) { p += 1 }
                var value = ""
                if at(p) == equals {
                    p += 1
                    while p < scalars.count, isWhite(scalars[p]) { p += 1 }
                    if let mark = at(p), mark == quote || mark == apostrophe {
                        p += 1
                        var end = p
                        while end < scalars.count, scalars[end] != mark { end += 1 }
                        if end >= scalars.count {
                            p = end
                            return nil
                        }
                        value = self.value(end: end)
                        p = end + 1
                    } else {
                        var end = p
                        while end < scalars.count, !isWhite(scalars[end]), scalars[end] != greater { end += 1 }
                        value = self.value(end: end)
                    }
                }
                if out[name] == nil { out[name] = value }
            }
        }

        /// `p` から `end` までの属性の値（文字参照を読む）。
        private mutating func value(end: Int) -> String {
            var s: [UInt32] = []
            while p < end {
                if scalars[p] == amp {
                    s.append(reference(end: end))
                } else {
                    s.append(scalars[p])
                    p += 1
                }
            }
            return string(s)
        }

        // MARK: タグ

        private mutating func tag() {
            p += 1
            let name = name()
            guard let attributes = attributes() else { return }
            let closed = at(p - 2) == slash
            if SduiHtml.raw.contains(name) {
                skipRaw(name)
            } else if SduiHtml.dropped.contains(name) {
                if !closed { skipNested(name) }
            } else if SduiHtml.void.contains(name) {
                return
            } else if name == "br" {
                lineBreak()
            } else if name == "hr" {
                closeParagraph()
                flush()
                emit(state.level, .fixed(.divider))
            } else if name == "img" {
                image(attributes)
            } else {
                open(name, attributes)
            }
        }

        private mutating func endTag() {
            p += 2
            let name = name()
            if attributes() == nil { return }
            if name == "br" { return lineBreak() }
            // 開いていない p の閉じも、段落を切る（ブラウザは空の段落を作る）。
            if name == "p", !frames.contains(where: { $0.name == "p" }) { return flush() }
            close(stops: scoped(name, SduiHtml.implied(name)?.stops ?? [])) { same($0, name) || (isHeading(name) && isHeading($0)) }
        }

        /// `</name` まで（中は文字のまま）捨てる。閉じが無ければ最後まで。
        private mutating func skipRaw(_ name: String) {
            let length = name.unicodeScalars.count
            while p < scalars.count {
                if scalars[p] == less, at(p + 1) == slash {
                    let end = p + 2 + length
                    if end <= scalars.count, lower(p + 2, end) == name,
                       end == scalars.count || isWhite(scalars[end]) || scalars[end] == slash || scalars[end] == greater {
                        p = end
                        skip(to: greater)
                        return
                    }
                }
                p += 1
            }
        }

        /// 同じ名前の入れ子を数えて、対の閉じまで捨てる。閉じが無ければ最後まで。
        private mutating func skipNested(_ name: String) {
            var depth = 1
            while p < scalars.count, depth > 0 {
                if scalars[p] != less {
                    p += 1
                    continue
                }
                let end = at(p + 1) == slash
                if isLetter(at(end ? p + 2 : p + 1)) {
                    p += end ? 2 : 1
                    let inner = self.name()
                    if attributes() == nil { return }
                    if inner == name {
                        if end {
                            depth -= 1
                        } else if at(p - 2) != slash {
                            depth += 1
                        }
                    } else if !end, SduiHtml.raw.contains(inner) {
                        skipRaw(inner)
                    }
                } else if at(p + 1) == bang {
                    markup()
                } else {
                    p += 1
                }
            }
        }

        private mutating func open(_ name: String, _ attributes: [String: String]) {
            let block = SduiHtml.blocks.contains(name)
            if block { closeParagraph() }
            if let implied = SduiHtml.implied(name) { close(stops: scoped(name, implied.stops)) { implied.closes.contains($0) } }
            if let closes = SduiHtml.tableCloses(name) { while close(stops: tableOnly, { closes.contains($0) }) {} }
            if name == "a" { close(stops: scoped(name, [])) { $0 == "a" } }
            if block { flush() }
            let before = state
            var next = state
            switch name {
            case "b", "strong", "th": next.look.bold = true
            case "i", "em", "cite", "dfn", "var": next.look.italic = true
            case "s", "strike", "del": next.look.strike = true
            case "u", "ins": next.look.underline = true
            case "code", "kbd", "samp", "tt": next.look.code = true
            case "a": next.look.link = attributes["href"].flatMap(link)
            case "h1": next.heading = 1
            case "h2": next.heading = 2
            case "h3": next.heading = 3
            case "h4": next.heading = 4
            case "h5": next.heading = 5
            case "h6": next.heading = 6
            case "pre":
                next.pre = true
                dropsNewline = true
            case "blockquote", "dd": next.level = deeper(state.level)
            case "ul", "ol", "menu":
                let ordered = name == "ol"
                // 項目に入れずに、箇条書きのすぐ中に書いた箇条書きも 1 段下げる。
                if state.list != nil, state.item == nil { next.level = deeper(state.level) }
                next.list = ListState(ordered: ordered, next: (ordered ? attributes["start"].flatMap(integer) : nil) ?? 1)
                next.item = nil
            case "li":
                let list = state.list ?? orphans
                if list.ordered, let value = attributes["value"].flatMap(integer) { list.next = value }
                next.item = Item(list: list, number: list.next, level: state.level)
                list.next += 1
                next.level = deeper(state.level)
            default: break
            }
            if frames.count >= SduiHtml.maxDepth { return }
            frames.append(Frame(name: name, block: block, before: before))
            state = next
            openTablePart(name, attributes)
        }

        /// 表のタグでなければ、探すのをやめるタグに表・マスを足す。
        private func scoped(_ name: String, _ stops: Set<String>) -> Set<String> {
            SduiHtml.tableCloses(name) == nil ? stops.union(tableScope) : tableOnly
        }

        /// 表のタグを開いた後の様子にする。表の外の `tr`・`td` などは、段落を切るだけ。
        private mutating func openTablePart(_ name: String, _ attributes: [String: String]) {
            if name == "table" {
                let role = string(trimmed(lowered((attributes["role"] ?? "").unicodeScalars[...])))
                state.table = TableDraft(plain: role == "presentation" || role == "none")
                state.section = .body
                state.rowAlign = nil
                state.enter(nil)
                return
            }
            guard let table = state.table else { return }
            if let section = SduiHtml.sections[name] {
                state.section = section
                table.crossSection()
            } else if name == "tr" {
                state.rowAlign = align(attributes)
                table.addRow(state.section)
            } else if name == "td" || name == "th" {
                let rowSpan = attributes["rowspan"].flatMap(integer) ?? 1
                let columnSpan = attributes["colspan"].flatMap(integer) ?? 1
                let cell = CellDraft(
                    // 整数は 9 桁までなので Int に収まる。
                    spans: .init(columnSpan: Int(min(max(columnSpan, 1), Int64(SduiHtmlTable.maxColumns))), rowSpan: rowSpan < 0 ? 1 : Int(rowSpan)),
                    header: name == "th", align: align(attributes) ?? state.rowAlign
                )
                table.add(cell, state.section)
                state.enter(cell)
            }
        }

        /// 読み終えた表を、今の置き場所に置く。表にしない形なら、マスの中身を順に置く。
        private mutating func closeTable(_ table: TableDraft) {
            for (level, draft) in table.loose.blocks { emit(level, draft) }
            let rows = SduiHtmlTableSection.allCases.flatMap { section in table.rows.filter { $0.section == section } }
            let cells = rows.flatMap(\.cells)
            let texts = cells.compactMap(cellText)
            guard !table.plain, texts.count == cells.count,
                  let grid = SduiHtmlTable.place(rows.map { ($0.group, $0.cells.map(\.spans)) }) else {
                for cell in cells { for (level, draft) in cell.sink.blocks { emit(level, draft) } }
                return
            }
            if texts.contains(where: { !$0.isEmpty }) { emit(state.level, .table(grid, cells: cells, texts: texts)) }
        }

        /// マスの文字。段落・見出し・項目を改行でつなぐ。画像・表など、文字でないかたまりがあれば `nil`。
        private func cellText(_ cell: CellDraft) -> [Run]? {
            var out: [Run] = []
            func line(_ runs: [Run]) {
                if !out.isEmpty { out.append(plainRun("\n")) }
                out.append(contentsOf: runs)
            }
            for (_, draft) in cell.sink.blocks {
                switch draft {
                case let .spans(heading, runs): line(heading > 0 ? bold(runs) : runs)
                case let .list(list, start, items):
                    for (i, item) in items.enumerated() {
                        line([plainRun(list.ordered ? "\(start + Int64(i)). " : "• ")] + item)
                    }
                case .fixed, .table: return nil
                }
            }
            // 見出しのマスは、つなぐ改行と項目の印も太字にする。
            return cell.header ? bold(out) : out
        }

        private func plainRun(_ text: String) -> Run { Run(look: Look(), text: text.unicodeScalars) }

        private func bold(_ runs: [Run]) -> [Run] {
            runs.map { run in
                var look = run.look
                look.bold = true
                return Run(look: look, text: run.text)
            }
        }

        /// 今の置き場所。
        private var sink: Sink { state.cell?.sink ?? state.table?.loose ?? out }

        private func deeper(_ level: Int) -> Int { min(level + 1, SduiHtml.maxIndent) }

        /// 開いている `p` を閉じる（`p` の中に段落を切るタグは入らない）。中の飾りとリンクは、開いたまま次のかたまりへ引き継ぐ。
        private mutating func closeParagraph() {
            guard let i = frames.lastIndex(where: \.block), frames[i].name == "p" else { return }
            flush()
            frames.remove(at: i)
        }

        /// 上から探して最初に `matches` するタグまで閉じる。`stops` に先に当たれば何もしない。閉じたか。
        @discardableResult
        private mutating func close(stops: Set<String>, _ matches: (String) -> Bool) -> Bool {
            for i in frames.indices.reversed() {
                if matches(frames[i].name) {
                    while frames.count > i { pop() }
                    return true
                }
                if stops.contains(frames[i].name) { return false }
            }
            return false
        }

        private mutating func pop() {
            guard let frame = frames.popLast() else { return }
            if frame.block { flush() }
            let table = state.table
            state = frame.before
            guard let table else { return }
            if frame.name == "table" {
                closeTable(table)
            } else if SduiHtml.sections[frame.name] != nil {
                table.crossSection()
            } else if frame.name == "tr" {
                table.rowIsOpen = false
            }
        }

        // MARK: 文字

        private mutating func text(_ c: UInt32) {
            if state.pre {
                let drops = (dropsNewline && (c == newline || c == carriageReturn)) || (droppedReturn && c == newline)
                droppedReturn = dropsNewline && c == carriageReturn
                dropsNewline = false
                if drops { return }
                // CRLF と CR は改行 1 つ。
                if c == carriageReturn {
                    append(newline, state.look)
                } else if c == newline, p >= 2, scalars[p - 1] == newline, scalars[p - 2] == carriageReturn {
                    return
                } else {
                    append(c, state.look)
                }
            } else if isWhite(c) {
                white()
            } else {
                if let space, let last, last != newline { append(blank, space) }
                space = nil
                append(c, state.look)
            }
        }

        private mutating func white() {
            if space == nil { space = state.look }
        }

        private mutating func lineBreak() {
            space = nil
            dropsNewline = false
            // かたまりの頭の改行は描かない。
            if last != nil { append(newline, state.look) }
        }

        private mutating func append(_ c: UInt32, _ look: Look) {
            guard let scalar = Unicode.Scalar(c) else { return }
            if runs.last?.look != look { runs.append(Run(look: look)) }
            runs[runs.count - 1].text.append(scalar)
            last = c
        }

        private mutating func image(_ attributes: [String: String]) {
            let words = (attributes["alt"] ?? "").unicodeScalars.split { isWhite($0.value) }.map { String($0) }
            let alt = words.joined(separator: " ")
            var url = address(attributes["src"] ?? "")
            // 遅れて読み込む画像は、本物の URL を data-src に持つ（src は無いか、仮の data:）。
            if url.isEmpty || url.unicodeScalars.starts(with: "data:".unicodeScalars) {
                let real = address(attributes["data-src"] ?? "")
                if !real.isEmpty { url = real }
            }
            if url.isEmpty {
                for scalar in alt.unicodeScalars { text(scalar.value) }
                return
            }
            let style = attributes["style"] ?? ""
            let width = stylePixels(style, "width") ?? attributes["width"].flatMap(pixels)
            let height = stylePixels(style, "height") ?? attributes["height"].flatMap(pixels)
            // 計測用の 1×1・0×0 の画像は出さない。
            if let width, let height, width <= 1, height <= 1 { return }
            flush()
            emit(state.level, .fixed(.image(SduiMarkdownImage(
                url: url, alt: alt.isEmpty ? nil : alt, width: width == 0 ? nil : width, height: height == 0 ? nil : height,
                link: state.look.link
            ))))
        }

        // MARK: かたまり

        private mutating func emit(_ level: Int, _ draft: Draft) {
            sink.blocks.append((level, draft))
            openItem = nil
        }

        /// ためた文字を、今いる所に合ったかたまりにする。文字が無ければ何も作らない。
        private mutating func flush() {
            space = nil
            var done = runs
            runs = []
            last = nil
            if state.pre {
                var code = String.UnicodeScalarView()
                for run in done { code.append(contentsOf: run.text) }
                if code.last?.value == newline { code.removeLast() }
                if code.contains(where: { $0.value != newline && $0.value != blank && $0.value != tab }) {
                    emit(state.level, .fixed(.code(text: String(code), language: nil)))
                }
                return
            }
            while let i = done.indices.last {
                while done[i].text.last?.value == newline { done[i].text.removeLast() }
                if !done[i].text.isEmpty { break }
                done.removeLast()
            }
            if done.isEmpty { return }
            guard let item = state.item else {
                emit(state.level, .spans(heading: state.heading, runs: done))
                return
            }
            let sink = sink
            if item.used {
                if openItem === item, state.heading == 0, case .list(let list, let start, var items)? = sink.blocks.last?.draft,
                   let body = items.indices.last {
                    // 同じ項目の次の段落は、改行を挟んで続ける。列から外してから足す（`sink.blocks.last` を名前に持つと、足すたびに項目を全部写す）。
                    let level = sink.blocks[sink.blocks.count - 1].level
                    sink.blocks.removeLast()
                    items[body].append(plainRun("\n"))
                    items[body].append(contentsOf: done)
                    sink.blocks.append((level, .list(list, start: start, items: items)))
                } else {
                    emit(state.level, .spans(heading: state.heading, runs: done))
                }
                return
            }
            item.used = true
            if state.heading > 0 { done = bold(done) }
            if sink.blocks.last?.level == item.level, case .list(let list, let start, var items)? = sink.blocks.last?.draft, list === item.list,
               !list.ordered || start + Int64(items.count) == item.number {
                // 上と同じく、列から外してから足す。
                sink.blocks.removeLast()
                items.append(done)
                sink.blocks.append((item.level, .list(list, start: start, items: items)))
            } else {
                emit(item.level, .list(item.list, start: item.number, items: [done]))
            }
            openItem = item
        }

        private mutating func finish(_ draft: Draft) -> SduiMarkdownBlock {
            switch draft {
            case let .fixed(block): return block
            case let .spans(heading, runs):
                let spans = spans(runs)
                return heading > 0 ? .heading(level: heading, spans: spans) : .paragraph(spans)
            case let .list(list, start, items):
                var read: [[SduiTextSpan]] = []
                for item in items { read.append(spans(item)) }
                return .listBlock(ordered: list.ordered, start: list.ordered ? start : 0, items: read)
            case let .table(grid, cells, texts):
                var read: [SduiMarkdownTable.Cell] = []
                for (i, place) in grid.cells.enumerated() {
                    read.append(SduiMarkdownTable.Cell(
                        row: place.row, column: place.column, rowSpan: place.rowSpan, columnSpan: place.columnSpan,
                        header: cells[i].header, align: cells[i].align, spans: spans(texts[i])
                    ))
                }
                return .table(SduiMarkdownTable(columnCount: grid.columnCount, rowCount: grid.rowCount, cells: read))
            }
        }

        /// 同じ見た目の隣をつなぎ、多すぎれば残りを飾らない 1 つにまとめる（`markdown` と同じ）。
        private mutating func spans(_ runs: [Run]) -> [SduiTextSpan] {
            var merged: [Run] = []
            for run in runs {
                if merged.last?.look == run.look {
                    merged[merged.count - 1].text.append(contentsOf: run.text)
                } else {
                    merged.append(run)
                }
            }
            let max = SduiTextSpan.maxSpans
            if merged.count <= max { return merged.map(span) }
            capped = true
            var rest = String.UnicodeScalarView()
            for run in merged.dropFirst(max - 1) { rest.append(contentsOf: run.text) }
            return merged.prefix(max - 1).map(span) + [SduiTextSpan(text: String(rest))]
        }

        private func span(_ run: Run) -> SduiTextSpan {
            let look = run.look
            return SduiTextSpan(
                text: String(run.text),
                fontWeight: look.bold ? 700 : nil,
                color: look.link != nil ? linkColor : nil,
                backgroundColor: look.code ? codeBackground : nil,
                italic: look.italic ? true : nil,
                fontFamily: look.code ? .monospace : nil,
                // 線は 1 つだけ引ける（取り消し線が勝つ）。
                textDecoration: look.strike ? .strikethrough : look.underline ? .underline : nil,
                link: look.link.map { .string($0) }
            )
        }
    }

    /// URL の前後の空白と、中のタブ・改行を外す（ブラウザと同じ）。`//` で始まれば `https:` を足す。
    private static func address(_ text: String) -> String {
        var scalars = text.unicodeScalars.map(\.value)[...]
        while let first = scalars.first, first <= blank { scalars.removeFirst() }
        while let last = scalars.last, last <= blank { scalars.removeLast() }
        let url = scalars.filter { $0 != tab && $0 != newline && $0 != carriageReturn }
        return (url.starts(with: [slash, slash]) ? "https:" : "") + string(url)
    }

    /// `href`。空・スクリプトを動かす URL はリンクにしない（`nil`）。
    private static func link(_ href: String) -> String? {
        let url = address(href)
        let scalars = url.unicodeScalars.map(\.value)
        let scheme = scalars.firstIndex(of: 0x3A).map { string(scalars[..<$0].map { 0x41...0x5A ~= $0 ? $0 + 0x20 : $0 }) } ?? ""
        return url.isEmpty || scheme == "javascript" || scheme == "vbscript" || scheme == "data" ? nil : url
    }

    /// `start`・`value` の整数（前の空白と符号を読み、後ろの文字は捨てる）。読めない・10 桁以上は `nil`。
    private static func integer(_ text: String) -> Int64? {
        var rest = text.unicodeScalars.map(\.value).drop(while: isWhite)
        let minus = rest.first == dash
        if minus || rest.first == 0x2B { rest.removeFirst() }
        let digits = rest.prefix(while: isDigit)
        guard (1...9).contains(digits.count), let n = Int64(string(digits)) else { return nil }
        return minus ? -n : n
    }

    /// `style` の `width: 100px` のように、px で書いた大きさ（小数は切り捨て）。無い・px でなければ `nil`。
    private static func stylePixels(_ style: String, _ name: String) -> Int? {
        for declaration in style.unicodeScalars.split(separator: ";") {
            let parts = declaration.split(separator: ":", maxSplits: 1)
            guard parts.count == 2 else { continue }
            let key = trimmed(lowered(parts[0]))
            let value = trimmed(lowered(parts[1]))
            guard key.elementsEqual(name.unicodeScalars.map(\.value)), value.suffix(2) == [0x70, 0x78] else { continue }
            if let n = pixels(string(value)) { return n }
        }
        return nil
    }

    /// マス・`tr` の横の揃え（`style` の `text-align`、無ければ `align`）。読めなければ `nil`。
    private static func align(_ attributes: [String: String]) -> SduiAlignment? {
        // CSS と同じく、後に書いたものが勝つ。
        for declaration in (attributes["style"] ?? "").unicodeScalars.split(separator: ";").reversed() {
            let parts = declaration.split(separator: ":", maxSplits: 1)
            guard parts.count == 2, trimmed(lowered(parts[0])).elementsEqual("text-align".unicodeScalars.map(\.value)) else { continue }
            if let align = alignNamed(parts[1]) { return align }
        }
        return alignNamed((attributes["align"] ?? "").unicodeScalars[...])
    }

    private static func alignNamed(_ text: Substring.UnicodeScalarView) -> SduiAlignment? {
        // 後ろの `!important` は捨てる。
        switch string(lowered(text).drop(while: isWhite).prefix { 0x61...0x7A ~= $0 }) {
        case "left", "start", "justify": .start
        case "center": .center
        case "right", "end": .end
        default: nil
        }
    }

    private static func trimmed(_ scalars: [UInt32]) -> ArraySlice<UInt32> {
        var rest = scalars.drop(while: isWhite)
        while let last = rest.last, isWhite(last) { rest.removeLast() }
        return rest
    }

    private static func lowered(_ text: Substring.UnicodeScalarView) -> [UInt32] {
        text.map { 0x41...0x5A ~= $0.value ? $0.value + 0x20 : $0.value }
    }

    /// `width`・`height` の px。`50%` は読まない。読めない・6 桁以上は `nil`。
    private static func pixels(_ text: String) -> Int? {
        let rest = trimmed(text.unicodeScalars.map(\.value))
        let digits = rest.prefix(while: isDigit)
        guard (1...5).contains(digits.count), rest.last != 0x25 else { return nil }
        return Int(string(digits))
    }

    private static func string(_ scalars: some Sequence<UInt32>) -> String {
        var view = String.UnicodeScalarView()
        for value in scalars { if let scalar = Unicode.Scalar(value) { view.append(scalar) } }
        return String(view)
    }

    private static let headings: Set<String> = ["h1", "h2", "h3", "h4", "h5", "h6"]

    private static func isHeading(_ name: String) -> Bool { headings.contains(name) }

    private static func isLetter(_ c: UInt32?) -> Bool {
        guard let c else { return false }
        return 0x61...0x7A ~= c || 0x41...0x5A ~= c
    }

    private static func isDigit(_ c: UInt32) -> Bool { 0x30...0x39 ~= c }

    /// HTML の空白（全角の空白・改行しない空白は文字のまま残す）。
    private static func isWhite(_ c: UInt32) -> Bool { c == blank || c == tab || c == newline || c == carriageReturn || c == 0x0C }

    /// `&` から `;` までの長さの上限。
    private static let maxReference = 32

    private static let tab: UInt32 = 0x09
    private static let newline: UInt32 = 0x0A
    private static let carriageReturn: UInt32 = 0x0D
    private static let blank: UInt32 = 0x20
    private static let bang: UInt32 = 0x21
    private static let quote: UInt32 = 0x22
    private static let hash: UInt32 = 0x23
    private static let amp: UInt32 = 0x26
    private static let apostrophe: UInt32 = 0x27
    private static let dash: UInt32 = 0x2D
    private static let slash: UInt32 = 0x2F
    private static let semicolon: UInt32 = 0x3B
    private static let less: UInt32 = 0x3C
    private static let equals: UInt32 = 0x3D
    private static let greater: UInt32 = 0x3E
    private static let question: UInt32 = 0x3F
}
