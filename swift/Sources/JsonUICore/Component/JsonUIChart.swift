import Foundation

extension JsonUIComponent {
    /// 数の並びのグラフ（仕様 13 節の `chart`）。軸の範囲・目盛り・積み上げ・円の割合・棒の位置はコア（``JsonUIChartLayout``）で決め、
    /// 各 OS は描くだけにする。Kotlin の `JsonUIComponent.Chart` と同じ読み方。
    public struct Chart: Sendable, Hashable {
        /// 項目（`items`）の数の上限。
        public static let maxItems = 200
        /// 系列（`series`）の数の上限。
        public static let maxSeries = 8
        /// 高さを書かないときの高さ（pt / dp）。
        public static let defaultHeight: Double = 200
        /// 系列（円では項目）の既定の色。9 番目からは頭に戻る。
        public static let palette: [JsonUIColor] = [
            JsonUIColor(red: 0x4E, green: 0x79, blue: 0xA7), JsonUIColor(red: 0xF2, green: 0x8E, blue: 0x2B),
            JsonUIColor(red: 0xE1, green: 0x57, blue: 0x59), JsonUIColor(red: 0x76, green: 0xB7, blue: 0xB2),
            JsonUIColor(red: 0x59, green: 0xA1, blue: 0x4F), JsonUIColor(red: 0xED, green: 0xC9, blue: 0x48),
            JsonUIColor(red: 0xB0, green: 0x7A, blue: 0xA1), JsonUIColor(red: 0xFF, green: 0x9D, blue: 0xA7),
        ]

        public var variant: JsonUIChartVariant
        /// 項目ごとの名前（横の軸・円の凡例）。
        public var labels: [String]
        /// 系列（1〜``maxSeries``。円は 1 つ目だけを使う）。どの系列も値は ``labels`` と同じ数。
        public var series: [JsonUIChartSeries]
        /// 棒・線・面を積み上げるか（円では使わない）。
        public var stacked: Bool
        /// 縦の軸の下端・上端（書いたときだけ。無ければ値からきりのよい値に決める）。
        public var min: Double?
        public var max: Double?
        public var showLegend: Bool
        public var showGrid: Bool
        /// 目盛り・読み上げの値の前と後ろに付ける文字（`¥`・`%` など）。
        public var valuePrefix: String
        public var valueSuffix: String
        /// 読み上げの説明。`nil` なら ``spokenSummary`` が値から作る。
        public var alt: String?
        /// 棒・面をグラデーションで塗るか（棒は値の端から下端へ、面は描く所の上端から下端へ薄くする）。
        public var gradient: Bool = false
        /// 線・面の線のつなぎ方。
        public var curve: JsonUIChartCurve = .linear
        /// 押す・横になぞると、その項目の値を吹き出しで出すか。
        public var tooltip: Bool = false
        /// 出たときに、棒を伸ばし・線を書き始め側から引き・円を回して描くか。
        public var animate: Bool = false
        /// 出たときの動きの長さ（ミリ秒）。
        public static let animationDuration: Double = 700

        public init(
            variant: JsonUIChartVariant = .bar, labels: [String], series: [JsonUIChartSeries], stacked: Bool = false,
            min: Double? = nil, max: Double? = nil, showLegend: Bool? = nil, showGrid: Bool = true,
            valuePrefix: String = "", valueSuffix: String = "", alt: String? = nil
        ) {
            self.variant = variant
            self.labels = labels
            self.series = series
            self.stacked = stacked
            self.min = min
            self.max = max
            self.showLegend = showLegend ?? (variant.isCircular || series.count > 1)
            self.showGrid = showGrid
            self.valuePrefix = valuePrefix
            self.valueSuffix = valueSuffix
            self.alt = alt
        }

        /// 系列 [index] の描き方（棒・線・面）。系列の `variant` が無ければグラフの ``variant``。円ではグラフの ``variant``。
        public func seriesVariant(_ index: Int) -> JsonUIChartVariant {
            guard !variant.isCircular, series.indices.contains(index) else { return variant }
            return series[index].variant ?? variant
        }

