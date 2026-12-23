import Foundation

/// 数の並びを読む小さな字句の読み手（パスのデータ・`points`・`transform`・`viewBox` で使う）。
/// 数の文法は SVG と同じ：`[+-]? (数字 ('.' 数字*)? | '.' 数字) ([eE] [+-]? 数字)?`。`0.5.5` は 0.5 と .5。Kotlin の `SvgScanner` と同じ。
struct SVGScanner {
    let s: [UInt8]
    var i = 0

    init(_ text: String) { s = Array(text.utf8) }

    init(bytes: [UInt8]) { s = bytes }

    var atEnd: Bool { i >= s.count }

    func peek() -> UInt8? { i < s.count ? s[i] : nil }

    static func isSpace(_ c: UInt8) -> Bool {
        c == 0x20 || c == 0x09 || c == 0x0A || c == 0x0D || c == 0x0C
    }

    static func isDigit(_ c: UInt8) -> Bool { c >= 0x30 && c <= 0x39 }

    mutating func skipSpace() {
        while i < s.count && SVGScanner.isSpace(s[i]) { i += 1 }
    }

    /// 空白と、多くて 1 つのカンマを読み飛ばす。
    mutating func skipCommaSpace() {
        skipSpace()
        if peek() == UInt8(ascii: ",") {
            i += 1
            skipSpace()
        }
    }

    /// 数を 1 つ読む。読めなければ位置を戻して `nil`。数でない値（大きすぎて無限）も `nil`。
    mutating func number() -> Double? {
        let start = i
        var j = i
        if j < s.count && (s[j] == UInt8(ascii: "+") || s[j] == UInt8(ascii: "-")) { j += 1 }
        let intStart = j
        while j < s.count && SVGScanner.isDigit(s[j]) { j += 1 }
        var digits = j - intStart
        if j < s.count && s[j] == UInt8(ascii: ".") {
            let fracStart = j + 1
            var k = fracStart
            while k < s.count && SVGScanner.isDigit(s[k]) { k += 1 }
            if k - fracStart > 0 || digits > 0 {
                digits += k - fracStart
                j = k
            }
        }
        if digits == 0 { return nil }
        if j < s.count && (s[j] == UInt8(ascii: "e") || s[j] == UInt8(ascii: "E")) {
            var k = j + 1
            if k < s.count && (s[k] == UInt8(ascii: "+") || s[k] == UInt8(ascii: "-")) { k += 1 }
            let expStart = k
            while k < s.count && SVGScanner.isDigit(s[k]) { k += 1 }
            if k > expStart { j = k }
        }
        guard let value = Double(SVGXML.string(s[start..<j])), value.isFinite else { return nil }
        i = j
        return value
    }

    /// 円弧のフラグ（`0` か `1` の 1 文字）。
    mutating func flag() -> Bool? {
        switch peek() {
        case UInt8(ascii: "0"):
            i += 1
            return false
        case UInt8(ascii: "1"):
            i += 1
            return true
        default:
            return nil
        }
    }

    /// 残りの文字列。
    var rest: String { SVGXML.string(s[min(i, s.count)...]) }
}

/// 値の読み方（長さ・数の並び・変換・色・寄せ方）。Kotlin の `SvgValues` と同じ規則。
enum SVGValues {
    typealias Matrix = SVGDocument.Matrix
    typealias Color = SVGDocument.Color

    /// 長さの単位を利用者空間の数に直す倍率。`%` は呼び出し側が決める。em は 16px、ex は 8px とみなす。
    private static let units: [String: Double] = [
        "": 1, "px": 1, "pt": 4.0 / 3.0, "pc": 16, "mm": 96.0 / 25.4, "cm": 96.0 / 2.54, "in": 96,
        "em": 16, "rem": 16, "ex": 8,
    ]

    /// 前後の SVG の空白（`SVGScanner.isSpace`）だけを外す。`trimmingCharacters(in: .whitespacesAndNewlines)` は Unicode の空白
    /// （U+3000・U+0085 など）も外し、Kotlin とずれるので使わない。
    static func trim(_ s: String) -> String {
        let b = Array(s.utf8)
        var start = 0
        var end = b.count
        while start < end && SVGScanner.isSpace(b[start]) { start += 1 }
        while end > start && SVGScanner.isSpace(b[end - 1]) { end -= 1 }
        if start == 0 && end == b.count { return s }
        return SVGXML.string(b[start..<end])
    }

