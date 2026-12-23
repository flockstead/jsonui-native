import Foundation

/// `style` 要素と `style` 属性の、SVG に要る分だけの CSS。
///
/// 選択子は「要素名・`.class`・`#id`・`*` をつないだ 1 つの複合選択子」と、そのカンマ区切りだけを使う。子孫・子・兄弟の
/// 結合子、`:` の疑似クラス、`[属性]` を含む選択子の規則は読み飛ばして報告する。`@` の規則（`@media` など）も読み飛ばす。
/// Kotlin の `SvgCss` と同じ規則。
enum SVGCSS {
    /// 1 つの複合選択子。
    ///
    /// 名前は UTF-8 のバイト列で比べる（Swift の `String` の `==` は正規化して比べるので、NFC と NFD が同じになってしまう。
    /// Kotlin と同じく、書いたとおりの並びで比べる）。
    struct Selector {
        let tag: [UInt8]?
        let id: [UInt8]?
        let classes: [[UInt8]]

        /// 詳細度（id の数, class の数, 要素名の数）を 1 つの数にしたもの。class は 99 個までで数える（id の桁にあふれないように）。
        var specificity: Int { (id != nil ? 10_000 : 0) + min(classes.count, 99) * 100 + (tag != nil ? 1 : 0) }

        /// `ownClasses` は要素の `class`（`classList`）。要素ごとに 1 度だけ作って渡す。
        func matches(_ element: SVGXMLElement, ownClasses: Set<[UInt8]>) -> Bool {
            if let tag, !element.name.utf8.elementsEqual(tag) { return false }
            if let id {
                guard let own = element.attributes["id"], own.utf8.elementsEqual(id) else { return false }
            }
            return classes.allSatisfy(ownClasses.contains)
        }
    }

    struct Rule {
        let selector: Selector
        /// 書いた順の名前と値。
        let declarations: [(String, String)]
        /// 書いた順（同じ詳細度なら後のものが勝つ）。
        let order: Int
    }

    /// 規則の数の上限（文書全体）。超えた分は読まない。
    static let maxRules = 2_000

    /// `parse` の結果。`overflow` は上限を超えて読まなかった規則があったか。
    struct Sheet {
        let rules: [Rule]
        let overflow: Bool
    }

    static func classList(_ element: SVGXMLElement) -> Set<[UInt8]> {
        Set(SVGValues.words(element.attributes["class"] ?? "").map { Array($0.utf8) })
    }

    /// `a: b; c: d` を名前（小文字）と値に分ける。`!important` は外す。後に書いたものが勝つ（同じ名前は後の値で上書き）。
    static func declarations(_ text: String) -> [(String, String)] {
        var out: [(String, String)] = []
        // バイトで分ける（Character で分けると、`;` や `:` のあとに結合文字が続いたときに 1 文字にまとまって分けられない）。
        for part in SVGValues.split(Array(stripComments(text).utf8), UInt8(ascii: ";")) {
            guard let colon = part.firstIndex(of: UInt8(ascii: ":")), colon > 0 else { continue }
            let name = SVGValues.trim(SVGXML.string(part[..<colon])).asciiLowercased
            var value = Array(SVGValues.trim(SVGXML.string(part[(colon + 1)...])).utf8)
            let important = Array("!important".utf8)
            if value.count >= important.count && Array(value.suffix(important.count)) == important {
                value = Array(SVGValues.trim(SVGXML.string(value.dropLast(important.count))).utf8)
            }
            if !name.isEmpty && !value.isEmpty { out.append((name, SVGXML.string(value))) }
        }
        return out
    }