        /// 項目 [item] の系列 [series] の棒（棒の系列でなければ `nil`）。棒の系列だけを数えて並べる（線・面の系列は場所を取らない）。
        public func bar(item: Int, series index: Int) -> JsonUIChartBar? {
            guard seriesVariant(index) == .bar else { return nil }
            let bars = series.indices.filter { seriesVariant($0) == .bar }
            guard let position = bars.firstIndex(of: index) else { return nil }
            return JsonUIChartLayout.bar(item: item, series: position, itemCount: labels.count, seriesCount: bars.count, stacked: stacked)
        }

        /// 系列 [index] の色（書いていなければ ``palette`` から）。
        public func seriesColor(_ index: Int) -> JsonUIColor {
            (series.indices.contains(index) ? series[index].color : nil) ?? Self.palette[Swift.max(index, 0) % Self.palette.count]
        }

        /// 円の項目 [index] の色（``palette`` から）。
        public func sliceColor(_ index: Int) -> JsonUIColor { Self.palette[Swift.max(index, 0) % Self.palette.count] }

        /// 系列ごと・項目ごとの棒（線・面の点）の下端と上端。値の無い項目は `nil`。
        /// 積み上げは同じ描き方（棒・線・面）の系列どうしで積む。
        public var segments: [[JsonUIChartSegment?]] {
            let kinds: [JsonUIChartVariant] = [.bar, .line, .area]
            let groups = series.indices.map { kinds.firstIndex(of: seriesVariant($0)) ?? 0 }
            return JsonUIChartLayout.segments(series.map(\.values), stacked: stacked, groups: groups)
        }

        /// 縦の軸（範囲と目盛り）。
        public var axis: JsonUIChartAxis {
            let tops = segments.flatMap { $0.compactMap { $0?.value } }
            // 棒・面の系列が 1 つでもあれば 0 を入れる（線だけなら入れない）。
            let includeZero = series.isEmpty ? variant != .line : series.indices.contains { seriesVariant($0) != .line }
            return JsonUIChartLayout.axis(values: tops, includeZero: includeZero, min: min, max: max)
        }

        /// 円の項目ごとの割合（1 つ目の系列の値から）。
        public var slices: [JsonUIChartSlice] {
            JsonUIChartLayout.slices(series.first?.values ?? labels.map { _ in nil })
        }

        /// 凡例（円は項目の名前、ほかは系列の名前）。
        public var legend: [JsonUIChartLegendItem] {
            if variant.isCircular {
                return labels.indices.map { JsonUIChartLegendItem(name: labels[$0], color: sliceColor($0)) }
            }
            return series.indices.map { JsonUIChartLegendItem(name: series[$0].name, color: seriesColor($0)) }
        }

        /// 目盛りの文字（`formatNumber` と同じ書き方で、小数は目盛りの刻みの桁。負の数は `-` を前に付ける）。
        public func tickLabel(_ value: Double, axis: JsonUIChartAxis) -> String {
            value.isFinite ? valueText(value, fraction: axis.fractionDigits) : "-"
        }

        /// 読み上げの説明。``alt`` があればそれ。無ければ「名前: 値」を `; ` でつなぐ（系列が 2 つ以上なら「名前: 系列 値, 系列 値」、
        /// 円は「名前: 値 (割合%)」。値が割合と同じ文字なら割合を重ねない。値の無いものは `-`）。
        public var spokenSummary: String {
            if let alt { return alt }
            if variant.isCircular {
                let slices = self.slices
                return labels.indices.map { i in "\(labels[i]): \(sliceText(item: i, slices: slices))" }.joined(separator: "; ")
            }
            return labels.indices.map { i in
                let parts = series.map { s -> String in
                    let text = i < s.values.count ? s.values[i].map { valueText($0, fraction: nil) } ?? "-" : "-"
                    return series.count > 1 ? "\(s.name) \(text)" : text
                }
                return "\(labels[i]): \(parts.joined(separator: ", "))"
            }.joined(separator: "; ")
        }

