import Foundation

/// XML の要素。属性は書いた順（同じ名前は最初のもの）。
final class SVGXMLElement: @unchecked Sendable {
    let name: String
    let attributeNames: [String]
    let attributes: [String: String]
    let children: [SVGXMLElement]
    /// 直下の文字と CDATA をつないだもの（`style` 要素の中身に使う）。
    let text: String
    /// 場所。報告に使う。
    let location: SVGLocation

    init(
        name: String, attributeNames: [String], attributes: [String: String], children: [SVGXMLElement], text: String,
        location: SVGLocation
    ) {
        self.name = name
        self.attributeNames = attributeNames
        self.attributes = attributes
        self.children = children
        self.text = text
        self.location = location
    }
}

/// 要素の場所。親をたどって `svg/g[1]/path[0]`（数は親の中の要素の番号）を作る。文字列は報告するときだけ作る
/// （深い入れ子の要素ごとに長い文字列を持つと、要素の数 × 深さの分だけメモリを使うので）。
final class SVGLocation: @unchecked Sendable, CustomStringConvertible {
    let parent: SVGLocation?
    let name: String
    let index: Int

    init(parent: SVGLocation?, name: String, index: Int) {
        self.parent = parent
        self.name = name
        self.index = index
    }

    /// `ancestor` がこの場所か、その祖先か（同じオブジェクトかで比べる）。
    func isWithin(_ ancestor: SVGLocation) -> Bool {
        var l: SVGLocation? = self
        while let current = l {
            if current === ancestor { return true }
            l = current.parent
        }
        return false
    }

    var description: String {
        var parts: [String] = []
        var l: SVGLocation? = self
        while let current = l {
            parts.append(current.parent == nil ? current.name : "\(current.name)[\(current.index)]")
            l = current.parent
        }
        return parts.reversed().joined(separator: "/")
    }
}

/// XML として読めない。`code` が `tooLarge` なら大きすぎる。
struct SVGXMLError: Error {
    let code: SVGDocument.Issue.Code
    let detail: String
}

/// SVG に要る分だけの小さな XML の読み手（UTF-8 のバイト列を読む）。
///
/// DTD（`<!DOCTYPE …>`）は内部サブセットごと読み飛ばし、entity は XML の 5 つと数値の文字参照だけを解く（外のファイルを
/// 読まない・entity で膨らまない）。名前空間は解かず、名前をそのまま持つ（`svg:rect` の `svg:` だけ外す）。
/// 改行は XML の決まりどおり CR LF と CR を LF にそろえてから読む。要素・属性の名前は `maxName` バイトまで。
/// 文字は、コメントなどで切れた塊ごとに entity を解く（塊をまたいだ `&am<!---->p;` は解かない）。
/// Kotlin の `SvgXml` と同じ規則。
enum SVGXML {
    private final class Open {
        let name: String
        let attributeNames: [String]
        let attributes: [String: String]
        let location: SVGLocation
        var children: [SVGXMLElement] = []
        var text = ""

        init(name: String, attributeNames: [String], attributes: [String: String], location: SVGLocation) {
            self.name = name
            self.attributeNames = attributeNames
            self.attributes = attributes
            self.location = location
        }

        func build() -> SVGXMLElement {
            SVGXMLElement(
                name: name, attributeNames: attributeNames, attributes: attributes, children: children,
                text: text, location: location
            )
        }
    }

    private static func fail(_ detail: String) -> SVGXMLError { SVGXMLError(code: .invalidXml, detail: detail) }

    /// 要素・属性の名前の長さの上限。
    static let maxName = 256

    /// CR LF と CR を LF にする。
    private static func normalizeNewlines(_ s: [UInt8]) -> [UInt8] {
        guard s.contains(0x0D) else { return s }
        var out: [UInt8] = []
        out.reserveCapacity(s.count)
        var i = 0
        while i < s.count {
            if s[i] == 0x0D {
                out.append(0x0A)
                if i + 1 < s.count && s[i + 1] == 0x0A { i += 1 }
            } else {
                out.append(s[i])
            }
            i += 1
        }
        return out
    }

    private static func checkName(_ start: Int, _ end: Int) throws {
        if end - start > maxName { throw fail("name") }
    }