    /// スタイルシートを読む。規則は `limit` 個まで（文書全体の上限の残り）。読み飛ばした選択子は `unsupported` に入れる。
    static func parse(_ text: String, firstOrder: Int, limit: Int, unsupported: inout [String]) -> Sheet {
        let s = Array(stripComments(text).utf8)
        var rules: [Rule] = []
        var overflow = false
        var i = 0
        var order = firstOrder
        func index(of c: UInt8, from: Int) -> Int? {
            var k = from
            while k < s.count {
                if s[k] == c { return k }
                k += 1
            }
            return nil
        }
        while i < s.count {
            while i < s.count && SVGScanner.isSpace(s[i]) { i += 1 }
            if i >= s.count { break }
            if s[i] == UInt8(ascii: "@") {
                // @import …; か @media … { … }。中身ごと読み飛ばす。前から 1 度だけ見る（毎回終わりまで探さない）。
                var j = i
                while j < s.count && s[j] != UInt8(ascii: ";") && s[j] != UInt8(ascii: "{") { j += 1 }
                if j >= s.count {
                    i = s.count
                } else if s[j] == UInt8(ascii: ";") {
                    i = j + 1
                } else {
                    i = skipBlock(s, j)
                }
                continue
            }
            guard let open = index(of: UInt8(ascii: "{"), from: i), let close = index(of: UInt8(ascii: "}"), from: open) else { break }
            let decls = declarations(SVGXML.string(s[(open + 1)..<close]))
            for raw in SVGValues.split(Array(s[i..<open]), UInt8(ascii: ",")) {
                let text0 = SVGValues.trim(SVGXML.string(raw))
                if text0.isEmpty { continue }
                guard let selector = selector(text0) else {
                    unsupported.append(text0)
                    continue
                }
                if rules.count < limit {
                    rules.append(Rule(selector: selector, declarations: decls, order: order))
                    order += 1
                } else {
                    overflow = true
                }
            }
            i = close + 1
        }
        return Sheet(rules: rules, overflow: overflow)
    }

    private static func skipBlock(_ s: [UInt8], _ open: Int) -> Int {
        var depth = 0
        var i = open
        while i < s.count {
            if s[i] == UInt8(ascii: "{") { depth += 1 }
            if s[i] == UInt8(ascii: "}") {
                depth -= 1
                if depth == 0 { return i + 1 }
            }
            i += 1
        }
        return s.count
    }

    private static func stripComments(_ text: String) -> String {
        let s = Array(text.utf8)
        guard s.contains(UInt8(ascii: "*")) else { return text }
        var out: [UInt8] = []
        var i = 0
        while i < s.count {
            if i + 1 < s.count && s[i] == UInt8(ascii: "/") && s[i + 1] == UInt8(ascii: "*") {
                var end: Int?
                var k = i + 2
                while k + 1 < s.count {
                    if s[k] == UInt8(ascii: "*") && s[k + 1] == UInt8(ascii: "/") {
                        end = k
                        break
                    }
                    k += 1
                }
                i = end.map { $0 + 2 } ?? s.count
            } else {
                out.append(s[i])
                i += 1
            }
        }
        return SVGXML.string(out)
    }

    /// 名前に使える文字：ASCII の英数字・`-`・`_` と、ASCII でない文字。
    private static func isNameChar(_ c: UInt8) -> Bool {
        (c >= 0x61 && c <= 0x7A) || (c >= 0x41 && c <= 0x5A) || (c >= 0x30 && c <= 0x39)
            || c == UInt8(ascii: "-") || c == UInt8(ascii: "_") || c >= 0x80
    }

    /// 複合選択子を読む。使わない形なら `nil`。
    private static func selector(_ text: String) -> Selector? {
        if text == "*" { return Selector(tag: nil, id: nil, classes: []) }
        let s = Array(text.utf8)
        var tag: [UInt8]?
        var id: [UInt8]?
        var classes: [[UInt8]] = []
        var i = 0
        func name() -> [UInt8] {
            let start = i
            while i < s.count && isNameChar(s[i]) { i += 1 }
            return Array(s[start..<i])
        }
        if i < s.count && s[i] == UInt8(ascii: "*") {
            i += 1
        } else if i < s.count && s[i] != UInt8(ascii: ".") && s[i] != UInt8(ascii: "#") {
            let n = name()
            if n.isEmpty { return nil }
            tag = n
        }
        while i < s.count {
            switch s[i] {
            case UInt8(ascii: "."):
                i += 1
                let n = name()
                if n.isEmpty { return nil }
                classes.append(n)
            case UInt8(ascii: "#"):
                i += 1
                if id != nil { return nil }
                let n = name()
                if n.isEmpty { return nil }
                id = n
            default:
                return nil
            }
        }
        return Selector(tag: tag, id: id, classes: classes)
    }
}