        /// 項目 [item] の吹き出しの中身（項目が無ければ `nil`）。見出しは項目の名前。棒・線・面は系列ごとに 1 行（名前・値・色。
        /// 値の無いものは `-`）、円は 1 行（「値 (割合%)」と切れの色。値が割合と同じ文字なら値だけ）。値の書き方は読み上げと同じ。
        public func tooltipContent(item: Int) -> JsonUIChartTooltip? {
            guard labels.indices.contains(item) else { return nil }
            if variant.isCircular {
                let text = sliceText(item: item, slices: slices)
                return JsonUIChartTooltip(title: labels[item], rows: [JsonUIChartTooltipRow(name: "", text: text, color: sliceColor(item))])
            }
            let rows = series.indices.map { j -> JsonUIChartTooltipRow in
                let values = series[j].values
                let text = item < values.count ? values[item].map { valueText($0, fraction: nil) } ?? "-" : "-"
                return JsonUIChartTooltipRow(name: series[j].name, text: text, color: seriesColor(j))
            }
            return JsonUIChartTooltip(title: labels[item], rows: rows)
        }

        /// 円の切れ [item] の「値 (割合%)」。値の書き方が割合と同じ文字（割合を値に書いたグラフの「46%」など）なら、割合を重ねずに値だけ。
        private func sliceText(item: Int, slices: [JsonUIChartSlice]) -> String {
            let values = series.first?.values ?? []
            let value = item < values.count ? values[item] : nil
            let share = item < slices.count ? (slices[item].end - slices[item].start) * 100 : 0
            let percent = JsonUINumberFormat.format(share, fraction: 0).body + "%"
            let text = value.map { valueText($0, fraction: nil) } ?? "-"
            return text == percent ? text : "\(text) (\(percent))"
        }

        private func valueText(_ value: Double, fraction: Int?) -> String {
            guard value.isFinite else { return "-" }
            let (negative, body) = JsonUINumberFormat.format(value, fraction: fraction)
            return (negative ? "-" : "") + valuePrefix + body + valueSuffix
        }
    }
}

/// グラフの種類（`variant`）。
public enum JsonUIChartVariant: String, Sendable, Hashable, CaseIterable {
    /// 棒（既定）。系列が 2 つ以上なら項目の中で横に並べる（`stacked` なら積む）。
    case bar
    /// 折れ線。
    case line
    /// 折れ線の下を塗ったもの。
    case area
    /// 円。
    case pie
    /// 真ん中の空いた円。
    case donut

    /// 円（`pie`・`donut`）か。
    public var isCircular: Bool { self == .pie || self == .donut }
}

/// 線・面の線のつなぎ方（`curve`）。
public enum JsonUIChartCurve: String, Sendable, Hashable, CaseIterable {
    /// 点と点を直線でつなぐ（既定）。
    case linear
    /// なめらかな曲線でつなぐ。点の値を飛び越えない（隣り合う 2 点の間で、両端の値の外へ出ない）。
    case smooth
}

/// グラフの系列。
public struct JsonUIChartSeries: Sendable, Hashable {
    /// 凡例・読み上げの名前。
    public var name: String
    /// 項目ごとの値。値の無い項目は `nil`。
    public var values: [Double?]
    /// 色。`nil` なら ``JsonUIComponent/Chart/palette`` から。
    public var color: JsonUIColor?
    /// 描き方（`bar`・`line`・`area`）。`nil` ならグラフの `variant`。棒と線を 1 つのグラフに重ねるときに書く。
    public var variant: JsonUIChartVariant? = nil

    public init(name: String, values: [Double?], color: JsonUIColor? = nil, variant: JsonUIChartVariant? = nil) {
        self.name = name
        self.values = values
        self.color = color
        self.variant = variant
    }
}

/// なめらかな線の、点 i から点 i + 1 への 3 次ベジェ曲線の 2 つの制御点の値。横の位置は点 i から項目の幅の 1/3 と 2/3。
public struct JsonUIChartCubic: Sendable, Hashable {
    public var control1: Double
    public var control2: Double

    public init(control1: Double, control2: Double) {
        self.control1 = control1
        self.control2 = control2
    }
}

/// 縦の軸。
public struct JsonUIChartAxis: Sendable, Hashable {
    /// 下端と上端（`lower < upper`）。
    public var lower: Double
    public var upper: Double
    /// 目盛りの値（小さい順。どれも下端と上端の間）。
    public var ticks: [Double]
    /// 目盛りの文字の小数の桁数。
    public var fractionDigits: Int

    public init(lower: Double, upper: Double, ticks: [Double], fractionDigits: Int) {
        self.lower = lower
        self.upper = upper
        self.ticks = ticks
        self.fractionDigits = fractionDigits
    }