    static func parse(_ source: [UInt8]) throws -> SVGXMLElement {
        let s = normalizeNewlines(source)
        var i = s.starts(with: [0xEF, 0xBB, 0xBF]) ? 3 : 0
        var stack: [Open] = []
        var root: SVGXMLElement?
        var count = 0

        func close(_ element: SVGXMLElement) {
            if let last = stack.last { last.children.append(element) } else { root = element }
        }

        while i < s.count {
            if s[i] != UInt8(ascii: "<") {
                let end = index(of: [UInt8(ascii: "<")], in: s, from: i) ?? s.count
                stack.last?.text.append(decode(Array(s[i..<end])))
                i = end
                continue
            }
            if starts(s, "<!--", at: i) {
                i = try after(s, "-->", from: i + 4)
            } else if starts(s, "<![CDATA[", at: i) {
                guard let end = index(of: Array("]]>".utf8), in: s, from: i + 9) else { throw fail("CDATA") }
                // CDATA の中身は entity を解かない。
                stack.last?.text.append(string(s[(i + 9)..<end]))
                i = end + 3
            } else if starts(s, "<!", at: i) {
                i = try skipDeclaration(s, from: i + 2)
            } else if starts(s, "<?", at: i) {
                i = try after(s, "?>", from: i + 2)
            } else if starts(s, "</", at: i) {
                let end = nameEnd(s, from: i + 2)
                try checkName(i + 2, end)
                let name = stripPrefix(string(s[(i + 2)..<end]))
                let j = skipSpace(s, from: end)
                guard j < s.count, s[j] == UInt8(ascii: ">") else { throw fail("</\(name)") }
                // 名前はバイトで比べる（`String` の `==` は NFC と NFD を同じとみなすので）。
                guard let top = stack.popLast(), top.name.utf8.elementsEqual(name.utf8) else { throw fail("</\(name)>") }
                close(top.build())
                i = j + 1
            } else {
                if root != nil && stack.isEmpty { throw fail("second root") }
                let end = nameEnd(s, from: i + 1)
                if end == i + 1 { throw fail("<") }
                try checkName(i + 1, end)
                let name = stripPrefix(string(s[(i + 1)..<end]))
                count += 1
                if count > SVGDocument.maxElements { throw SVGXMLError(code: .tooLarge, detail: "elements") }
                if stack.count >= SVGDocument.maxDepth { throw SVGXMLError(code: .tooLarge, detail: "depth") }
                var names: [String] = []
                var attributes: [String: String] = [:]
                var j = end
                var selfClosing = false
                while true {
                    j = skipSpace(s, from: j)
                    if j >= s.count { throw fail("<\(name)") }
                    if s[j] == UInt8(ascii: ">") {
                        j += 1
                        break
                    }
                    if starts(s, "/>", at: j) {
                        j += 2
                        selfClosing = true
                        break
                    }
                    let keyEnd = nameEnd(s, from: j)
                    if keyEnd == j { throw fail("<\(name)") }
                    try checkName(j, keyEnd)
                    let key = string(s[j..<keyEnd])
                    j = skipSpace(s, from: keyEnd)
                    guard j < s.count, s[j] == UInt8(ascii: "=") else { throw fail("\(name).\(key)") }
                    j = skipSpace(s, from: j + 1)
                    guard j < s.count, s[j] == UInt8(ascii: "\"") || s[j] == UInt8(ascii: "'") else { throw fail("\(name).\(key)") }
                    let quote = s[j]
                    guard let valueEnd = index(of: [quote], in: s, from: j + 1) else { throw fail("\(name).\(key)") }
                    if attributes[key] == nil {
                        names.append(key)
                        attributes[key] = decode(Array(s[(j + 1)..<valueEnd]))
                    }
                    j = valueEnd + 1
                }
                let location = SVGLocation(parent: stack.last?.location, name: name, index: stack.last?.children.count ?? 0)
                let open = Open(name: name, attributeNames: names, attributes: attributes, location: location)
                if selfClosing { close(open.build()) } else { stack.append(open) }
                i = j
            }
        }
        if let last = stack.last { throw fail("<\(last.name)> is not closed") }
        guard let root else { throw fail("no element") }
        return root
    }

    /// `svg:rect` → `rect`。ほかの接頭辞は残す（知らない要素として読み飛ばす）。
    private static func stripPrefix(_ name: String) -> String {
        name.hasPrefix("svg:") ? String(name.dropFirst(4)) : name
    }

    static func string<S: Sequence>(_ bytes: S) -> String where S.Element == UInt8 {
        String(decoding: Array(bytes), as: UTF8.self)
    }

    private static func isSpace(_ c: UInt8) -> Bool {
        c == 0x20 || c == 0x09 || c == 0x0A || c == 0x0D
    }

    private static func skipSpace(_ s: [UInt8], from: Int) -> Int {
        var i = from
        while i < s.count && isSpace(s[i]) { i += 1 }
        return i
    }

