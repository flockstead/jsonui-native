import Foundation

/// XML の木から `SVGDocument` を組み立てる。スタイルの継承（表示の属性 < `style` 要素 < `style` 属性）・`use`・
/// グラデーションと切り抜きの参照・基本図形をここで解く。Kotlin の `SvgBuilder` と同じ規則。
final class SVGBuilder {
    typealias Doc = SVGDocument
    typealias Matrix = SVGDocument.Matrix
    typealias Color = SVGDocument.Color
    typealias Issue = SVGDocument.Issue
    typealias Node = SVGDocument.Node
    typealias Rect = SVGDocument.Rect
    typealias Segment = SVGDocument.PathSegment

    private let root: SVGXMLElement
    private let currentColor: Color
    private var issues: [Issue] = []
    /// 報告済みの「種類|何が」。UTF-8 のバイト列で持つ（`String` の `==` は正規化して比べ、Kotlin とずれるので）。
    private var reported: Set<[UInt8]> = []
    /// id から要素。UTF-8 のバイト列で引く（NFC と NFD の id を別のものとして扱う。Kotlin と同じ）。
    private var ids: [[UInt8]: SVGXMLElement] = [:]
    private var rules: [SVGCSS.Rule] = []
    private var vpW = 0.0
    private var vpH = 0.0
    private var nodeCount = 0
    private var segmentCount = 0
    private var stopped = false
    private var useStack: [SVGXMLElement] = []
    private var work = 0
    private var depth = 0
    private var declarationCache: [ObjectIdentifier: [String: String]] = [:]