    /// 値 [value] の高さの割合（下端 0・上端 1。範囲の外は 0〜1 の外になり、描く側が切る）。
    public func fraction(_ value: Double) -> Double { (value - lower) / (upper - lower) }
}

/// 棒（線・面の点）の下端 ``base`` と上端 ``value``（積み上げなら前の系列の上に積んだ位置。線・面の点は ``value``）。
public struct JsonUIChartSegment: Sendable, Hashable {
    public var base: Double
    public var value: Double

    public init(base: Double, value: Double) {
        self.base = base
        self.value = value
    }
}

/// 円の 1 項目。真上から時計回りに、1 周を 1 とした割合の始まりと終わり。
public struct JsonUIChartSlice: Sendable, Hashable {
    public var start: Double
    public var end: Double

    public init(start: Double, end: Double) {
        self.start = start
        self.end = end
    }
}

/// 凡例の 1 つ。
public struct JsonUIChartLegendItem: Sendable, Hashable {
    public var name: String
    public var color: JsonUIColor

    public init(name: String, color: JsonUIColor) {
        self.name = name
        self.color = color
    }
}

/// 吹き出し（`tooltip`）の中身。
public struct JsonUIChartTooltip: Sendable, Hashable {
    /// 見出し（項目の名前）。
    public var title: String
    /// 系列ごとの行（円は 1 行）。
    public var rows: [JsonUIChartTooltipRow]

    public init(title: String, rows: [JsonUIChartTooltipRow]) {
        self.title = title
        self.rows = rows
    }
}

/// 吹き出しの 1 行（色の丸・名前・値）。名前が空なら値だけを出す。
public struct JsonUIChartTooltipRow: Sendable, Hashable {
    public var name: String
    public var text: String
    public var color: JsonUIColor

    public init(name: String, text: String, color: JsonUIColor) {
        self.name = name
        self.text = text
        self.color = color
    }
}

/// 棒の、描く幅を 1 とした書き始め側からの位置と幅。
public struct JsonUIChartBar: Sendable, Hashable {
    public var start: Double
    public var width: Double

    public init(start: Double, width: Double) {
        self.start = start
        self.width = width
    }
}

/// グラフの並べ方（仕様 13 節の「グラフ」。共有の表 `schema/samples/chart/layout.json`。Kotlin の `JsonUIChartLayout` と同じ）。
public enum JsonUIChartLayout {
    /// 項目の幅のうち、棒（系列が 2 つ以上なら並べた棒の組）が使う割合。
    public static let barGroupFraction = 0.6
    /// 目盛りの数のめやす（間の数）。
    static let targetIntervals = 4.0
    /// きりのよい値を切り捨て・切り上げるときに、浮動小数の誤差とみなす幅（刻みに対する割合）。
    static let epsilon = 1e-9