    /// `separator`（ASCII の 1 バイト）で分ける。空の部分も残す。UTF-8 では ASCII のバイトが多バイト文字の中に現れないので、
    /// バイトで分けても文字を壊さない（Character で分けると、区切りのあとの結合文字が区切りとまとまって分けられない）。
    static func split(_ s: [UInt8], _ separator: UInt8) -> [ArraySlice<UInt8>] {
        s.split(separator: separator, omittingEmptySubsequences: false)
    }

    /// 長さ。`%` は `percentBase` の割合。読めなければ `nil`。
    static func length(_ text: String, percentBase: Double) -> Double? {
        var scanner = SVGScanner(trim(text))
        guard let n = scanner.number() else { return nil }
        let unit = scanner.rest
        let value: Double
        if unit == "%" {
            value = n / 100.0 * percentBase
        } else {
            guard let k = units[unit.asciiLowercased] else { return nil }
            value = n * k
        }
        // 1e308in のように単位を掛けて無限になったものは読めない値。
        return value.isFinite ? value : nil
    }

    /// 数（単位なし）か `%`（0〜1 の割合に直す）。不透明度・グラデーションの位置に使う。
    static func numberOrPercent(_ text: String) -> Double? {
        var scanner = SVGScanner(trim(text))
        guard let n = scanner.number() else { return nil }
        switch scanner.rest {
        case "": return n
        case "%": return n / 100.0
        default: return nil
        }
    }

    /// 数だけ（前後の空白も許さない）。
    static func plainNumber(_ text: String) -> Double? {
        var scanner = SVGScanner(text)
        guard let n = scanner.number(), scanner.atEnd else { return nil }
        return n
    }

    /// 空白・カンマ区切りの数の並び。1 つでも読めなければ、読めた所までと `false`。
    static func numbers(_ text: String) -> ([Double], Bool) {
        var scanner = SVGScanner(text)
        var out: [Double] = []
        scanner.skipSpace()
        while !scanner.atEnd {
            guard let n = scanner.number() else { return (out, false) }
            out.append(n)
            scanner.skipCommaSpace()
        }
        return (out, true)
    }

    /// `transform` の値。読めなければ `nil`（属性が無いものとして扱う）。
    static func transform(_ text: String) -> Matrix? {
        let s = Array(text.utf8)
        var i = 0
        var result = Matrix.identity
        func skip() {
            while i < s.count && (SVGScanner.isSpace(s[i]) || s[i] == UInt8(ascii: ",")) { i += 1 }
        }
        func isLetter(_ c: UInt8) -> Bool { (c >= 0x61 && c <= 0x7A) || (c >= 0x41 && c <= 0x5A) }
        skip()
        while i < s.count {
            let nameStart = i
            while i < s.count && isLetter(s[i]) { i += 1 }
            let name = SVGXML.string(s[nameStart..<i])
            while i < s.count && SVGScanner.isSpace(s[i]) { i += 1 }
            guard i < s.count, s[i] == UInt8(ascii: "(") else { return nil }
            guard let close = s[i...].firstIndex(of: UInt8(ascii: ")")) else { return nil }
            let (args, ok) = numbers(SVGXML.string(s[(i + 1)..<close]))
            guard ok else { return nil }
            let m: Matrix?
            switch name {
            case "matrix":
                m = args.count == 6 ? Matrix(a: args[0], b: args[1], c: args[2], d: args[3], e: args[4], f: args[5]) : nil
            case "translate":
                m = args.count == 1 ? translate(args[0], 0) : args.count == 2 ? translate(args[0], args[1]) : nil
            case "scale":
                m = args.count == 1
                    ? Matrix(a: args[0], b: 0, c: 0, d: args[0], e: 0, f: 0)
                    : args.count == 2 ? Matrix(a: args[0], b: 0, c: 0, d: args[1], e: 0, f: 0) : nil
            case "rotate":
                if args.count == 1 {
                    m = rotate(args[0])
                } else if args.count == 3 {
                    m = translate(args[1], args[2]) * rotate(args[0]) * translate(-args[1], -args[2])
                } else {
                    m = nil
                }
            case "skewX":
                m = args.count == 1 ? Matrix(a: 1, b: 0, c: tan(args[0] * Double.pi / 180.0), d: 1, e: 0, f: 0) : nil
            case "skewY":
                m = args.count == 1 ? Matrix(a: 1, b: tan(args[0] * Double.pi / 180.0), c: 0, d: 1, e: 0, f: 0) : nil
            default:
                m = nil
            }
            guard let m else { return nil }
            result = result * m
            i = close + 1
            skip()
        }
        return result
    }

