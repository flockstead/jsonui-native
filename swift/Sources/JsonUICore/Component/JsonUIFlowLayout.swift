/// 折り返しの並び（`row` の `wrap`。仕様 13 節）の置き方を決める、純粋な関数。両方のレンダラが子を測ってからこれで置く。
///
/// 子を書き始めの側から横に並べ、次の子が行の残りに入らなければ次の行に送る（行の最初の子は、行より広くても置く）。
/// 入るかは「今の行の幅 + `spacing` + 子の幅 ≤ 行の幅 + ``tolerance``」で決める（文字の幅の小数のゆらぎで行が割れないように）。
/// 行の高さは行の中でいちばん高い子、子は行の中で `alignment` で上下に揃える。行と行の間は `lineSpacing`。
/// 行の幅が決まらない（`nil`・無限）ときは折り返さず 1 行にする。位置は書き始めの側（左から右の画面なら左）からの距離で、
/// 右から左の画面ではレンダラが左右を入れ替える。表は `schema/samples/layout/flow.json`。
public enum JsonUIFlowLayout {
    /// 入るかを決めるときに許す、はみ出し（pt / dp）。
    public static let tolerance = 0.5

    /// 子の大きさ・並び全体の大きさ。
    public struct Size: Sendable, Hashable {
        public var width: Double
        public var height: Double

        public init(width: Double, height: Double) {
            self.width = width
            self.height = height
        }
    }

    /// 子の左上の位置（並びの中身の左上から。書き始めの側を x = 0 とする）。
    public struct Point: Sendable, Hashable {
        public var x: Double
        public var y: Double

        public init(x: Double, y: Double) {
            self.x = x
            self.y = y
        }
    }

    /// 置いた結果。`positions` は `sizes` と同じ順、`lines` は行ごとの子の番号。
    public struct Placement: Sendable, Hashable {
        public var positions: [Point]
        public var lines: [[Int]]
        /// 並び全体の大きさ（幅は行の幅。行の幅が決まらなければ 1 行の幅）。
        public var size: Size
    }

    /// 子の大きさ `sizes` を、行の幅 `width` の中に並べる。負・数でない大きさ・間隔は 0 として扱う。
    public static func place(sizes: [Size], width: Double?, spacing: Double, lineSpacing: Double, alignment: JsonUIAlignment) -> Placement {
        let gap = length(spacing)
        let lineGap = length(lineSpacing)
        let limit = width.flatMap { $0.isFinite ? length($0) : nil }
        let items = sizes.map { Size(width: length($0.width), height: length($0.height)) }

        var lines: [[Int]] = []
        var current: [Int] = []
        var used = 0.0
        for (index, item) in items.enumerated() {
            if let limit, !current.isEmpty, used + gap + item.width > limit + tolerance {
                lines.append(current)
                current = []
                used = 0
            }
            used += (current.isEmpty ? 0 : gap) + item.width
            current.append(index)
        }
        if !current.isEmpty { lines.append(current) }

        var positions = Array(repeating: Point(x: 0, y: 0), count: items.count)
        var top = 0.0
        var widest = 0.0
        for (number, line) in lines.enumerated() {
            if number > 0 { top += lineGap }
            let height = line.map { items[$0].height }.max() ?? 0
            var x = 0.0
            for index in line {
                let item = items[index]
                let offset: Double = switch alignment {
                case .start: 0
                case .center: (height - item.height) / 2
                case .end: height - item.height
                }
                positions[index] = Point(x: x, y: top + offset)
                x += item.width + gap
            }
            widest = max(widest, x - gap)
            top += height
        }
        return Placement(positions: positions, lines: lines, size: Size(width: limit ?? widest, height: top))
    }

    private static func length(_ value: Double) -> Double {
        value.isFinite && value > 0 ? value : 0
    }
}

extension JsonUIComponent {
    /// 並べ方の決まりで変わるスタイル。`wrap` の `row` は、`width`（と `aspectRatio`）が無ければ `fill` と同じ幅を取る
    /// （行の幅を親から決めるため。仕様 13 節「折り返しの並び」）。ほかはそのまま。両方のレンダラが、描く前のスタイルにこれを掛ける。
    public func layoutStyle(_ style: JsonUIStyle) -> JsonUIStyle {
        guard case let .row(row) = self, row.wrap, style.width == nil, style.aspectRatio == nil else { return style }
        var out = style
        out.width = .fill
        return out
    }
}