    /// 縦の軸。[values] は描く値（積み上げなら積んだ上端）、[includeZero] なら 0 も入れる（棒・面）。
    ///
    /// 決め方: 値の最小と最大（値が無ければ 0 と 1）を、書いた `min`・`max` で置き換える。上端が下端以下なら広げる（片方だけ
    /// 書いたなら書いていない側を `|書いた値|`（0 なら 1）ずらす。どちらも値からなら、両方 0 なら上端を 1、正なら下端を 0、負なら
    /// 上端を 0）。刻みは (上端 − 下端) / 4 を 1・2・5 × 10 の累乗に切り上げたもの。書いていない端は刻みの倍数に広げ、目盛りは
    /// 下端と上端の間の刻みの倍数。
    public static func axis(values: [Double], includeZero: Bool, min: Double?, max: Double?) -> JsonUIChartAxis {
        let finite = values.filter(\.isFinite)
        let points = finite + (includeZero ? [0] : [])
        var lo = min ?? points.min() ?? 0
        var hi = max ?? points.max() ?? 1
        if hi <= lo {
            if min != nil, max == nil {
                hi = lo + (lo != 0 ? abs(lo) : 1)
            } else if max != nil, min == nil {
                lo = hi - (hi != 0 ? abs(hi) : 1)
            } else if hi == 0 {
                hi = 1
            } else if lo > 0 {
                lo = 0
            } else {
                hi = 0
            }
        }
        let fallback = JsonUIChartAxis(lower: 0, upper: 1, ticks: [0, 0.25, 0.5, 0.75, 1], fractionDigits: 2)
        let raw = (hi - lo) / targetIntervals
        guard raw.isFinite, raw > 0 else { return fallback }
        let (s, e) = niceStep(raw)
        let step = multiple(1, s, e)
        let first = min != nil ? (lo / step - epsilon).rounded(.up) : (lo / step + epsilon).rounded(.down)
        let last = max != nil ? (hi / step + epsilon).rounded(.down) : (hi / step - epsilon).rounded(.up)
        var ticks: [Double] = []
        var k = first
        while k <= last, ticks.count < 64 {
            ticks.append(multiple(k, s, e))
            k += 1
        }
        let lower = min ?? ticks.first ?? lo
        let upper = max ?? ticks.last ?? hi
        // 数が大きすぎる・細かすぎて目盛りを作れない（無限大・同じ値の目盛り・端が逆）なら、0〜1 の軸にする。
        let distinct = zip(ticks, ticks.dropFirst()).allSatisfy { $0 < $1 }
        guard lower.isFinite, upper.isFinite, lower < upper, ticks.count >= 2, distinct, ticks.allSatisfy(\.isFinite) else { return fallback }
        return JsonUIChartAxis(lower: lower, upper: upper, ticks: ticks, fractionDigits: Swift.min(Swift.max(0, -e), JsonUINumberFormat.maxFraction))
    }

    /// 系列ごと・項目ごとの下端と上端。積み上げなら、項目ごとに正の値は 0 から上へ、負の値は 0 から下へ、系列の順に積む。
    public static func segments(_ values: [[Double?]], stacked: Bool) -> [[JsonUIChartSegment?]] {
        segments(values, stacked: stacked, groups: [])
    }

    /// ``segments(_:stacked:)`` の、[groups] の組ごとに積むもの。[groups] は系列ごとの組の番号（同じ組の系列どうしで積む。
    /// 空・足りない系列は組 0）。
    public static func segments(_ values: [[Double?]], stacked: Bool, groups: [Int]) -> [[JsonUIChartSegment?]] {
        let count = values.map(\.count).max() ?? 0
        var positive: [Int: [Double]] = [:]
        var negative: [Int: [Double]] = [:]
        return values.enumerated().map { j, row in
            let group = j < groups.count ? groups[j] : 0
            return row.enumerated().map { i, value -> JsonUIChartSegment? in
                guard let value, value.isFinite else { return nil }
                guard stacked else { return JsonUIChartSegment(base: 0, value: value) }
                if value >= 0 {
                    let base = positive[group]?[i] ?? 0
                    positive[group, default: [Double](repeating: 0, count: count)][i] = base + value
                    return JsonUIChartSegment(base: base, value: base + value)
                }
                let base = negative[group]?[i] ?? 0
                negative[group, default: [Double](repeating: 0, count: count)][i] = base + value
                return JsonUIChartSegment(base: base, value: base + value)
            }
        }
    }

    /// なめらかな線（`curve: smooth`）の、続く点の値 [values] の間ごとの制御点（数は点の数 − 1）。点は等しい間で並ぶとして、
    /// 単調な 3 次エルミート曲線（Steffen の方法）にする：間の傾きを d とし、中の点の傾きは前後の d が同じ符号なら
    /// 符号 × min(|前の d|, |後の d|, |前後の d の平均| / 2) × 2、違う符号（山・谷）なら 0、端の点はその間の d。
    /// 制御点は値 + 傾き / 3 と 次の値 − 次の傾き / 3。この傾きなら、曲線は隣り合う 2 点の値の間から出ない。
    public static func smooth(_ values: [Double]) -> [JsonUIChartCubic] {
        guard values.count >= 2 else { return [] }
        let d = zip(values, values.dropFirst()).map { $1 - $0 }
        var slopes = [Double](repeating: 0, count: values.count)
        slopes[0] = d[0]
        slopes[values.count - 1] = d[d.count - 1]
        for i in 1..<(values.count - 1) {
            let a = d[i - 1], b = d[i]
            guard a * b > 0 else { continue }
            let sign: Double = a > 0 ? 1 : -1
            slopes[i] = sign * 2 * Swift.min(abs(a), abs(b), abs(a + b) / 4)
        }
        // 差が数の範囲を超えた（無限大）所は傾きを 0 にする（制御点を有限に保つ）。
        for i in slopes.indices where !slopes[i].isFinite { slopes[i] = 0 }
        return d.indices.map { i in
            JsonUIChartCubic(control1: values[i] + slopes[i] / 3, control2: values[i + 1] - slopes[i + 1] / 3)
        }
    }