    static func translate(_ x: Double, _ y: Double) -> Matrix { Matrix(a: 1, b: 0, c: 0, d: 1, e: x, f: y) }

    private static func rotate(_ degrees: Double) -> Matrix {
        let r = degrees * Double.pi / 180.0
        let c = cos(r)
        let s = sin(r)
        return Matrix(a: c, b: s, c: -s, d: c, e: 0, f: 0)
    }

    /// `viewBox`（4 つの数）。幅・高さが 0 以下かは呼び出し側が見る（0 は描かない、負は読めない値）。
    static func viewBox(_ text: String) -> SVGDocument.Rect? {
        let (n, ok) = numbers(text)
        guard ok, n.count == 4 else { return nil }
        return SVGDocument.Rect(x: n[0], y: n[1], width: n[2], height: n[3])
    }

    /// `box` を幅 `width`・高さ `height` に `ratio` で合わせる行列。大きさが 0 以下・数でなければ単位行列。
    static func fit(_ box: SVGDocument.Rect, _ ratio: SVGDocument.AspectRatio, _ width: Double, _ height: Double) -> Matrix {
        guard width > 0, height > 0, width.isFinite, height.isFinite else { return .identity }
        guard box.width > 0, box.height > 0 else { return .identity }
        let sx = width / box.width
        let sy = height / box.height
        if ratio.align == .none { return Matrix(a: sx, b: 0, c: 0, d: sy, e: -box.x * sx, f: -box.y * sy) }
        let s = ratio.slice ? max(sx, sy) : min(sx, sy)
        let tx = -box.x * s + (width - box.width * s) * ratio.align.fx
        let ty = -box.y * s + (height - box.height * s) * ratio.align.fy
        return Matrix(a: s, b: 0, c: 0, d: s, e: tx, f: ty)
    }

    /// SVG の空白で分ける（空の語は捨てる）。バイトで分ける（`split`）。
    static func words(_ text: String) -> [String] {
        Array(text.utf8).split(whereSeparator: SVGScanner.isSpace).map { SVGXML.string($0) }
    }

    /// `preserveAspectRatio`。
    static func aspectRatio(_ text: String) -> SVGDocument.AspectRatio? {
        var w = words(trim(text))
        if w.first == "defer" { w.removeFirst() }
        guard let first = w.first, let align = SVGDocument.Align.allCases.first(where: { $0.rawValue == first }) else { return nil }
        let slice: Bool
        switch w.count > 1 ? w[1] : nil {
        case nil, "meet": slice = false
        case "slice": slice = true
        default: return nil
        }
        if w.count > 2 { return nil }
        return SVGDocument.AspectRatio(align: align, slice: slice)
    }

    // MARK: - 色

    /// 0〜255 に丸める（0.5 は上へ）。両 OS で同じ丸め。
    static func channel(_ value: Double) -> Int {
        Int((min(max(value, 0), 255) + 0.5).rounded(.down))
    }

    /// CSS の色。`#rgb`・`#rgba`・`#rrggbb`・`#rrggbbaa`・`rgb()`・`rgba()`・`hsl()`・`hsla()`・色の名前（大文字小文字は問わない）・
    /// `transparent`。`currentColor`・`none` はここでは読まない（呼び出し側）。
    static func color(_ text: String) -> Color? {
        let t = Array(trim(text).utf8)
        if t.first == UInt8(ascii: "#") { return hex(SVGXML.string(t.dropFirst())) }
        let lowerText = SVGXML.string(t).asciiLowercased
        let lower = Array(lowerText.utf8)
        if lowerText == "transparent" { return Color(red: 0, green: 0, blue: 0, alpha: 0) }
        if let open = lower.firstIndex(of: UInt8(ascii: "(")), open > 0, lower.last == UInt8(ascii: ")") {
            let name = trim(SVGXML.string(lower[..<open]))
            let body = SVGXML.string(lower[(open + 1)..<(lower.count - 1)])
            return function(name, body)
        }
        guard let value = named[lowerText] else { return nil }
        return hex(value)
    }

    private static func hex(_ digits: String) -> Color? {
        var v: [Int] = []
        for c in digits.utf8 {
            switch c {
            case 0x30...0x39: v.append(Int(c) - 0x30)
            case 0x61...0x66: v.append(Int(c) - 0x61 + 10)
            case 0x41...0x46: v.append(Int(c) - 0x41 + 10)
            default: return nil
            }
        }
        switch v.count {
        case 3, 4: return Color(red: v[0] * 17, green: v[1] * 17, blue: v[2] * 17, alpha: v.count == 4 ? v[3] * 17 : 255)
        case 6, 8:
            return Color(
                red: v[0] * 16 + v[1], green: v[2] * 16 + v[3], blue: v[4] * 16 + v[5],
                alpha: v.count == 8 ? v[6] * 16 + v[7] : 255
            )
        default: return nil
        }
    }