    private static func nameEnd(_ s: [UInt8], from: Int) -> Int {
        var i = from
        while i < s.count {
            let c = s[i]
            if isSpace(c) || c == UInt8(ascii: ">") || c == UInt8(ascii: "/") || c == UInt8(ascii: "=")
                || c == UInt8(ascii: "<") || c == UInt8(ascii: "\"") || c == UInt8(ascii: "'") {
                break
            }
            i += 1
        }
        return i
    }

    private static func starts(_ s: [UInt8], _ marker: String, at i: Int) -> Bool {
        let m = Array(marker.utf8)
        guard i + m.count <= s.count else { return false }
        for k in 0..<m.count where s[i + k] != m[k] { return false }
        return true
    }

    private static func index(of marker: [UInt8], in s: [UInt8], from: Int) -> Int? {
        guard !marker.isEmpty, from <= s.count - marker.count else { return nil }
        var i = from
        while i <= s.count - marker.count {
            var ok = true
            for k in 0..<marker.count where s[i + k] != marker[k] {
                ok = false
                break
            }
            if ok { return i }
            i += 1
        }
        return nil
    }

    private static func after(_ s: [UInt8], _ marker: String, from: Int) throws -> Int {
        let m = Array(marker.utf8)
        guard let end = index(of: m, in: s, from: from) else { throw fail(marker) }
        return end + m.count
    }

    /// `<!DOCTYPE …>` を、`[ … ]` の内部サブセットと引用符の中の `>` を含めて読み飛ばす。
    private static func skipDeclaration(_ s: [UInt8], from: Int) throws -> Int {
        var i = from
        var depth = 0
        var quote: UInt8?
        while i < s.count {
            let c = s[i]
            if let q = quote {
                if c == q { quote = nil }
            } else if c == UInt8(ascii: "\"") || c == UInt8(ascii: "'") {
                quote = c
            } else if c == UInt8(ascii: "[") {
                depth += 1
            } else if c == UInt8(ascii: "]") {
                depth -= 1
            } else if c == UInt8(ascii: ">") && depth <= 0 {
                return i + 1
            }
            i += 1
        }
        throw fail("<!")
    }

    /// XML の 5 つの entity と数値の文字参照を解く。知らないものはそのまま残す。
    static func decode(_ s: [UInt8]) -> String {
        guard s.contains(UInt8(ascii: "&")) else { return string(s) }
        var out: [UInt8] = []
        out.reserveCapacity(s.count)
        var i = 0
        while i < s.count {
            let c = s[i]
            if c != UInt8(ascii: "&") {
                out.append(c)
                i += 1
                continue
            }
            // `;` は近くだけ探す（`&` ばかりの長い文字で、毎回終わりまで探さないように）。
            var end: Int?
            var k = i + 1
            while k < s.count && k <= i + 12 {
                if s[k] == UInt8(ascii: ";") {
                    end = k
                    break
                }
                k += 1
            }
            var replacement: [UInt8]?
            if let end, end >= i + 2, end <= i + 12 {
                let name = string(s[(i + 1)..<end])
                switch name {
                case "lt": replacement = Array("<".utf8)
                case "gt": replacement = Array(">".utf8)
                case "amp": replacement = Array("&".utf8)
                case "quot": replacement = Array("\"".utf8)
                case "apos": replacement = Array("'".utf8)
                default:
                    if name.hasPrefix("#x") || name.hasPrefix("#X") {
                        replacement = codePoint(String(name.dropFirst(2)), radix: 16)
                    } else if name.hasPrefix("#") {
                        replacement = codePoint(String(name.dropFirst(1)), radix: 10)
                    }
                }
            }
            if let replacement, let end {
                out.append(contentsOf: replacement)
                i = end + 1
            } else {
                out.append(c)
                i += 1
            }
        }
        return string(out)
    }

    private static func codePoint(_ digits: String, radix: Int) -> [UInt8]? {
        guard !digits.isEmpty, digits.utf8.count <= 8 else { return nil }
        // ASCII の数字だけ（Kotlin と同じ）。
        let ok = digits.utf8.allSatisfy { c in
            (c >= 0x30 && c <= 0x39) || (radix == 16 && ((c >= 0x61 && c <= 0x66) || (c >= 0x41 && c <= 0x46)))
        }
        guard ok, let value = Int(digits, radix: radix), value > 0, value <= 0x10FFFF, !(0xD800...0xDFFF).contains(value),
              let scalar = Unicode.Scalar(UInt32(value)) else { return nil }
        return Array(String(Character(scalar)).utf8)
    }
}
