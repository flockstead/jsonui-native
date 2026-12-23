/// 動きの速さの変わり方（仕様 12 節の `animation`・`transition`）。
public enum JsonUIAnimationCurve: String, Sendable, Hashable, CaseIterable {
    /// ゆっくり始まりゆっくり終わる（3 次ベジェ 0.42, 0, 0.58, 1）。
    case easeInOut
    /// ゆっくり始まる（0.42, 0, 1, 1）。
    case easeIn
    /// ゆっくり終わる（0, 0, 0.58, 1）。
    case easeOut
    /// 一定の速さ。
    case linear
    /// ばね（減衰比 0.825。`duration` はばねの周期）。
    case spring
}

/// 値が変わったときの動き（仕様 12 節の `animation`）。
public struct JsonUIAnimation: Sendable, Hashable {
    /// 既定の長さ（ミリ秒）。
    public static let defaultDuration: Double = 300
    /// 長さの上限（ミリ秒）。
    public static let maxDuration: Double = 10000

    /// 長さ（ミリ秒。0 以上 10000 以下）。
    public var duration: Double
    /// 速さの変わり方。
    public var curve: JsonUIAnimationCurve

    public init(duration: Double = JsonUIAnimation.defaultDuration, curve: JsonUIAnimationCurve = .easeInOut) {
        self.duration = duration
        self.curve = curve
    }
}

/// 出入りの動きの種類（仕様 1.1 節の `transition`）。
public enum JsonUITransitionKind: String, Sendable, Hashable, CaseIterable {
    /// 透明から現れ、透明になって消える。
    case fade
    /// 辺（`edge`）の側から自分の大きさだけ滑って現れ、そちらへ滑って消える（透明にもなる）。
    case slide
    /// 0.8 倍から元の大きさになって現れ、0.8 倍に縮んで消える（透明にもなる）。
    case scale
}

/// 枠の辺。`start` / `end` は画面の向きで左右を決める。
public enum JsonUIEdge: String, Sendable, Hashable, CaseIterable {
    case top, bottom, start, end
}

/// `visible` が変わって出入りするときの動き（仕様 1.1 節の `transition`）。
public struct JsonUITransition: Sendable, Hashable {
    public var kind: JsonUITransitionKind
    /// `slide` で滑ってくる辺。
    public var edge: JsonUIEdge
    public var animation: JsonUIAnimation

    public init(kind: JsonUITransitionKind, edge: JsonUIEdge = .bottom, animation: JsonUIAnimation = JsonUIAnimation()) {
        self.kind = kind
        self.edge = edge
        self.animation = animation
    }
}

extension PropReader {
    static let curveExpected = "easeInOut, easeIn, easeOut, linear or spring"

    /// 名前の一覧から、コードポイントの並びが同じものを選ぶ。
    static func named<T: RawRepresentable & CaseIterable>(_ value: JsonValue, _ type: T.Type) -> T? where T.RawValue == String {
        value.stringValue.flatMap { s in T.allCases.first { $0.rawValue.unicodeScalars.elementsEqual(s.unicodeScalars) } }
    }

    /// `{duration, curve}` を読む。省略・`null`・読めない値（報告する）は既定値。`extra` は動きのほかに読むキー。
    func animationFields(_ object: [String: JsonValue], at: String, extra: [String] = []) -> JsonUIAnimation {
        reportUnknownKeys(object, at: at, known: ["duration", "curve"] + extra, "unknown animation key")
        var animation = JsonUIAnimation()
        if let d = read(object.exactValue(forKey: "duration"), at: "\(at).duration", "a number of milliseconds from 0 to 10000", { v in
            v.numberValue.flatMap { $0 >= 0 && $0 <= JsonUIAnimation.maxDuration ? Self.unsigned($0) : nil }
        }) {
            animation.duration = d
        }
        if let c = read(object.exactValue(forKey: "curve"), at: "\(at).curve", Self.curveExpected, { Self.named($0, JsonUIAnimationCurve.self) }) {
            animation.curve = c
        }
        return animation
    }

    /// スタイルの `animation`（`{duration, curve}`）。オブジェクトでなければ報告して動かさない。
    func animation(_ key: String) -> JsonUIAnimation? {
        let at = "\(location).\(key)"
        guard let value = props.exactValue(forKey: key), !value.isNull else { return nil }
        guard let object = value.objectValue else {
            report?(JsonUIIssue(code, at: at, "expected {duration, curve}"))
            return nil
        }
        return animationFields(object, at: at)
    }

    /// ノードの `transition`・`appear`。名前だけ（`"fade"`）か `{type, edge, duration, curve}`。読めなければ報告して動かさない。
    func transition(_ key: String) -> JsonUITransition? {
        let at = "\(location).\(key)"
        guard let value = props.exactValue(forKey: key), !value.isNull else { return nil }
        let kinds = "fade, slide or scale"
        if value.stringValue != nil {
            return read(value, at: at, kinds) { Self.named($0, JsonUITransitionKind.self) }.map { JsonUITransition(kind: $0) }
        }
        guard let object = value.objectValue else {
            report?(JsonUIIssue(code, at: at, "expected fade, slide, scale or {type, edge, duration, curve}"))
            return nil
        }
        let animation = animationFields(object, at: at, extra: ["type", "edge"])
        let edge = read(object.exactValue(forKey: "edge"), at: "\(at).edge", "top, bottom, start or end") { Self.named($0, JsonUIEdge.self) }
        guard let kind = read(object.exactValue(forKey: "type"), at: "\(at).type", kinds, { Self.named($0, JsonUITransitionKind.self) }) else {
            if object.exactValue(forKey: "type")?.isNull ?? true {
                report?(JsonUIIssue(code, at: "\(at).type", "\(key) needs a type"))
            }
            return nil
        }
        return JsonUITransition(kind: kind, edge: edge ?? .bottom, animation: animation)
    }
}