    /// 円の割合。値の無い項目・0 以下の項目は大きさ 0。正の値が無ければどれも大きさ 0。
    public static func slices(_ values: [Double?]) -> [JsonUIChartSlice] {
        let sizes = values.map { v -> Double in v.map { $0.isFinite && $0 > 0 ? $0 : 0 } ?? 0 }
        let total = sizes.reduce(0, +)
        guard total > 0, total.isFinite else { return sizes.map { _ in JsonUIChartSlice(start: 0, end: 0) } }
        var sum = 0.0
        return sizes.map { size in
            defer { sum += size }
            return JsonUIChartSlice(start: sum / total, end: (sum + size) / total)
        }
    }

    /// 項目 [item] の系列 [series] の棒の、描く幅を 1 とした書き始め側からの位置と幅。項目は等しい幅に分け、棒（の組）は項目の幅の
    /// ``barGroupFraction`` を真ん中に置く。積み上げでない 2 つ以上の系列は、組を系列の数で等分して並べる。
    public static func bar(item: Int, series: Int, itemCount: Int, seriesCount: Int, stacked: Bool) -> JsonUIChartBar {
        guard itemCount > 0 else { return JsonUIChartBar(start: 0, width: 0) }
        let band = 1 / Double(itemCount)
        let group = band * barGroupFraction
        let groupStart = Double(item) * band + (band - group) / 2
        guard !stacked, seriesCount > 1 else { return JsonUIChartBar(start: groupStart, width: group) }
        let width = group / Double(seriesCount)
        return JsonUIChartBar(start: groupStart + Double(series) * width, width: width)
    }

    /// 項目 [item] の真ん中の、描く幅を 1 とした書き始め側からの位置（線・面の点と、横の軸の名前の位置）。
    public static func center(item: Int, itemCount: Int) -> Double {
        guard itemCount > 0 else { return 0 }
        return (Double(item) + 0.5) / Double(itemCount)
    }

    /// 横の軸の名前を何項目おきに出すか（0・その倍数の項目だけ出す）。項目の幅 [band] の倍数が、いちばん広い名前の幅 [labelWidth] と
    /// 間の 4 を合わせた幅以上になる最小の数（最大は項目の数）。
    public static func labelStride(itemCount: Int, band: Double, labelWidth: Double) -> Int {
        guard itemCount > 1, band.isFinite, band > 0, labelWidth.isFinite else { return 1 }
        var k = 1
        while k < itemCount, Double(k) * band < labelWidth + 4 { k += 1 }
        return k
    }

    /// 縦の軸の目盛り [index] の文字を出すか。目盛りの間が文字の高さより狭いとき（大きな文字など）は [labelStride] で
    /// [stride] おきに間引き、0 の目盛りがあれば 0 を必ず残す（0 から数える）。線は間引かない。
    public static func tickLabelShown(index: Int, ticks: [Double], stride: Int) -> Bool {
        guard stride > 1 else { return true }
        let anchor = ticks.firstIndex(of: 0) ?? 0
        let offset = (index - anchor) % stride
        return offset == 0
    }

    /// 押した所の項目。[position] は描く所の幅を 1 とした書き始め側からの位置（0〜1。両端を含む）。項目の幅で等分した
    /// どの項目に入るか（右端の 1 は最後の項目）。項目が無い・範囲の外・数でなければ `nil`。
    public static func item(at position: Double, itemCount: Int) -> Int? {
        guard itemCount > 0, position.isFinite, position >= 0, position <= 1 else { return nil }
        return Swift.min(Int((position * Double(itemCount)).rounded(.down)), itemCount - 1)
    }