    /// `rgb(…)`・`hsl(…)`。カンマ区切りと、空白区切り + `/ 不透明度` の両方。
    private static func function(_ name: String, _ body: String) -> Color? {
        let slash = split(Array(body.utf8), UInt8(ascii: "/")).map { SVGXML.string($0) }
        if slash.count > 2 { return nil }
        let main = trim(slash[0])
        let isComma = main.utf8.contains(UInt8(ascii: ","))
        let raw = isComma ? split(Array(main.utf8), UInt8(ascii: ",")).map { SVGXML.string($0) } : words(main)
        let tokens = raw.map(trim).filter { !$0.isEmpty }
        let alphaText: String?
        if slash.count == 2 {
            alphaText = trim(slash[1])
        } else if tokens.count == 4 && isComma {
            alphaText = tokens[3]
        } else {
            alphaText = nil
        }
        let channels = (alphaText != nil && slash.count == 1) ? Array(tokens.dropLast()) : tokens
        guard channels.count == 3 else { return nil }
        var alpha = 1.0
        if let alphaText {
            guard let a = numberOrPercent(alphaText) else { return nil }
            alpha = a
        }
        let a = channel(min(max(alpha, 0), 1) * 255.0)
        switch name {
        case "rgb", "rgba":
            var v: [Double] = []
            for token in channels {
                if token.utf8.last == UInt8(ascii: "%") {
                    guard let p = numberOrPercent(token) else { return nil }
                    v.append(p * 255.0)
                } else {
                    guard let n = plainNumber(token) else { return nil }
                    v.append(n)
                }
            }
            return Color(red: channel(v[0]), green: channel(v[1]), blue: channel(v[2]), alpha: a)
        case "hsl", "hsla":
            let h0 = Array(channels[0].utf8)
            let hText = h0.count >= 3 && Array(h0.suffix(3)) == Array("deg".utf8) ? SVGXML.string(h0.dropLast(3)) : channels[0]
            guard let h = plainNumber(hText) else { return nil }
            guard channels[1].utf8.last == UInt8(ascii: "%"), channels[2].utf8.last == UInt8(ascii: "%"),
                  let sat0 = numberOrPercent(channels[1]), let light0 = numberOrPercent(channels[2]) else { return nil }
            let (r, g, b) = hslToRgb(h, min(max(sat0, 0), 1), min(max(light0, 0), 1))
            return Color(red: channel(r * 255.0), green: channel(g * 255.0), blue: channel(b * 255.0), alpha: a)
        default:
            return nil
        }
    }

    private static func hslToRgb(_ hue: Double, _ s: Double, _ l: Double) -> (Double, Double, Double) {
        let h = (hue.truncatingRemainder(dividingBy: 360.0) + 360.0).truncatingRemainder(dividingBy: 360.0) / 360.0
        if s == 0 { return (l, l, l) }
        let q = l < 0.5 ? l * (1 + s) : l + s - l * s
        let p = 2 * l - q
        func component(_ t0: Double) -> Double {
            var t = t0
            if t < 0 { t += 1.0 }
            if t > 1 { t -= 1.0 }
            if t < 1.0 / 6.0 { return p + (q - p) * 6.0 * t }
            if t < 0.5 { return q }
            if t < 2.0 / 3.0 { return p + (q - p) * (2.0 / 3.0 - t) * 6.0 }
            return p
        }
        return (component(h + 1.0 / 3.0), component(h), component(h - 1.0 / 3.0))
    }

    /// 対角の長さ（`%` の長さのうち、横でも縦でもないもの。r・stroke-width など）。
    static func diagonal(_ w: Double, _ h: Double) -> Double { ((w * w + h * h) / 2.0).squareRoot() }

    /// CSS の色の名前（148 個）。Kotlin の `SvgValues.NAMED` と同じ文字列。
    static let named: [String: String] = {
        var out: [String: String] = [:]
        for entry in namedText.split(separator: ",") {
            let parts = entry.split(separator: ":")
            if parts.count == 2 { out[String(parts[0])] = String(parts[1]) }
        }
        return out
    }()

