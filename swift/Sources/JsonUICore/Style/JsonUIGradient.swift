/// グラデーションの 1 つの色と、その位置（仕様 12 節の `background` の `linear`）。
public struct JsonUIGradientStop: Sendable, Hashable {
    /// 色。
    public var color: JsonUIColor
    /// 始点からの位置（0〜1）。
    public var location: Double

    public init(color: JsonUIColor, location: Double) {
        self.color = color
        self.location = location
    }
}

/// グラデーション（仕様 12 節の `background: {linear: {colors, stops, from, to}}` と `{radial: {colors, stops, center, radius}}`。
/// `text`・`button`・`markdown`・`icon` の `color` にも書ける）。
///
/// 線形（`radial` が `nil`）は、`from` から `to` へ、枠の中の 2 点を結ぶ向きに色を変える。点は `stack` の `alignment` と同じ 9 点で、
/// `start` / `end` は書字方向に従う（右から左の画面では左右が入れ替わる）。放射状（`radial` がある）は ``JsonUIRadialGradient``。
public struct JsonUIGradient: Sendable, Hashable {
    /// 色と位置。2 つ以上、位置の小さい順。
    public var stops: [JsonUIGradientStop]
    /// 始点（線形のとき）。
    public var from: JsonUIStackAlignment
    /// 終点（線形のとき）。
    public var to: JsonUIStackAlignment
    /// 放射状の中心と大きさ。あれば放射状で、`from`・`to` は使わない。
    public var radial: JsonUIRadialGradient?

    /// `radial` があれば放射状、`nil` なら `from` から `to` への線形。
    public init(stops: [JsonUIGradientStop], from: JsonUIStackAlignment = .top, to: JsonUIStackAlignment = .bottom, radial: JsonUIRadialGradient? = nil) {
        self.stops = stops
        self.from = from
        self.to = to
        self.radial = radial
    }

    /// 色の数の上限。
    public static let maxColors = 16
}

/// 放射状のグラデーションの中心と大きさ（仕様 12 節の `{radial: {colors, stops, center, radius}}`）。
///
/// 中心から外へ色を変える。形は枠と同じ縦横比の楕円（正方形の枠なら円）で、横の半径は枠の幅 × `radius`、縦の半径は枠の高さ ×
/// `radius`（中心が真ん中で `radius` が 0.5 なら、楕円が枠の 4 辺に接する）。楕円の外は最後の色。
public struct JsonUIRadialGradient: Sendable, Hashable {
    /// 中心の横の位置。枠の書き始めの辺が 0、書き終わりの辺が 1（右から左の画面では右が 0）。
    public var x: Double
    /// 中心の縦の位置。上が 0、下が 1。
    public var y: Double
    /// 半径の、枠の幅・高さに対する割合（0 より大きく 10 以下）。
    public var radius: Double

    public init(x: Double = 0.5, y: Double = 0.5, radius: Double = JsonUIRadialGradient.defaultRadius) {
        self.x = x
        self.y = y
        self.radius = radius
    }

    /// `radius` の既定値。
    public static let defaultRadius = 0.5
    /// `radius` の上限。
    public static let maxRadius = 10.0

    /// 枠の中の中心（左上が 0、右下が 1）。右から左の画面では x を 1 - x にする。
    public func center(rightToLeft: Bool) -> (x: Double, y: Double) {
        (rightToLeft ? 1 - x : x, y)
    }
}

extension PropReader {
    /// `background`。色の文字列・`@color/…` なら色、オブジェクトならグラデーション（仕様 12 節）。どちらか一方だけが値を持つ。
    func background(_ key: String) -> (JsonUIColor?, JsonUIGradient?) {
        colorOrGradient(key, kind: "background")
    }

    /// 色の文字列・`@color/…` なら色、オブジェクトならグラデーション（`background` と同じ形。文字の `color`）。
    /// どちらか一方だけが値を持つ。`kind` は知らないキーの報告の言葉。
    func colorOrGradient(_ key: String, kind: String) -> (JsonUIColor?, JsonUIGradient?) {
        guard let value = props.exactValue(forKey: key), !value.isNull else { return (nil, nil) }
        if let object = value.objectValue { return (nil, gradient(object, at: "\(location).\(key)", kind: kind)) }
        return (color(key), nil)
    }

