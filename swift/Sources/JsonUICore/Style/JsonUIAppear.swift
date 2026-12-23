/// ノードの `appear`（仕様 1.1 節「出現の動き」）の、純粋な判定。レンダラはノードの枠と窓を測って ``reached(frame:window:)`` に渡し、
/// 真になった最初の 1 回だけ ``start(of:)`` の見た目から元の見た目へ動かす。窓のうちノードを見せている範囲（スクロールの見えている範囲など）は ``viewport(frame:visible:window:)`` で決める。表は `schema/samples/appear/visibility.json`。
public enum JsonUIAppear {
    /// 見えたとみなす割合。縦・横それぞれで、窓に入っている長さが「枠の長さと窓の長さの小さい方」のこの割合以上なら見えた。
    public static let threshold: Double = 0.2
    /// `slide` で動き始める位置の、元の位置からの距離（pt / dp）。
    public static let slideDistance: Double = 24
    /// `scale` で動き始める倍率。
    public static let startScale: Double = 0.8

    /// 窓の座標の四角（pt / dp）。
    public struct Rect: Sendable, Hashable {
        public var x: Double
        public var y: Double
        public var width: Double
        public var height: Double

        public init(x: Double, y: Double, width: Double, height: Double) {
            self.x = x
            self.y = y
            self.width = width
            self.height = height
        }
    }

    /// 動き始めの見た目。`offsetX` は書き始め側から終わり側へ向かう向きが正（右から左の画面ではレンダラが左右を入れ替える）、`offsetY` は下が正。
    public struct Pose: Sendable, Hashable {
        public var opacity: Double
        public var offsetX: Double
        public var offsetY: Double
        public var scale: Double

        public init(opacity: Double, offsetX: Double, offsetY: Double, scale: Double) {
            self.opacity = opacity
            self.offsetX = offsetX
            self.offsetY = offsetY
            self.scale = scale
        }

        /// 元の見た目（動き終わり）。
        public static let identity = Pose(opacity: 1, offsetX: 0, offsetY: 0, scale: 1)
    }

    /// ノードの枠 `frame` が窓 `window`（同じ座標）の中で見えたか。縦・横の両方で、窓に入っている長さが
    /// ``threshold`` ×（枠の長さと窓の長さの小さい方）以上で、0 より長ければ見えた。長さが 0 の向きは、枠の位置が窓の範囲（端を含む）にあれば見えた。
    /// 数でない・無限大の値、負の長さ、長さが 0 以下の窓は見えていない。
    public static func reached(frame: Rect, window: Rect) -> Bool {
        axisReached(start: frame.x, length: frame.width, windowStart: window.x, windowLength: window.width)
            && axisReached(start: frame.y, length: frame.height, windowStart: window.y, windowLength: window.height)
    }

    /// ノードを見せている範囲。`visible` は枠 `frame` のうち、祖先（スクロールなど）に切り取られずに見えている部分（同じ座標。無ければ `nil`）。
    /// 縦・横それぞれで、`visible` の端が枠の端より内側（``clipTolerance`` を越えて）にあれば、そこで切られたとみなしてその端を、
    /// そうでなければ窓の端を使い、窓と重ねる。`visible` が `nil` なら窓のまま。長さ 0 の向き（長さ 0 の枠）は窓の範囲のまま。
    /// 長さのある向きで見えている部分が無い・重なりが無い・数でない値なら、長さ 0 の範囲（``reached(frame:window:)`` が偽になる）。
    /// タブのバーの裏やスクロールの外に隠れている間に、窓の中だからと動き始めないようにする。
    public static func viewport(frame: Rect, visible: Rect?, window: Rect) -> Rect {
        guard let visible else { return window }
        let x = axisViewport(start: frame.x, length: frame.width, visibleStart: visible.x, visibleLength: visible.width,
                             windowStart: window.x, windowLength: window.width)
        let y = axisViewport(start: frame.y, length: frame.height, visibleStart: visible.y, visibleLength: visible.height,
                             windowStart: window.y, windowLength: window.height)
        guard let x, let y else { return Rect(x: 0, y: 0, width: 0, height: 0) }
        return Rect(x: x.start, y: y.start, width: x.length, height: y.length)
    }

    /// 見えている部分の端が枠の端からこれ以上内側なら、祖先に切られたとみなす（pt / dp。測り方の丸めの差を切られたとみなさない）。
    public static let clipTolerance: Double = 0.5

    private static func axisViewport(
        start: Double, length: Double, visibleStart: Double, visibleLength: Double, windowStart: Double, windowLength: Double
    ) -> (start: Double, length: Double)? {
        guard start.isFinite, length.isFinite, visibleStart.isFinite, visibleLength.isFinite,
              windowStart.isFinite, windowLength.isFinite, length >= 0, windowLength > 0 else { return nil }
        let windowEnd = windowStart + windowLength
        if length == 0 { return (windowStart, windowLength) }
        guard visibleLength > 0 else { return nil }
        let end = start + length
        let visibleEnd = visibleStart + visibleLength
        let lower = max(visibleStart > start + clipTolerance ? visibleStart : windowStart, windowStart)
        let upper = min(visibleEnd < end - clipTolerance ? visibleEnd : windowEnd, windowEnd)
        guard upper > lower else { return nil }
        return (lower, upper - lower)
    }

    private static func axisReached(start: Double, length: Double, windowStart: Double, windowLength: Double) -> Bool {
        // 数でない値は先に外す（min・max の NaN の扱いは Swift と Kotlin で違う）。
        guard start.isFinite, length.isFinite, windowStart.isFinite, windowLength.isFinite, length >= 0, windowLength > 0 else { return false }
        let windowEnd = windowStart + windowLength
        if length == 0 { return start >= windowStart && start <= windowEnd }
        let shown = min(start + length, windowEnd) - max(start, windowStart)
        return shown > 0 && shown >= threshold * min(length, windowLength)
    }

    /// `appear` の動き始めの見た目。`fade` は透明、`slide` は辺の側へ ``slideDistance`` ずらして透明、`scale` は ``startScale`` 倍で透明。
    public static func start(of appear: JsonUITransition) -> Pose {
        switch appear.kind {
        case .fade:
            return Pose(opacity: 0, offsetX: 0, offsetY: 0, scale: 1)
        case .scale:
            return Pose(opacity: 0, offsetX: 0, offsetY: 0, scale: startScale)
        case .slide:
            switch appear.edge {
            case .top: return Pose(opacity: 0, offsetX: 0, offsetY: -slideDistance, scale: 1)
            case .bottom: return Pose(opacity: 0, offsetX: 0, offsetY: slideDistance, scale: 1)
            case .start: return Pose(opacity: 0, offsetX: -slideDistance, offsetY: 0, scale: 1)
            case .end: return Pose(opacity: 0, offsetX: slideDistance, offsetY: 0, scale: 1)
            }
        }
    }
}