    private static let namedText = """
    aliceblue:f0f8ff,antiquewhite:faebd7,aqua:00ffff,aquamarine:7fffd4,azure:f0ffff,beige:f5f5dc,\
    bisque:ffe4c4,black:000000,blanchedalmond:ffebcd,blue:0000ff,blueviolet:8a2be2,brown:a52a2a,\
    burlywood:deb887,cadetblue:5f9ea0,chartreuse:7fff00,chocolate:d2691e,coral:ff7f50,\
    cornflowerblue:6495ed,cornsilk:fff8dc,crimson:dc143c,cyan:00ffff,darkblue:00008b,darkcyan:008b8b,\
    darkgoldenrod:b8860b,darkgray:a9a9a9,darkgreen:006400,darkgrey:a9a9a9,darkkhaki:bdb76b,\
    darkmagenta:8b008b,darkolivegreen:556b2f,darkorange:ff8c00,darkorchid:9932cc,darkred:8b0000,\
    darksalmon:e9967a,darkseagreen:8fbc8f,darkslateblue:483d8b,darkslategray:2f4f4f,\
    darkslategrey:2f4f4f,darkturquoise:00ced1,darkviolet:9400d3,deeppink:ff1493,deepskyblue:00bfff,\
    dimgray:696969,dimgrey:696969,dodgerblue:1e90ff,firebrick:b22222,floralwhite:fffaf0,\
    forestgreen:228b22,fuchsia:ff00ff,gainsboro:dcdcdc,ghostwhite:f8f8ff,gold:ffd700,goldenrod:daa520,\
    gray:808080,green:008000,greenyellow:adff2f,grey:808080,honeydew:f0fff0,hotpink:ff69b4,\
    indianred:cd5c5c,indigo:4b0082,ivory:fffff0,khaki:f0e68c,lavender:e6e6fa,lavenderblush:fff0f5,\
    lawngreen:7cfc00,lemonchiffon:fffacd,lightblue:add8e6,lightcoral:f08080,lightcyan:e0ffff,\
    lightgoldenrodyellow:fafad2,lightgray:d3d3d3,lightgreen:90ee90,lightgrey:d3d3d3,lightpink:ffb6c1,\
    lightsalmon:ffa07a,lightseagreen:20b2aa,lightskyblue:87cefa,lightslategray:778899,\
    lightslategrey:778899,lightsteelblue:b0c4de,lightyellow:ffffe0,lime:00ff00,limegreen:32cd32,\
    linen:faf0e6,magenta:ff00ff,maroon:800000,mediumaquamarine:66cdaa,mediumblue:0000cd,\
    mediumorchid:ba55d3,mediumpurple:9370db,mediumseagreen:3cb371,mediumslateblue:7b68ee,\
    mediumspringgreen:00fa9a,mediumturquoise:48d1cc,mediumvioletred:c71585,midnightblue:191970,\
    mintcream:f5fffa,mistyrose:ffe4e1,moccasin:ffe4b5,navajowhite:ffdead,navy:000080,oldlace:fdf5e6,\
    olive:808000,olivedrab:6b8e23,orange:ffa500,orangered:ff4500,orchid:da70d6,palegoldenrod:eee8aa,\
    palegreen:98fb98,paleturquoise:afeeee,palevioletred:db7093,papayawhip:ffefd5,peachpuff:ffdab9,\
    peru:cd853f,pink:ffc0cb,plum:dda0dd,powderblue:b0e0e6,purple:800080,rebeccapurple:663399,red:ff0000,\
    rosybrown:bc8f8f,royalblue:4169e1,saddlebrown:8b4513,salmon:fa8072,sandybrown:f4a460,\
    seagreen:2e8b57,seashell:fff5ee,sienna:a0522d,silver:c0c0c0,skyblue:87ceeb,slateblue:6a5acd,\
    slategray:708090,slategrey:708090,snow:fffafa,springgreen:00ff7f,steelblue:4682b4,tan:d2b48c,\
    teal:008080,thistle:d8bfd8,tomato:ff6347,turquoise:40e0d0,violet:ee82ee,wheat:f5deb3,white:ffffff,\
    whitesmoke:f5f5f5,yellow:ffff00,yellowgreen:9acd32
    """
}

extension String {
    /// ASCII の英字だけを小文字にする（キーワード・色の名前に使う。Unicode の大文字小文字の規則は両 OS でずれうるので使わない）。
    var asciiLowercased: String {
        guard utf8.contains(where: { $0 >= 0x41 && $0 <= 0x5A }) else { return self }
        return String(decoding: utf8.map { $0 >= 0x41 && $0 <= 0x5A ? $0 + 32 : $0 }, as: UTF8.self)
    }
}