    private func gradient(_ object: [String: JsonValue], at: String, kind: String) -> JsonUIGradient? {
        reportUnknownKeys(object, at: at, known: ["linear", "radial"], "unknown \(kind) key")
        // JsonValue は nil を書くと null になるので、null は Optional の nil に明示して直す。
        func written(_ key: String) -> JsonValue? {
            guard let value = object.exactValue(forKey: key), !value.isNull else { return Optional<JsonValue>.none }
            return value
        }
        let linear = written("linear")
        let radial = written("radial")
        // 両方あれば線形を使い、放射状を報告する。
        if linear != nil, radial != nil { report?(JsonUIIssue(code, at: "\(at).radial", "write only one of linear and radial")) }
        if linear == nil, let radial { return radialGradient(radial, at: "\(at).radial") }
        guard let linear else {
            report?(JsonUIIssue(code, at: at, "expected a color, {linear} or {radial}"))
            return nil
        }
        let at = "\(at).linear"
        guard let fields = linear.objectValue else {
            report?(JsonUIIssue(code, at: at, "expected {colors, stops, from, to}"))
            return nil
        }
        reportUnknownKeys(fields, at: at, known: ["colors", "stops", "from", "to"], "unknown gradient key")
        let colors = gradientColors(fields.exactValue(forKey: "colors"), at: "\(at).colors")
        let pointExpected = "one of topStart, top, topEnd, start, center, end, bottomStart, bottom, bottomEnd"
        func point(_ name: String) -> JsonUIStackAlignment? {
            read(fields.exactValue(forKey: name), at: "\(at).\(name)", pointExpected) { v in
                v.stringValue.flatMap { s in JsonUIStackAlignment.allCases.first { $0.rawValue.unicodeScalars.elementsEqual(s.unicodeScalars) } }
            }
        }
        // 片方だけ書いたときは、もう片方をその反対の点にする（`from: "bottom"` だけなら下 → 上）。
        let written = (from: point("from"), to: point("to"))
        var from = written.from ?? written.to?.opposite ?? .top
        var to = written.to ?? written.from?.opposite ?? .bottom
        if from == to {
            report?(JsonUIIssue(code, at: "\(at).to", "from and to must differ"))
            (from, to) = (.top, .bottom)
        }
        guard let colors else { return nil }
        let even = colors.indices.map { Double($0) / Double(colors.count - 1) }
        let locations = gradientStops(fields.exactValue(forKey: "stops"), count: colors.count, at: "\(at).stops") ?? even
        return JsonUIGradient(stops: zip(colors, locations).map { JsonUIGradientStop(color: $0, location: $1) }, from: from, to: to)
    }

    /// 放射状のグラデーション。色・位置の読み方は線形と同じ。`center` は 9 点の名前か `{x, y}`（0〜1）、`radius` は 0 より大きく
    /// 10 以下。読めない `center`・`radius` は報告して既定（`center`・0.5）。
    private func radialGradient(_ value: JsonValue, at: String) -> JsonUIGradient? {
        guard let fields = value.objectValue else {
            report?(JsonUIIssue(code, at: at, "expected {colors, stops, center, radius}"))
            return nil
        }
        reportUnknownKeys(fields, at: at, known: ["colors", "stops", "center", "radius"], "unknown gradient key")
        let colors = gradientColors(fields.exactValue(forKey: "colors"), at: "\(at).colors")
        let center = radialCenter(fields.exactValue(forKey: "center"), at: "\(at).center")
        let radius = read(fields.exactValue(forKey: "radius"), at: "\(at).radius", "a number greater than 0 and at most 10") { v -> Double? in
            guard let n = v.numberValue, n > 0, n <= JsonUIRadialGradient.maxRadius else { return nil }
            return n
        } ?? JsonUIRadialGradient.defaultRadius
        guard let colors else { return nil }
        let even = colors.indices.map { Double($0) / Double(colors.count - 1) }
        let locations = gradientStops(fields.exactValue(forKey: "stops"), count: colors.count, at: "\(at).stops") ?? even
        return JsonUIGradient(
            stops: zip(colors, locations).map { JsonUIGradientStop(color: $0, location: $1) },
            radial: JsonUIRadialGradient(x: center.x, y: center.y, radius: radius)
        )
    }