    /// 円を押した所の項目。[dx]・[dy] は真ん中からのずれ（右と下が正）、[radius] は外の半径、[hole] は穴の半径（円は 0）。
    /// 真ん中からの距離が穴の半径以上・外の半径以下で、真上から時計回りの割合（0 以上 1 未満）が切れの始まり以上・終わり未満の
    /// 項目（大きさ 0 の切れは選ばない）。どれにも入らなければ `nil`。
    public static func slice(dx: Double, dy: Double, radius: Double, hole: Double, slices: [JsonUIChartSlice]) -> Int? {
        guard dx.isFinite, dy.isFinite, radius > 0 else { return nil }
        let distance = (dx * dx + dy * dy).squareRoot()
        guard distance <= radius, distance >= hole else { return nil }
        // 0 - dy にする（-dy は dy が 0 のとき -0 になり、atan2(0, -0) が真下の π になる）。
        var turn = atan2(dx, 0 - dy) / (2 * Double.pi)
        if turn < 0 { turn += 1 }
        if turn >= 1 { turn = 0 }
        return slices.firstIndex { $0.end > $0.start && $0.start <= turn && turn < $0.end }
    }

    /// 出たときの動きの進み（0〜1）。出てからの [elapsed] ミリ秒を長さ [duration] で割って 0〜1 に収め、
    /// 1 − (1 − t)³ で終わりにかけてゆるめる。数でない・長さが 0 以下なら 1（動かさない）。
    public static func reveal(elapsed: Double, duration: Double) -> Double {
        guard elapsed.isFinite, duration.isFinite, duration > 0 else { return 1 }
        let t = Swift.min(Swift.max(elapsed / duration, 0), 1)
        let rest = 1 - t
        return 1 - rest * rest * rest
    }

    /// 吹き出しの書き始め側の端。項目の真ん中 [center] に吹き出しの真ん中を合わせ、幅 [available] の中へ収める（入らなければ 0）。
    public static func tooltipStart(center: Double, width: Double, available: Double) -> Double {
        guard center.isFinite, width.isFinite, available.isFinite else { return 0 }
        return Swift.max(0, Swift.min(center - width / 2, available - width))
    }

    /// raw 以上の、1・2・5 × 10^e のいちばん小さい値の (1・2・5, e)。
    private static func niceStep(_ raw: Double) -> (Int, Int) {
        var e = 0
        if raw >= 1 {
            while e < 400, power10(e + 1) <= raw { e += 1 }
        } else {
            while e > -400, power10(e) > raw { e -= 1 }
        }
        let m = raw / power10(e)
        let s = m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10
        return s == 10 ? (1, e + 1) : (s, e)
    }

    /// k × s × 10^e（10^e の割り算・掛け算は 1 回にして、0.1 + 0.2 のような誤差を出さない）。
    private static func multiple(_ k: Double, _ s: Int, _ e: Int) -> Double {
        e >= 0 ? k * Double(s) * power10(e) : k * Double(s) / power10(-e)
    }

    /// 10^n（n が負なら 1 / 10^-n）。掛け算を n 回くり返す（両 OS で同じ値になるように、`pow` を使わない）。
    private static func power10(_ n: Int) -> Double {
        if n < 0 { return 1 / power10(-n) }
        var r = 1.0
        for _ in 0..<n { r *= 10 }
        return r
    }
}

