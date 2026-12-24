/// 折り返しの並び（`row` の `wrap`。仕様 13 節）の置き方を決める、純粋な関数。両方のレンダラが子を測ってからこれで置く。
///
/// 子を書き始めの側から横に並べ、次の子が行の残りに入らなければ次の行に送る（行の最初の子は、行より広くても置く）。
/// 入るかは「今の行の幅 + `spacing` + 子の幅 ≤ 行の幅 + ``tolerance``」で決める（文字の幅の小数のゆらぎで行が割れないように）。
/// 行の高さは行の中でいちばん高い子、子は行の中で `alignment` で上下に揃える。行と行の間は `lineSpacing`。
/// 行の幅が決まらない（`nil`・無限）ときは折り返さず 1 行にする。位置は書き始めの側（左から右の画面なら左）からの距離で、
/// 右から左の画面ではレンダラが左右を入れ替える。表は `schema/samples/layout/flow.json`。
/// 1 列の最小の幅（`minColumnWidth`）があれば、子を同じ幅の列に並べる（``columns(width:spacing:minColumnWidth:limit:)``。
/// `grid` の列の数も同じ関数で決める）。
public enum SduiFlowLayout {
    /// 入るかを決めるときに許す、はみ出し（pt / dp）。
    public static let tolerance = 0.5

    /// 列が入るかを決めるときに、1 列ごとに許す不足（pt / dp。画素への丸めで列が 1 つ減らないように）。
    public static let columnTolerance = 0.25

    /// `minColumnWidth` の下限（pt / dp）。これより小さい値は読めない値にする。
    public static let minimumColumnWidth = 1.0

    /// 列の数の上限（`grid` の項目の上限と同じ）。
    static let maxColumns = 10000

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

    /// 同じ幅の列（``columns(width:spacing:minColumnWidth:limit:)``）。
    public struct Columns: Sendable, Hashable {
        /// 列の数（1 以上）。
        public var count: Int
        /// 1 列の幅（pt / dp）。
        public var width: Double

        public init(count: Int, width: Double) {
            self.count = count
            self.width = width
        }
    }

    /// 置いた結果。`positions` は `sizes` と同じ順、`lines` は行ごとの子の番号。
    public struct Placement: Sendable, Hashable {
        public var positions: [Point]
        public var lines: [[Int]]
        /// 並び全体の大きさ（幅は行の幅。行の幅が決まらなければ 1 行の幅）。
        public var size: Size
    }

    /// 幅 `width` に、`minColumnWidth` 以上の同じ幅の列を、間に `spacing` を空けていくつ並べるか。
    ///
    /// 列の数は「列の数 × (`minColumnWidth` − ``columnTolerance``) + 間隔の和 ≤ 幅」を満たす最大で、1 つも入らなければ 1。
    /// `limit` があればそれまで（`row` は並べる子の数。少ない子が行を分け合う）。1 列の幅は、間隔を引いた残りの等分。
    /// 幅が決まらない（`nil`・無限）か、`minColumnWidth` が ``minimumColumnWidth`` より小さい・数でないときは `nil`。
    public static func columns(width: Double?, spacing: Double, minColumnWidth: Double, limit: Int? = nil) -> Columns? {
        guard let width, width.isFinite, minColumnWidth.isFinite, minColumnWidth >= minimumColumnWidth else { return nil }
        let available = length(width)
        let gap = length(spacing)
        let fitting = ((available + gap) / (minColumnWidth - columnTolerance + gap)).rounded(.down)
        var count = Int(min(max(fitting, 1), Double(maxColumns)))
        if let limit { count = min(count, max(limit, 1)) }
        return Columns(count: count, width: length((available - gap * Double(count - 1)) / Double(count)))
    }

    /// 子の大きさ `sizes` を、行の幅 `width` の中に並べる。行は書き始めの側に寄せる。
    public static func place(sizes: [Size], width: Double?, spacing: Double, lineSpacing: Double, alignment: SduiAlignment) -> Placement {
        place(sizes: sizes, width: width, spacing: spacing, lineSpacing: lineSpacing, alignment: alignment, lineAlignment: .start, columns: nil)
    }

    /// 子の大きさ `sizes` を、行の幅 `width` の中に並べる。負・数でない大きさ・間隔は 0 として扱う。
    ///
    /// `columns` があれば、子の幅によらず `columns.count` 個ごとに行を変え、`columns.width` おきに置く（子は列の書き始めの側）。
    /// `lineAlignment` は、行の幅の中での行の寄せ方（余りの無い行・`columns` があるとき・行の幅が決まらないときは変わらない）。
    public static func place(
        sizes: [Size], width: Double?, spacing: Double, lineSpacing: Double, alignment: SduiAlignment,
        lineAlignment: SduiAlignment, columns: Columns?
    ) -> Placement {
        let gap = length(spacing)
        let lineGap = length(lineSpacing)
        let limit = width.flatMap { $0.isFinite ? length($0) : nil }
        let items = sizes.map { Size(width: length($0.width), height: length($0.height)) }
        let perLine = columns.map { max($0.count, 1) }
        func slotWidth(_ index: Int) -> Double { columns.map { length($0.width) } ?? items[index].width }

        var lines: [[Int]] = []
        var current: [Int] = []
        var used = 0.0
        for (index, item) in items.enumerated() {
            let full = if let perLine { current.count >= perLine } else if let limit { used + gap + item.width > limit + tolerance } else { false }
            if !current.isEmpty, full {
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
            let used = line.reduce(0) { $0 + slotWidth($1) } + gap * Double(line.count - 1)
            let rest = columns == nil ? limit.map { max(0, $0 - used) } ?? 0 : 0
            let start: Double = switch lineAlignment {
            case .start: 0
            case .center: rest / 2
            case .end: rest
            }
            var x = start
            for (slot, index) in line.enumerated() {
                // 同じ幅の列は足し込まずに番号から決める（測る側の列の端と、小数の丸めまで同じにする）。
                if let columns { x = Double(slot) * (length(columns.width) + gap) }
                let item = items[index]
                let offset: Double = switch alignment {
                case .start: 0
                case .center: (height - item.height) / 2
                case .end: height - item.height
                }
                positions[index] = Point(x: x, y: top + offset)
                x += slotWidth(index) + gap
            }
            widest = max(widest, used)
            top += height
        }
        return Placement(positions: positions, lines: lines, size: Size(width: limit ?? widest, height: top))
    }

    private static func length(_ value: Double) -> Double {
        value.isFinite && value > 0 ? value : 0
    }
}

extension SduiComponent {
    /// 並べ方の決まりで変わるスタイル。`wrap` の `row` は、`width`（と `aspectRatio`）が無ければ `fill` と同じ幅を取る
    /// （行の幅を親から決めるため。仕様 13 節「折り返しの並び」）。ほかはそのまま。両方のレンダラが、描く前のスタイルにこれを掛ける。
    public func layoutStyle(_ style: SduiStyle) -> SduiStyle {
        guard case let .row(row) = self, row.wrap, style.width == nil, style.aspectRatio == nil else { return style }
        var out = style
        out.width = .fill
        return out
    }
}