    /// 放射状の中心。9 点の名前か `{x, y}`（どちらも 0〜1。省いた方は 0.5）。読めなければ報告して真ん中。
    private func radialCenter(_ value: JsonValue?, at: String) -> (x: Double, y: Double) {
        guard let value, !value.isNull else { return (0.5, 0.5) }
        if let name = value.stringValue {
            if let point = JsonUIStackAlignment.allCases.first(where: { $0.rawValue.unicodeScalars.elementsEqual(name.unicodeScalars) }) {
                return point.point(rightToLeft: false)
            }
            report?(JsonUIIssue(code, at: at, "expected one of topStart, top, topEnd, start, center, end, bottomStart, bottom, bottomEnd or {x, y}"))
            return (0.5, 0.5)
        }
        guard let fields = value.objectValue else {
            report?(JsonUIIssue(code, at: at, "expected a point name or {x, y}"))
            return (0.5, 0.5)
        }
        reportUnknownKeys(fields, at: at, known: ["x", "y"], "unknown center key")
        func fraction(_ key: String) -> Double {
            read(fields.exactValue(forKey: key), at: "\(at).\(key)", "a number from 0 to 1") { v -> Double? in
                guard let n = v.numberValue, n >= 0, n <= 1 else { return nil }
                return Self.unsigned(n)
            } ?? 0.5
        }
        return (fraction("x"), fraction("y"))
    }

    /// 2〜16 個の色。読めない色が 1 つでもあれば、その場所に報告してグラデーションを描かない。
    private func gradientColors(_ value: JsonValue?, at: String) -> [JsonUIColor]? {
        guard let items = value?.arrayValue, items.count >= 2, items.count <= JsonUIGradient.maxColors else {
            report?(JsonUIIssue(code, at: at, "expected 2 to \(JsonUIGradient.maxColors) colors"))
            return nil
        }
        var colors: [JsonUIColor] = []
        for (i, item) in items.enumerated() {
            if let c = item.isNull ? nil : colorOrToken(item) {
                colors.append(c)
            } else {
                report?(JsonUIIssue(code, at: "\(at).\(i)", "expected \(Self.colorOrTokenExpected)"))
            }
        }
        return colors.count == items.count ? colors : nil
    }

    /// 色と同じ数の 0〜1 の数で、小さい順（同じ値は可）。省略・`null` は等間隔。読めなければ報告して等間隔。
    private func gradientStops(_ value: JsonValue?, count: Int, at: String) -> [Double]? {
        read(value, at: at, "\(count) numbers from 0 to 1 in ascending order") { v -> [Double]? in
            guard let items = v.arrayValue, items.count == count else { return nil }
            var out: [Double] = []
            for item in items {
                guard let n = item.numberValue, n >= 0, n <= 1, n >= (out.last ?? 0) else { return nil }
                out.append(Self.unsigned(n))
            }
            return out
        }
    }
}

extension JsonUIStackAlignment {
    /// 中心について反対の点（`topStart` ↔ `bottomEnd`・`top` ↔ `bottom`・`center` は自分）。
    public var opposite: JsonUIStackAlignment {
        switch self {
        case .topStart: .bottomEnd
        case .top: .bottom
        case .topEnd: .bottomStart
        case .start: .end
        case .center: .center
        case .end: .start
        case .bottomStart: .topEnd
        case .bottom: .top
        case .bottomEnd: .topStart
        }
    }