extension PropReader {
    /// `chart` の `props`。`items`（オブジェクトの配列）の各項目から、`label` のパスで名前を、`series` の各 `value` のパスで値を読む。
    func chart() -> JsonUIComponent.Chart {
        typealias Chart = JsonUIComponent.Chart
        let variant = choice("variant", JsonUIChartVariant.allCases) ?? .bar
        let label = read("label", "a dot-separated path such as \"month\"") { $0.stringValue.flatMap { JsonPath(parsing: $0) } }
        var items = read("items", "an array of objects", { $0.arrayValue }) ?? []
        if items.count > Chart.maxItems {
            report?(JsonUIIssue(.invalidProp, at: "\(location).items", "only the first \(Chart.maxItems) items are shown"))
            items = Array(items.prefix(Chart.maxItems))
        }
        // オブジェクトでない項目は報告して飛ばす。
        var objects: [(index: Int, value: JsonValue)] = []
        for (i, item) in items.enumerated() {
            if case .object = item {
                objects.append((i, item))
            } else {
                report?(JsonUIIssue(.invalidProp, at: "\(location).items.\(i)", "expected an object"))
            }
        }
        let labels = objects.map { item -> String in
            guard let label else { return "" }
            let at = "\(location).items.\(item.index).\(label.description)"
            switch item.value.value(at: label) {
            case nil, .null?: return ""
            case .array?, .object?:
                report?(JsonUIIssue(.invalidProp, at: at, "expected a string, number or bool"))
                return ""
            case let value?: return JsonUITemplate.embed(value)
            }
        }
        var series: [JsonUIChartSeries] = []
        let seriesAt = "\(location).series"
        switch props.exactValue(forKey: "series") {
        case nil, .null?:
            report?(JsonUIIssue(.invalidProp, at: seriesAt, "chart needs series"))
        case let .array(entries)?:
            if entries.isEmpty || entries.count > Chart.maxSeries {
                report?(JsonUIIssue(.invalidProp, at: seriesAt, "expected 1 to \(Chart.maxSeries) series"))
            }
            if variant.isCircular, entries.count > 1 {
                report?(JsonUIIssue(.invalidProp, at: seriesAt, "a pie or donut chart uses only the first series"))
            }
            for (j, entry) in entries.prefix(Chart.maxSeries).enumerated() {
                series.append(chartSeries(entry, at: "\(seriesAt).\(j)", items: objects, circular: variant.isCircular && j == 0))
            }
        default:
            report?(JsonUIIssue(.invalidProp, at: seriesAt, "expected an array of series"))
        }
        var min = number("min", "a number") { _ in true }
        var max = number("max", "a number") { _ in true }
        if let lo = min, let hi = max, lo >= hi {
            report?(JsonUIIssue(.invalidProp, at: "\(location).max", "max must be greater than min"))
            min = nil
            max = nil
        }
        let alt = text("alt")
        var chart = Chart(
            variant: variant, labels: labels, series: series, stacked: bool("stacked") ?? false, min: min, max: max,
            showLegend: bool("showLegend"), showGrid: bool("showGrid") ?? true,
            valuePrefix: text("valuePrefix"), valueSuffix: text("valueSuffix"), alt: alt.isEmpty ? nil : alt
        )
        chart.gradient = bool("gradient") ?? false
        chart.curve = choice("curve", JsonUIChartCurve.allCases) ?? .linear
        chart.tooltip = bool("tooltip") ?? false
        chart.animate = bool("animate") ?? false
        return chart
    }

    /// 系列 1 つ（`{name, value, color, variant}`）。読めない系列も位置（既定の色）を保つために、値の無い系列として残す。
    private func chartSeries(_ entry: JsonValue, at: String, items: [(index: Int, value: JsonValue)], circular: Bool) -> JsonUIChartSeries {
        guard case let .object(fields) = entry else {
            report?(JsonUIIssue(.invalidProp, at: at, "expected {name, value, color, variant}"))
            return JsonUIChartSeries(name: "", values: items.map { _ in nil })
        }
        reportUnknownKeys(fields, at: at, known: ["name", "value", "color", "variant"], "unknown series key")
        var reader = PropReader(props: fields, location: at, theme: theme, report: report)
        reader.code = code
        let path = reader.read("value", "a dot-separated path such as \"sales\"") { $0.stringValue.flatMap { JsonPath(parsing: $0) } }
        if path == nil, fields["value"] == nil || fields["value"] == .null {
            report?(JsonUIIssue(.invalidProp, at: "\(at).value", "a series needs value"))
        }
        let values = items.map { item -> Double? in
            guard let path else { return nil }
            let valueAt = "\(location).items.\(item.index).\(path.description)"
            switch item.value.value(at: path) {
            case nil, .null?: return nil
            case let .number(n)?:
                if circular, n < 0 {
                    report?(JsonUIIssue(.invalidProp, at: valueAt, "a pie or donut chart needs values of 0 or more"))
                    return nil
                }
                return n
            default:
                report?(JsonUIIssue(.invalidProp, at: valueAt, "expected a number"))
                return nil
            }
        }
        let variant = reader.choice("variant", [JsonUIChartVariant.bar, .line, .area])
        return JsonUIChartSeries(name: reader.text("name"), values: values, color: reader.color("color"), variant: variant)
    }
}