    private static let maxUseDepth = 16
    /// 要素を見る回数の上限（`visit`）。
    private static let maxWork = 100_000
    /// 描くときの入れ子の深さの上限（要素の入れ子と `use` を合わせたもの）。
    private static let maxRenderDepth = 128
    /// 報告の数の上限。
    private static let maxIssues = 100
    /// 描く要素。
    private static let rendered: Set<String> = ["g", "a", "svg", "switch", "use", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]
    private static let shapes: Set<String> = ["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]
    /// 黙って描かない要素（参照されて使うもの・説明）。
    private static let silent: Set<String> = [
        "defs", "title", "desc", "metadata", "style", "linearGradient", "radialGradient", "stop",
        "clipPath", "symbol", "mask", "pattern", "marker", "filter",
    ]
    /// 表示の属性として読む名前。
    private static let properties: Set<String> = [
        "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap",
        "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "color", "opacity",
        "display", "visibility", "clip-path", "clip-rule", "mask", "filter", "stop-color", "stop-opacity",
        "marker", "marker-start", "marker-mid", "marker-end",
    ]

    /// 継承するスタイル。
    private struct Style {
        var fill: PaintValue
        var fillOpacity: Double
        var fillRule: Doc.FillRule
        var stroke: PaintValue
        var strokeWidth: Double
        var strokeOpacity: Double
        var cap: Doc.LineCap
        var join: Doc.LineJoin
        var miterLimit: Double
        var dashes: [Double]
        var dashOffset: Double
        var color: Color
        var visible: Bool
        var clipRule: Doc.FillRule
    }

    /// 塗りの指定（まだ解いていないもの）。
    private indirect enum PaintValue {
        case none
        case current
        case solid(Color)
        case url(String, fallback: PaintValue?)
    }

    /// 一番外の `width`・`height`。
    private enum Dimension {
        case absent
        case value(Double)
        case disabled
    }

    private init(root: SVGXMLElement, currentColor: Color) {
        self.root = root
        self.currentColor = currentColor
    }

    static func parse(_ data: Data, currentColor: Color) -> Doc.ParseResult {
        if data.count > Doc.maxBytes {
            return Doc.ParseResult(document: nil, issues: [Issue(code: .tooLarge, location: "", detail: "bytes")])
        }
        let root: SVGXMLElement
        do {
            root = try SVGXML.parse(utf8(data))
        } catch let error as SVGXMLError {
            return Doc.ParseResult(document: nil, issues: [Issue(code: error.code, location: "", detail: error.detail)])
        } catch {
            return Doc.ParseResult(document: nil, issues: [Issue(code: .invalidXml, location: "", detail: "\(error)")])
        }
        if root.name != "svg" {
            return Doc.ParseResult(document: nil, issues: [Issue(code: .notSvg, location: root.location.description, detail: root.name)])
        }
        return SVGBuilder(root: root, currentColor: currentColor).build()
    }

    /// バイト列を UTF-8 のバイト列にする。UTF-8 の BOM は外し、UTF-16 の BOM があれば UTF-16 で読む。
    private static func utf8(_ data: Data) -> [UInt8] {
        let bytes = [UInt8](data)
        if bytes.starts(with: [0xEF, 0xBB, 0xBF]) { return Array(bytes.dropFirst(3)) }
        if bytes.starts(with: [0xFE, 0xFF]) || bytes.starts(with: [0xFF, 0xFE]) {
            let bigEndian = bytes[0] == 0xFE
            var units: [UInt16] = []
            var i = 2
            while i + 1 < bytes.count {
                let hi = UInt16(bytes[bigEndian ? i : i + 1])
                let lo = UInt16(bytes[bigEndian ? i + 1 : i])
                units.append(hi << 8 | lo)
                i += 2
            }
            return Array(String(decoding: units, as: UTF16.self).utf8)
        }
        return bytes
    }

    private func report(_ code: Issue.Code, _ location: SVGLocation, _ detail: String) {
        if issues.count >= SVGBuilder.maxIssues { return }
        if reported.insert(Array((code.rawValue + "|" + detail).utf8)).inserted {
            issues.append(Issue(code: code, location: location.description, detail: detail))
        }
    }

    /// 要素を 1 つ見るたびに数える。`use` の扇形（同じものを何度も参照する入れ子）で見る回数が膨らむので、
    /// `maxWork` を超えたら、描くものの数（`SVGDocument.maxNodes`）に届いていなくても止める。
    private func visit(_ e: SVGXMLElement) -> Bool {
        if stopped { return false }
        work += 1
        if work > SVGBuilder.maxWork {
            report(.tooLarge, e.location, "work")
            stopped = true
            return false
        }
        return true
    }

    /// `#` で始まる参照の行き先。
    private func target(_ href: String) -> SVGXMLElement? {
        let b = Array(href.utf8)
        guard b.first == UInt8(ascii: "#") else { return nil }
        return ids[Array(b.dropFirst())]
    }

    private static func walk(_ e: SVGXMLElement, _ visit: (SVGXMLElement) -> Void) {
        visit(e)
        for c in e.children { walk(c, visit) }
    }

    private func build() -> Doc.ParseResult {
        SVGBuilder.walk(root) { e in
            if let id = e.attributes["id"], ids[Array(id.utf8)] == nil { ids[Array(id.utf8)] = e }
            if e.name == "style" && (e.attributes["type"] ?? "text/css") == "text/css" {
                var unsupported: [String] = []
                let sheet = SVGCSS.parse(e.text, firstOrder: rules.count, limit: SVGCSS.maxRules - rules.count, unsupported: &unsupported)
                rules.append(contentsOf: sheet.rules)
                if sheet.overflow { report(.tooLarge, e.location, "rules") }
                for selector in unsupported { report(.unsupported, e.location, "selector \(selector)") }
            }
        }
        rules.sort { ($0.selector.specificity, $0.order) < ($1.selector.specificity, $1.order) }

        let viewBox = self.viewBox(root)
        // 幅か高さが 0 の viewBox は、描かない（SVG の決まり）。
        if let viewBox, viewBox.width == 0 || viewBox.height == 0 { return Doc.ParseResult(document: nil, issues: issues) }
        let w = dimension("width")
        let h = dimension("height")
        var wv: Double?
        var hv: Double?
        switch w {
        case .disabled: return Doc.ParseResult(document: nil, issues: issues)
        case let .value(v): wv = v
        case .absent: break
        }
        switch h {
        case .disabled: return Doc.ParseResult(document: nil, issues: issues)
        case let .value(v): hv = v
        case .absent: break
        }
        let width: Double
        let height: Double
        if let wv, let hv {
            width = wv
            height = hv
        } else if let viewBox, let wv {
            width = wv
            height = wv * viewBox.height / viewBox.width
        } else if let viewBox, let hv {
            width = hv * viewBox.width / viewBox.height
            height = hv
        } else if let viewBox {
            width = viewBox.width
            height = viewBox.height
        } else {
            width = wv ?? 300
            height = hv ?? 150
        }
        var ratio = Doc.AspectRatio(align: .xMidYMid, slice: false)
        if let text = root.attributes["preserveAspectRatio"] {
            if let r = SVGValues.aspectRatio(text) { ratio = r } else { report(.invalidValue, root.location, "preserveAspectRatio") }
        }
        vpW = viewBox?.width ?? width
        vpH = viewBox?.height ?? height

        let decls = declarations(root)
        var children: [Node] = []
        if decls["display"].map(SVGValues.trim) != "none" {
            let style = compute(defaultStyle(), decls, root)
            reportEffects(decls, root)
            children = wrap(.identity, opacity(decls, root), decls, root, self.children(root, style))
        }
        let doc = Doc(width: width, height: height, viewBox: viewBox, preserveAspectRatio: ratio, children: children)
        return Doc.ParseResult(document: doc, issues: issues)
    }

    /// 一番外の `width`・`height`。無い・`auto`・`%` は `absent`、0 以下は `disabled`（描かない）。
    private func dimension(_ name: String) -> Dimension {
        guard let raw = root.attributes[name] else { return .absent }
        let text = SVGValues.trim(raw)
        if text == "auto" || text.utf8.last == UInt8(ascii: "%") { return .absent }
        guard let value = SVGValues.length(text, percentBase: 0) else {
            report(.invalidValue, root.location, name)
            return .absent
        }
        if value <= 0 {
            report(.invalidValue, root.location, name)
            return .disabled
        }
        return .value(value)
    }

    /// `viewBox`。無い・読めない・幅か高さが負のときは `nil`（後の 2 つは報告）。幅か高さが 0 なら、そのまま返す（呼び出し側が描かない）。
    private func viewBox(_ e: SVGXMLElement) -> Rect? {
        guard let text = e.attributes["viewBox"] else { return nil }
        guard let box = SVGValues.viewBox(text), box.width >= 0, box.height >= 0 else {
            report(.invalidValue, e.location, "viewBox")
            return nil
        }
        if box.width == 0 || box.height == 0 { report(.invalidValue, e.location, "viewBox") }
        return box
    }

    private func defaultStyle() -> Style {
        Style(
            fill: .solid(Color(red: 0, green: 0, blue: 0)), fillOpacity: 1, fillRule: .nonZero,
            stroke: .none, strokeWidth: 1, strokeOpacity: 1, cap: .butt, join: .miter, miterLimit: 4,
            dashes: [], dashOffset: 0, color: currentColor, visible: true, clipRule: .nonZero
        )
    }

    // MARK: - スタイル

    /// 表示の属性 < `style` 要素の規則（詳細度・書いた順）< `style` 属性。
    private func declarations(_ e: SVGXMLElement) -> [String: String] {
        if let cached = declarationCache[ObjectIdentifier(e)] { return cached }
        var out: [String: String] = [:]
        for key in e.attributeNames where SVGBuilder.properties.contains(key) {
            if let value = e.attributes[key] { out[key] = SVGValues.trim(value) }
        }
        if !rules.isEmpty {
            let own = SVGCSS.classList(e)
            for rule in rules where rule.selector.matches(e, ownClasses: own) {
                for (k, v) in rule.declarations { out[k] = v }
            }
        }
        if let style = e.attributes["style"] {
            for (k, v) in SVGCSS.declarations(style) { out[k] = v }
        }
        declarationCache[ObjectIdentifier(e)] = out
        return out
    }

    private func compute(_ parent: Style, _ decls: [String: String], _ e: SVGXMLElement) -> Style {
        var s = parent
        func read<T>(_ name: String, _ parse: (String) -> T?) -> T? {
            guard let value = decls[name], value != "inherit" else { return nil }
            if let v = parse(value) { return v }
            report(.invalidValue, e.location, name)
            return nil
        }
        if let v = read("color", { $0.asciiLowercased == "currentcolor" ? parent.color : SVGValues.color($0) }) { s.color = v }
        if let v = read("fill", paint) { s.fill = v }
        if let v = read("stroke", paint) { s.stroke = v }
        if let v = read("fill-opacity", opacityValue) { s.fillOpacity = v }
        if let v = read("stroke-opacity", opacityValue) { s.strokeOpacity = v }
        if let v = read("fill-rule", { Doc.FillRule(rawValue: $0) }) { s.fillRule = v }
        if let v = read("clip-rule", { Doc.FillRule(rawValue: $0) }) { s.clipRule = v }
        if let v = read("stroke-width", { text -> Double? in
            guard let w = SVGValues.length(text, percentBase: self.diagonal()), w >= 0 else { return nil }
            return w
        }) { s.strokeWidth = v }
        if let v = read("stroke-linecap", { Doc.LineCap(rawValue: $0) }) { s.cap = v }
        if let v = read("stroke-linejoin", { text -> Doc.LineJoin? in
            text == "miter-clip" || text == "arcs" ? .miter : Doc.LineJoin(rawValue: text)
        }) { s.join = v }
        if let v = read("stroke-miterlimit", { text -> Double? in
            guard let n = SVGValues.plainNumber(text), n >= 1 else { return nil }
            return n
        }) { s.miterLimit = v }
        if let v = read("stroke-dasharray", dashes) { s.dashes = v }
        if let v = read("stroke-dashoffset", { SVGValues.length($0, percentBase: self.diagonal()) }) { s.dashOffset = v }
        if let v = read("visibility", { text -> Bool? in
            switch text {
            case "visible": return true
            case "hidden", "collapse": return false
            default: return nil
            }
        }) { s.visible = v }
        return s
    }

    private func opacityValue(_ text: String) -> Double? {
        SVGValues.numberOrPercent(text).map { min(max($0, 0), 1) }
    }

    private func dashes(_ text: String) -> [Double]? {
        if text == "none" { return [] }
        let parts = SVGValues.words(SVGXML.string(text.utf8.map { $0 == UInt8(ascii: ",") ? UInt8(ascii: " ") : $0 }))
        if parts.isEmpty { return nil }
        var values: [Double] = []
        for part in parts {
            guard let v = SVGValues.length(part, percentBase: diagonal()), v >= 0 else { return nil }
            values.append(v)
        }
        if values.allSatisfy({ $0 == 0 }) { return [] }
        return values.count % 2 == 1 ? values + values : values
    }

    private func paint(_ text: String) -> PaintValue? {
        let t = SVGValues.trim(text)
        if t == "none" { return PaintValue.none }
        if t.asciiLowercased == "currentcolor" { return .current }
        let b = Array(t.utf8)
        if b.starts(with: Array("url(".utf8)) {
            guard let close = b.firstIndex(of: UInt8(ascii: ")")) else { return nil }
            let inner = trimQuotes(SVGValues.trim(SVGXML.string(b[4..<close])))
            let rest = SVGValues.trim(SVGXML.string(b[(close + 1)...]))
            var fallback: PaintValue?
            if !rest.isEmpty {
                guard let f = paint(rest) else { return nil }
                if case .url = f { return nil }
                fallback = f
            }
            let ib = Array(inner.utf8)
            return .url(ib.first == UInt8(ascii: "#") ? SVGXML.string(ib.dropFirst()) : inner, fallback: fallback)
        }
        return SVGValues.color(t).map { .solid($0) }
    }

    private func trimQuotes(_ s: String) -> String {
        var t = Array(s.utf8)[...]
        func isQuote(_ c: UInt8) -> Bool { c == UInt8(ascii: "\"") || c == UInt8(ascii: "'") }
        while let f = t.first, isQuote(f) { t = t.dropFirst() }
        while let l = t.last, isQuote(l) { t = t.dropLast() }
        return SVGXML.string(t)
    }

    /// 継承しない `opacity`。
    private func opacity(_ decls: [String: String], _ e: SVGXMLElement) -> Double {
        guard let text = decls["opacity"] else { return 1 }
        if let v = opacityValue(text) { return v }
        report(.invalidValue, e.location, "opacity")
        return 1
    }

    /// 描かない効果（マスク・フィルタ・マーカー）を報告する。中身はそのまま描く。
    private func reportEffects(_ decls: [String: String], _ e: SVGXMLElement) {
        for name in ["mask", "filter", "marker", "marker-start", "marker-mid", "marker-end"] {
            guard let value = decls[name], value != "none" else { continue }
            report(.unsupported, e.location, String(name.split(separator: "-").first ?? Substring(name)))
        }
    }

    private func diagonal() -> Double { SVGValues.diagonal(vpW, vpH) }

    private func length(_ e: SVGXMLElement, _ name: String, _ base: Double, _ fallback: Double = 0) -> Double {
        guard let text = e.attributes[name] else { return fallback }
        if let v = SVGValues.length(text, percentBase: base) { return v }
        report(.invalidValue, e.location, name)
        return fallback
    }

    // MARK: - 要素

    private func children(_ e: SVGXMLElement, _ style: Style) -> [Node] {
        e.children.flatMap { element($0, style) }
    }

    /// 名前空間付きの名前（`sodipodi:namedview` など）か。バイトで見る（`:` のあとの結合文字で見落とさないように）。
    private static func isNamespaced(_ name: String) -> Bool { name.utf8.contains(UInt8(ascii: ":")) }

    private func element(_ e: SVGXMLElement, _ parent: Style) -> [Node] {
        if stopped { return [] }
        let name = e.name
        if SVGBuilder.isNamespaced(name) || SVGBuilder.silent.contains(name) { return [] }
        if !SVGBuilder.rendered.contains(name) {
            report(.unsupported, e.location, name)
            return []
        }
        if !visit(e) { return [] }
        if depth >= SVGBuilder.maxRenderDepth {
            // 入れ子の深さ（64）と use の深さ（16）を合わせると深くなりうるので、合わせた深さにも上限を置く。
            report(.tooLarge, e.location, "depth")
            stopped = true
            return []
        }
        depth += 1
        defer { depth -= 1 }
        return render(e, parent)
    }

    private func render(_ e: SVGXMLElement, _ parent: Style) -> [Node] {
        let name = e.name
        let decls = declarations(e)
        if decls["display"].map(SVGValues.trim) == "none" { return [] }
        let style = compute(parent, decls, e)
        reportEffects(decls, e)
        let transform = self.transform(e)
        let opacity = self.opacity(decls, e)
        if opacity <= 0 { return [] }
        switch name {
        case "g", "a":
            return wrap(transform, opacity, decls, e, children(e, style))
        case "switch":
            // 描く対象になりうる最初の子（title・desc などの説明、名前空間付き、foreignObject、requiredExtensions 付きは選ばない）。
            let chosen = e.children.first { c in
                !SVGBuilder.isNamespaced(c.name) && !SVGBuilder.silent.contains(c.name) && c.name != "foreignObject"
                    && c.attributes["requiredExtensions"] == nil
            }
            return wrap(transform, opacity, decls, e, chosen.map { element($0, style) } ?? [])
        case "svg":
            return nested(e, style, transform, opacity, decls)
        case "use":
            return use(e, style, transform, opacity, decls)
        default:
            return shape(e, style, transform, opacity, decls)
        }
    }

    private func transform(_ e: SVGXMLElement) -> Matrix {
        guard let text = e.attributes["transform"] else { return .identity }
        if let m = SVGValues.transform(text) { return m }
        report(.invalidValue, e.location, "transform")
        return .identity
    }

    /// 中身を、変換・不透明度・切り抜きがあるときだけ `Group` に包む。
    private func wrap(_ transform: Matrix, _ opacity: Double, _ decls: [String: String], _ e: SVGXMLElement, _ children: [Node]) -> [Node] {
        if children.isEmpty { return [] }
        let clip = self.clip(decls, e) { self.bounds(children) }
        if let clip, clip.paths.isEmpty { return [] }
        if transform.isIdentity && opacity >= 1 && clip == nil { return children }
        if !count(e) { return [] }
        return [.group(Doc.Group(transform: transform, opacity: opacity, clip: clip, children: children))]
    }

    private func count(_ e: SVGXMLElement) -> Bool {
        nodeCount += 1
        if nodeCount > Doc.maxNodes {
            report(.tooLarge, e.location, "nodes")
            stopped = true
            return false
        }
        return true
    }

    private func nested(_ e: SVGXMLElement, _ style: Style, _ transform: Matrix, _ opacity: Double, _ decls: [String: String]) -> [Node] {
        let x = length(e, "x", vpW)
        let y = length(e, "y", vpH)
        let w = length(e, "width", vpW, vpW)
        let h = length(e, "height", vpH, vpH)
        if w <= 0 || h <= 0 { return [] }
        var m = transform * SVGValues.translate(x, y)
        if let box = viewBox(e) {
            if box.width == 0 || box.height == 0 { return [] }
            m = m * SVGValues.fit(box, aspectRatio(e), w, h)
        }
        return wrap(m, opacity, decls, e, children(e, style))
    }

    private func aspectRatio(_ e: SVGXMLElement) -> Doc.AspectRatio {
        e.attributes["preserveAspectRatio"].flatMap(SVGValues.aspectRatio) ?? Doc.AspectRatio(align: .xMidYMid, slice: false)
    }

    private func reference(_ e: SVGXMLElement) -> SVGXMLElement? {
        guard let href = e.attributes["href"] ?? e.attributes["xlink:href"] else { return nil }
        let target = self.target(href)
        if target == nil { report(.brokenReference, e.location, href) }
        return target
    }

    private func use(_ e: SVGXMLElement, _ style: Style, _ transform: Matrix, _ opacity: Double, _ decls: [String: String]) -> [Node] {
        guard let target = reference(e) else { return [] }
        if useStack.contains(where: { $0 === target }) || useStack.count >= SVGBuilder.maxUseDepth || isAncestor(target, e) {
            report(.invalidValue, e.location, "use")
            return []
        }
        let x = length(e, "x", vpW)
        let y = length(e, "y", vpH)
        useStack.append(target)
        let inner = target.name == "symbol" ? symbol(target, e, style) : element(target, style)
        useStack.removeLast()
        return wrap(transform * SVGValues.translate(x, y), opacity, decls, e, inner)
    }

    /// `target` が `e` 自身か、その祖先（自分を含むものを `use` すると無限に続く）。
    private func isAncestor(_ target: SVGXMLElement, _ e: SVGXMLElement) -> Bool {
        e.location.isWithin(target.location)
    }

    private func symbol(_ target: SVGXMLElement, _ use: SVGXMLElement, _ style: Style) -> [Node] {
        let decls = declarations(target)
        if decls["display"].map(SVGValues.trim) == "none" { return [] }
        let own = compute(style, decls, target)
        let kids = children(target, own)
        guard let box = viewBox(target) else {
            return wrap(.identity, opacity(decls, target), decls, target, kids)
        }
        if box.width == 0 || box.height == 0 { return [] }
        let w = length(use, "width", vpW, vpW)
        let h = length(use, "height", vpH, vpH)
        if w <= 0 || h <= 0 { return [] }
        return wrap(SVGValues.fit(box, aspectRatio(target), w, h), opacity(decls, target), decls, target, kids)
    }

    /// 基本図形とパスの形。描かない大きさなら `nil`。
    private func geometry(_ e: SVGXMLElement) -> [Segment]? {
        let path: [Segment]
        switch e.name {
        case "path":
            guard let d = e.attributes["d"] else { return nil }
            let result = SVGPathData.parse(d)
            if !result.ok { report(.invalidValue, e.location, "d") }
            path = result.segments
        case "rect":
            let x = length(e, "x", vpW)
            let y = length(e, "y", vpH)
            let w = length(e, "width", vpW)
            let h = length(e, "height", vpH)
            if w < 0 { report(.invalidValue, e.location, "width") }
            if h < 0 { report(.invalidValue, e.location, "height") }
            if w <= 0 || h <= 0 { return nil }
            var rx = radius(e, "rx", vpW)
            var ry = radius(e, "ry", vpH)
            if rx == nil { rx = ry ?? 0 }
            if ry == nil { ry = rx }
            path = SVGPathData.rect(x, y, w, h, rx ?? 0, ry ?? 0)
        case "circle":
            let r = length(e, "r", diagonal())
            if r < 0 { report(.invalidValue, e.location, "r") }
            if r <= 0 { return nil }
            path = SVGPathData.ellipse(length(e, "cx", vpW), length(e, "cy", vpH), r, r)
        case "ellipse":
            var rx = radius(e, "rx", vpW)
            var ry = radius(e, "ry", vpH)
            if rx == nil { rx = ry }
            if ry == nil { ry = rx }
            guard let rx, let ry, rx > 0, ry > 0 else { return nil }
            path = SVGPathData.ellipse(length(e, "cx", vpW), length(e, "cy", vpH), rx, ry)
        case "line":
            let x1 = length(e, "x1", vpW)
            let y1 = length(e, "y1", vpH)
            let x2 = length(e, "x2", vpW)
            let y2 = length(e, "y2", vpH)
            path = [.move(x: x1, y: y1), .line(x: x2, y: y2)]
        case "polyline", "polygon":
            let (numbers, ok) = SVGValues.numbers(e.attributes["points"] ?? "")
            if !ok || numbers.count % 2 == 1 { report(.invalidValue, e.location, "points") }
            path = SVGPathData.poly(numbers, close: e.name == "polygon")
        default:
            return nil
        }
        if path.isEmpty { return nil }
        segmentCount += path.count
        if segmentCount > Doc.maxSegments {
            report(.tooLarge, e.location, "segments")
            stopped = true
            return nil
        }
        return path
    }

    /// `rx`・`ry`。無い・`auto`・負の値は `nil`（もう片方に合わせる）。
    private func radius(_ e: SVGXMLElement, _ name: String, _ base: Double) -> Double? {
        guard let text = e.attributes[name] else { return nil }
        if SVGValues.trim(text) == "auto" { return nil }
        guard let value = SVGValues.length(text, percentBase: base), value >= 0 else {
            report(.invalidValue, e.location, name)
            return nil
        }
        return value
    }

    private func shape(_ e: SVGXMLElement, _ style: Style, _ transform: Matrix, _ opacity: Double, _ decls: [String: String]) -> [Node] {
        guard let path = geometry(e) else { return [] }
        if !style.visible { return [] }
        var cachedBox: Rect??
        let box: () -> Rect? = {
            if let cached = cachedBox { return cached }
            let b = SVGPathData.bounds(path)
            cachedBox = .some(b)
            return b
        }
        var fill: Doc.Fill?
        if e.name != "line" && style.fillOpacity > 0, let p = resolve(style.fill, style, e, box) {
            fill = Doc.Fill(paint: p, opacity: style.fillOpacity, rule: style.fillRule)
        }
        var stroke: Doc.Stroke?
        if style.strokeWidth > 0 && style.strokeOpacity > 0, let p = resolve(style.stroke, style, e, box) {
            stroke = Doc.Stroke(
                paint: p, opacity: style.strokeOpacity, width: style.strokeWidth, cap: style.cap, join: style.join,
                miterLimit: style.miterLimit, dashes: style.dashes, dashOffset: style.dashOffset
            )
        }
        if fill == nil && stroke == nil { return [] }
        let clip = self.clip(decls, e, box)
        if let clip, clip.paths.isEmpty { return [] }
        if !count(e) { return [] }
        return [.shape(Doc.Shape(path: path, transform: transform, fill: fill, stroke: stroke, opacity: opacity, clip: clip))]
    }

    // MARK: - 塗り

    private func resolve(_ value: PaintValue, _ style: Style, _ e: SVGXMLElement, _ bounds: () -> Rect?) -> Doc.Paint? {
        switch value {
        case .none: return nil
        case .current: return .solid(style.color)
        case let .solid(color): return .solid(color)
        case let .url(id, fallback):
            let found = ids[Array(id.utf8)]
            if let target = found, target.name == "linearGradient" || target.name == "radialGradient" {
                return gradient(target, bounds)
            }
            if found?.name == "pattern" {
                report(.unsupported, e.location, "pattern")
            } else {
                report(.brokenReference, e.location, "url(#\(id))")
            }
            return fallback.flatMap { resolve($0, style, e, bounds) }
        }
    }

    private func gradient(_ target: SVGXMLElement, _ bounds: () -> Rect?) -> Doc.Paint? {
        var chain = [target]
        var current = target
        while chain.count < SVGBuilder.maxUseDepth {
            guard let href = current.attributes["href"] ?? current.attributes["xlink:href"],
                  let next = self.target(href) else { break }
            if chain.contains(where: { $0 === next }) || (next.name != "linearGradient" && next.name != "radialGradient") { break }
            chain.append(next)
            current = next
        }
        func attr(_ name: String) -> String? {
            for g in chain { if let v = g.attributes[name] { return v } }
            return nil
        }

        let stopOwner = chain.first { g in g.children.contains { $0.name == "stop" } }
        var stops: [Doc.GradientStop] = []
        for stop in stopOwner?.children ?? [] where stop.name == "stop" {
            let decls = declarations(stop)
            var offset = 0.0
            if let text = stop.attributes["offset"] {
                if let v = SVGValues.numberOrPercent(text) { offset = v } else { report(.invalidValue, stop.location, "offset") }
            }
            offset = min(max(offset, 0), 1)
            if let last = stops.last, offset < last.offset { offset = last.offset }
            var color = Color(red: 0, green: 0, blue: 0)
            if let text = decls["stop-color"] {
                if text.asciiLowercased == "currentcolor" {
                    color = currentColor
                } else if let c = SVGValues.color(text) {
                    color = c
                } else {
                    report(.invalidValue, stop.location, "stop-color")
                }
            }
            let stopOpacity = decls["stop-opacity"].flatMap(opacityValue) ?? 1
            let alpha = SVGValues.channel(Double(color.alpha) * stopOpacity)
            stops.append(Doc.GradientStop(offset: offset, color: Color(red: color.red, green: color.green, blue: color.blue, alpha: alpha)))
        }
        guard let first = stops.first, let lastStop = stops.last else { return nil }
        if stops.count == 1 { return .solid(first.color) }

        let userSpace = attr("gradientUnits") == "userSpaceOnUse"
        var gradientTransform = Matrix.identity
        if let text = attr("gradientTransform") {
            if let m = SVGValues.transform(text) { gradientTransform = m } else { report(.invalidValue, target.location, "gradientTransform") }
        }
        let spread = attr("spreadMethod").flatMap(Doc.Spread.init(rawValue:)) ?? .pad

        func coord(_ name: String, _ fallback: String, _ base: Double) -> Double {
            func read(_ text: String) -> Double? {
                userSpace ? SVGValues.length(text, percentBase: base) : SVGValues.numberOrPercent(text)
            }
            guard let text = attr(name) else { return read(fallback) ?? 0 }
            if let v = read(text) { return v }
            report(.invalidValue, target.location, name)
            return read(fallback) ?? 0
        }

        let matrix: Matrix
        if userSpace {
            matrix = gradientTransform
        } else {
            guard let box = bounds(), box.width > 0, box.height > 0 else { return nil }
            matrix = Matrix(a: box.width, b: 0, c: 0, d: box.height, e: box.x, f: box.y) * gradientTransform
        }
        if target.name == "linearGradient" {
            return .linearGradient(Doc.LinearGradient(
                x1: coord("x1", "0%", vpW), y1: coord("y1", "0%", vpH),
                x2: coord("x2", "100%", vpW), y2: coord("y2", "0%", vpH),
                stops: stops, spread: spread, transform: matrix
            ))
        }
        let cx = coord("cx", "50%", vpW)
        let cy = coord("cy", "50%", vpH)
        let r = coord("r", "50%", diagonal())
        if r < 0 {
            report(.invalidValue, target.location, "r")
            return nil
        }
        if r == 0 { return .solid(lastStop.color) }
        let fx = attr("fx") != nil ? coord("fx", "50%", vpW) : cx
        let fy = attr("fy") != nil ? coord("fy", "50%", vpH) : cy
        return .radialGradient(Doc.RadialGradient(
            cx: cx, cy: cy, r: r, fx: fx, fy: fy, fr: max(0, coord("fr", "0%", diagonal())),
            stops: stops, spread: spread, transform: matrix
        ))
    }

    // MARK: - 切り抜き

    /// `clip-path`。指定が無い・読めない・行き先が無いときは `nil`（切り抜かない）。中身が空の `Clip` は何も描かない。
    private func clip(_ decls: [String: String], _ e: SVGXMLElement, _ bounds: () -> Rect?) -> Doc.Clip? {
        guard let raw = decls["clip-path"] else { return nil }
        let text = SVGValues.trim(raw)
        if text == "none" { return nil }
        let b = Array(text.utf8)
        guard b.starts(with: Array("url(".utf8)), b.last == UInt8(ascii: ")") else {
            report(.unsupported, e.location, "clip-path")
            return nil
        }
        let inner = trimQuotes(SVGValues.trim(SVGXML.string(b[4..<(b.count - 1)])))
        let target = self.target(inner)
        guard let target, target.name == "clipPath" else {
            report(.brokenReference, e.location, "url(\(inner))")
            return nil
        }
        if let nested = declarations(target)["clip-path"], nested != "none" {
            report(.unsupported, target.location, "clip-path")
        }
        var base = transform(target)
        if target.attributes["clipPathUnits"] == "objectBoundingBox" {
            guard let box = bounds() else { return Doc.Clip(paths: []) }
            base = Matrix(a: box.width, b: 0, c: 0, d: box.height, e: box.x, f: box.y) * base
        }
        let style = compute(defaultStyle(), declarations(target), target)
        return Doc.Clip(paths: target.children.flatMap { clipChild($0, style, base) })
    }

    private func clipChild(_ e: SVGXMLElement, _ parent: Style, _ base: Matrix) -> [Doc.ClipPath] {
        if stopped || SVGBuilder.isNamespaced(e.name) || SVGBuilder.silent.contains(e.name) { return [] }
        if !visit(e) { return [] }
        let decls = declarations(e)
        if decls["display"].map(SVGValues.trim) == "none" { return [] }
        let style = compute(parent, decls, e)
        let m = base * transform(e)
        switch e.name {
        case "path", "rect", "circle", "ellipse", "line", "polyline", "polygon":
            if !style.visible { return [] }
            guard let path = geometry(e) else { return [] }
            return [Doc.ClipPath(path: path, transform: m, rule: style.clipRule)]
        case "use":
            guard let target = reference(e) else { return [] }
            guard SVGBuilder.shapes.contains(target.name) else {
                report(.unsupported, e.location, "clipPath use")
                return []
            }
            let translated = m * SVGValues.translate(length(e, "x", vpW), length(e, "y", vpH))
            return clipChild(target, style, translated)
        default:
            report(.unsupported, e.location, e.name)
            return []
        }
    }

    // MARK: - 外接の四角

    private func bounds(_ nodes: [Node]) -> Rect? {
        var out: Rect?
        for node in nodes {
            let r: Rect?
            switch node {
            case let .shape(shape): r = SVGPathData.bounds(shape.path).map { transformRect($0, shape.transform) }
            case let .group(group): r = bounds(group.children).map { transformRect($0, group.transform) }
            }
            guard let r else { continue }
            out = out.map { union($0, r) } ?? r
        }
        return out
    }

    private func transformRect(_ r: Rect, _ m: Matrix) -> Rect {
        let corners = [(r.x, r.y), (r.x + r.width, r.y), (r.x, r.y + r.height), (r.x + r.width, r.y + r.height)]
        let xs = corners.map { m.a * $0.0 + m.c * $0.1 + m.e }
        let ys = corners.map { m.b * $0.0 + m.d * $0.1 + m.f }
        let minX = xs.min() ?? 0, minY = ys.min() ?? 0
        return Rect(x: minX, y: minY, width: (xs.max() ?? 0) - minX, height: (ys.max() ?? 0) - minY)
    }

    private func union(_ a: Rect, _ b: Rect) -> Rect {
        let minX = min(a.x, b.x), minY = min(a.y, b.y)
        return Rect(x: minX, y: minY, width: max(a.x + a.width, b.x + b.width) - minX, height: max(a.y + a.height, b.y + b.height) - minY)
    }
}