    /// 枠の中の点（左上が 0、右下が 1）。`start` / `end` は画面の向きで左右を決める（右から左の画面では x を 1 - x にする）。
    public func point(rightToLeft: Bool) -> (x: Double, y: Double) {
        let (x, y): (Double, Double) = switch self {
        case .topStart: (0, 0)
        case .top: (0.5, 0)
        case .topEnd: (1, 0)
        case .start: (0, 0.5)
        case .center: (0.5, 0.5)
        case .end: (1, 0.5)
        case .bottomStart: (0, 1)
        case .bottom: (0.5, 1)
        case .bottomEnd: (1, 1)
        }
        return (rightToLeft ? 1 - x : x, y)
    }
}

/// 背景に敷く「すりガラス」（仕様 12 節の `material`）。後ろにあるものを透かしてぼかす。後ろのものほど不透明。
public enum JsonUIMaterial: String, Sendable, Hashable, CaseIterable {
    case ultraThin, thin, regular, thick
}

/// 安全領域（状態バー・ナビゲーションバー・下のホームインジケータの帯）を無視して広げる辺（仕様 12 節の `ignoresSafeArea`）。
/// 画像をバー・状態バーの下まで敷くのに使う。Kotlin の `JsonUISafeAreaEdges` と同じ。
public enum JsonUISafeAreaEdges: String, Sendable, Hashable, CaseIterable {
    /// 上（状態バーと、透かしたナビゲーションバーの下まで）。
    case top
    /// 下（ホームインジケータ・ジェスチャーの帯の下まで）。
    case bottom
    /// 上と下。
    case all
}

extension JsonUISafeAreaEdges {
    /// 上と下のどちらを含むかから作る（どちらも含まなければ `nil`）。
    static func edges(top: Bool, bottom: Bool) -> JsonUISafeAreaEdges? {
        switch (top, bottom) {
        case (true, true): .all
        case (true, false): .top
        case (false, true): .bottom
        case (false, false): nil
        }
    }

    /// 上を含むか。
    var includesTop: Bool { self != .bottom }
    /// 下を含むか。
    var includesBottom: Bool { self != .top }
}

extension JsonUIStyle {
    /// 塗り（`background`・`material`）を安全領域の外まで広げる辺（仕様 12 節の `backgroundIgnoresSafeArea`）。Kotlin の
    /// `extendedBackgroundEdges` と同じ。
    ///
    /// - `ignoresSafeArea` で枠ごと広げた辺は、もう広がっているので含めない。
    /// - 角丸・`blur`・`opacity` を書いたノードは、塗りを枠で切る・枠の層に描くので広げない（`nil`）。
    public var extendedBackgroundEdges: JsonUISafeAreaEdges? {
        guard let edges = backgroundIgnoresSafeArea, cornerRadii == nil, blur == nil, opacity == nil else { return nil }
        let node = ignoresSafeArea
        return .edges(
            top: edges.includesTop && node?.includesTop != true,
            bottom: edges.includesBottom && node?.includesBottom != true
        )
    }
}

extension PropReader {
    /// `ignoresSafeArea`（`top`・`bottom`・`all`）。
    func safeAreaEdges(_ key: String) -> JsonUISafeAreaEdges? {
        read(key, "top, bottom or all") { v in
            v.stringValue.flatMap { s in JsonUISafeAreaEdges.allCases.first { $0.rawValue.unicodeScalars.elementsEqual(s.unicodeScalars) } }
        }
    }

    /// `blur`（0〜100。ぼかしの標準偏差はこの半分）。
    func blur(_ key: String) -> Double? {
        number(key, "a number from 0 to 100") { $0 >= 0 && $0 <= JsonUIShadow.maxBlur }
    }

    /// `material`（`ultraThin`・`thin`・`regular`・`thick`）。
    func material(_ key: String) -> JsonUIMaterial? {
        read(key, "ultraThin, thin, regular or thick") { v in
            v.stringValue.flatMap { s in JsonUIMaterial.allCases.first { $0.rawValue.unicodeScalars.elementsEqual(s.unicodeScalars) } }
        }
    }
}
