/// 数値を選ぶ `slider`（`docs/spec/schema-v1.md` の 13.1 節）。
///
/// 値は `bind` の Store のパスに書きます。`range` が偽なら数値 1 つ、真なら `[下限, 上限]` の配列。レンダラは `bind` の値から
/// `value(of:location:report:)`（範囲なら `bounds(of:location:report:)`）で表示する位置を決め、動かされたら `slide(to:current:)`
/// （範囲なら `slide(_:to:current:)`）で書く値を決めて `JsonUIStore.set` で書きます。`onChange` は指を離したときに 1 回だけ、
/// 動かし始めたときの値から変わっていれば実行します（`shouldRunOnChange(atStart:atEnd:)`）。
extension JsonUIComponent {
    public struct Slider: Sendable, Hashable {
        /// 値を書く Store のパス（`state.` から始まる）。読めなければ `nil` で、動かせない。
        public var bind: JsonPath?
        /// 選べる最小の値。
        public private(set) var min: Double
        /// 選べる最大の値（`min` 以上）。
        public private(set) var max: Double
        /// 刻み（`min` から数える。正の数）。`nil` なら刻まない。
        public private(set) var step: Double?
        /// `true` なら下限と上限の 2 つのつまみで範囲を選ぶ（`props.range`）。
        public var isRange: Bool
        /// `true` なら動かせない。
        public var disabled: Bool
        /// 選んだ所（つまみと、つまみまでの溝）の色。`nil` なら OS の既定。
        public var tint: JsonUIColor?

        /// `min`・`max` に書ける大きさ（絶対値）。幅が倍精度で数えられるように、これより大きい数は報告して収める。
        public static let maxMagnitude: Double = 1e15

        /// `min`・`max` は `±maxMagnitude` に収め（数でなければ 0・1）、`max` が `min` より小さければ `max` を `min` にする
        /// （読むときは `resolve` が報告する）。`step` が正の有限の数でなければ刻まない。
        public init(
            bind: JsonPath?, min: Double = 0, max: Double = 1, step: Double? = nil, isRange: Bool = false, disabled: Bool = false,
            tint: JsonUIColor? = nil
        ) {
            let limit = Self.maxMagnitude
            let lower = min.isFinite ? Swift.min(Swift.max(min, -limit), limit) : 0
            let upper = max.isFinite ? Swift.min(Swift.max(max, -limit), limit) : 1
            self.bind = bind
            self.min = PropReader.unsigned(lower)
            self.max = PropReader.unsigned(Swift.max(upper, lower))
            self.step = step.flatMap { $0.isFinite && $0 > 0 ? $0 : nil }
            self.isRange = isRange
            self.disabled = disabled
            self.tint = tint
        }

        /// `bind` の値から、つまみの位置（`range` が偽のとき）を決めます。`null` は `min`。数値は刻みに合わせ、`min`〜`max` の外なら
        /// 収めて `invalidProp` を `location`（`<ノード>.props.bind`）に報告します（刻みに合っていないだけなら報告しない）。
        /// 数値でなければ報告して `min`。
        public func value(of value: JsonValue, location: String, report: JsonUIIssueReporter?) -> Double {
            switch value {
            case .null:
                return min
            case let .number(n) where n.isFinite:
                if n < min || n > max {
                    report?(JsonUIIssue(.invalidProp, at: location, "a slider value is from min to max"))
                }
                return snap(n)
            default:
                report?(JsonUIIssue(.invalidProp, at: location, "a slider shows a number"))
                return min
            }
        }

        /// `bind` の値から、2 つのつまみの位置（`range` が真のとき）を決めます。`null` は `min...max`。2 つの数値の配列は、それぞれ
        /// 刻みに合わせて `min`〜`max` に収め（外なら報告）、下限が上限より大きければ入れ替えて報告します。それ以外は報告して `min...max`。
        public func bounds(of value: JsonValue, location: String, report: JsonUIIssueReporter?) -> ClosedRange<Double> {
            switch value {
            case .null:
                return min...max
            case let .array(items):
                guard items.count == 2, case let .number(a) = items[0], case let .number(b) = items[1], a.isFinite, b.isFinite else {
                    break
                }
                if a < min || a > max || b < min || b > max {
                    report?(JsonUIIssue(.invalidProp, at: location, "a range slider value is from min to max"))
                }
                if a > b {
                    report?(JsonUIIssue(.invalidProp, at: location, "a range slider value is [lower, upper]"))
                }
                let (lower, upper) = (snap(Swift.min(a, b)), snap(Swift.max(a, b)))
                // `snap` は順を保つが、`ClosedRange` は逆の順で落ちるので、念のため並べてから作る。
                return Swift.min(lower, upper)...Swift.max(lower, upper)
            default:
                break
            }
            report?(JsonUIIssue(.invalidProp, at: location, "a range slider shows [lower, upper]"))
            return min...max
        }

        /// 動かされた位置 `raw` を、`min`〜`max` に収めて刻みに合わせます。刻みは `min`・`min + step`・`min + 2 × step`… と `max`
        /// （`max - min` が刻みで割り切れなくても `max` は選べる）の中で最も近いもの（真ん中ならば大きい方）。
        /// 刻みは 10 進の小数として数える（`0.1` 刻みの 3 つ目は `0.30000000000000004` ではなく `0.3`）。
        public func snap(_ raw: Double) -> Double {
            guard raw.isFinite else { return min }
            let clamped = Swift.min(Swift.max(raw, min), max)
            guard let step else { return PropReader.unsigned(clamped) }
            // 10 進に直した刻みが `min`・`max` からわずかにずれても、外には出さない。
            let stop = JsonUISliderStops(min: min, max: max, step: step).nearest(clamped)
            return PropReader.unsigned(Swift.min(Swift.max(stop, min), max))
        }

        /// つまみ（`range` が偽のとき）が `raw` の位置まで動かされたときに、`bind` に書く値を返します。`nil` なら書かない
        /// （刻みに合わせた位置が、今の値 `current` から決めた位置と同じ）。
        public func slide(to raw: Double, current: JsonValue) -> JsonValue? {
            let next = snap(raw)
            return next == value(of: current, location: "", report: nil) ? nil : .number(next)
        }

        /// 範囲のつまみ `thumb` が `raw` の位置まで動かされたときに、`bind` に書く `[下限, 上限]` を返します。下限のつまみは上限を、
        /// 上限のつまみは下限を越えない（越えたら、もう片方と同じ位置で止める）。`nil` なら書かない（今の値から決めた位置と同じ）。
        public func slide(_ thumb: JsonUISliderThumb, to raw: Double, current: JsonValue) -> JsonValue? {
            let now = bounds(of: current, location: "", report: nil)
            let moved = snap(raw)
            let next = switch thumb {
            case .lower: Swift.min(moved, now.upperBound)...now.upperBound
            case .upper: now.lowerBound...Swift.max(moved, now.lowerBound)
            }
            guard next != now else { return nil }
            return .array([.number(next.lowerBound), .number(next.upperBound)])
        }

        /// 読み上げの「増やす」「減らす」（Android はキーボードの矢印も）で 1 段動かしたときに書く値を返します。1 段は隣の刻み
        /// （刻みが無ければ `max - min` の 10 分の 1）。`thumb` は範囲のときのつまみ（範囲でなければ無視し、範囲で `nil` なら下限）。
        /// `nil` なら書かない（端で止まっている・範囲のつまみがもう片方に当たっている）。
        public func nudge(_ thumb: JsonUISliderThumb?, up: Bool, current: JsonValue) -> JsonValue? {
            guard isRange else { return slide(to: neighbor(of: value(of: current, location: "", report: nil), up: up), current: current) }
            let now = bounds(of: current, location: "", report: nil)
            let thumb = thumb ?? .lower
            return slide(thumb, to: neighbor(of: thumb == .lower ? now.lowerBound : now.upperBound, up: up), current: current)
        }

        /// 刻みに合った位置 `value` の 1 段上・下の位置。
        private func neighbor(of value: Double, up: Bool) -> Double {
            guard let step else { return snap(value + (max - min) / 10 * (up ? 1 : -1)) }
            let next = JsonUISliderStops(min: min, max: max, step: step).neighbor(of: value, up: up)
            return PropReader.unsigned(Swift.min(Swift.max(next, min), max))
        }

        /// 範囲で、押した横の座標 `x` に近いつまみ（`lower`・`upper` はつまみの中心の座標）。2 つの差が 1 未満（重なっている）なら
        /// `nil` で、最初に動かした向き（`thumb(movingBy:rightToLeft:)`）で決める。
        public static func nearestThumb(at x: Double, lower: Double, upper: Double) -> JsonUISliderThumb? {
            let toLower = abs(x - lower), toUpper = abs(x - upper)
            guard abs(toLower - toUpper) >= 1 else { return nil }
            return toLower < toUpper ? .lower : .upper
        }

        /// 重なったつまみを、横に `dx` 動かしたときに動かすつまみ。書き始め側から書き終わり側へ動かしたら上限、逆なら下限
        /// （`rightToLeft` なら左が書き終わり側）。`dx` が 0 なら `nil`（まだ決めない）。
        public static func thumb(movingBy dx: Double, rightToLeft: Bool) -> JsonUISliderThumb? {
            guard dx != 0 else { return nil }
            return (rightToLeft ? dx < 0 : dx > 0) ? .upper : .lower
        }

        /// 指を離したときに `onChange` を実行するか。動かし始めたときの Store の値 `atStart` と、今の値 `atEnd` が式の `==`
        /// （配列は要素ごと）で違えば実行する（動かして元の位置に戻したなら実行しない）。
        public static func shouldRunOnChange(atStart: JsonValue, atEnd: JsonValue) -> Bool {
            !atStart.strictlyEquals(atEnd)
        }
    }
}

/// 範囲の `slider` のつまみ。
public enum JsonUISliderThumb: String, Sendable, Hashable, CaseIterable {
    /// 下限のつまみ。
    case lower
    /// 上限のつまみ。
    case upper
}

/// 刻みの位置を数える。`min`・`max`・`step` を 10 進で 9 桁までの小数として表せるなら、10 の累乗を掛けた整数で数える
/// （両 OS とも IEEE 754 の倍精度で同じ結果になる）。表せなければ倍精度のまま数える。
/// 位置は `lower + k × unit`（`k` は 0 から `last` まで）と、そこに無ければ `upper`。
private struct JsonUISliderStops {
    private let lower: Double
    private let upper: Double
    private let unit: Double
    /// 掛けた 10 の累乗（倍精度のまま数えるなら 1）。
    private let scale: Double
    /// 最後の刻みの番号。
    private let last: Double

    init(min: Double, max: Double, step: Double) {
        if let scale = Self.scale(for: [min, max, step]), (step * scale).rounded() > 0 {
            (lower, upper, unit, self.scale) = ((min * scale).rounded(), (max * scale).rounded(), (step * scale).rounded(), scale)
        } else {
            (lower, upper, unit, scale) = (min, max, step, 1)
        }
        last = ((upper - lower) / unit).rounded(.down)
    }

    /// `value`（`min`〜`max` の中）に最も近い位置（真ん中ならば大きい方）。
    func nearest(_ value: Double) -> Double {
        let v = value * scale
        let k = Swift.min(((v - lower) / unit + 0.5).rounded(.down), last)
        let stop = self.stop(k)
        // 最後の刻みより先は、`upper` の方が近ければ `upper`。最後の刻みのときだけ見る（刻みの数が多く倍精度で数えると、
        // 途中の刻みの位置が `v` からずれ、ここに当たって順が逆になる。最後の刻みだけなら、`v` が大きいほど大きい位置になる）。
        if k == last, stop < upper, upper - v <= v - stop { return upper / scale }
        return Swift.min(stop, upper) / scale
    }

    /// 位置 `value`（`nearest` の結果）の 1 段上・下の位置。端なら `value` のまま。
    func neighbor(of value: Double, up: Bool) -> Double {
        // `value` は位置（`lower + k × unit` か `upper` を 10 の累乗で割った数）なので、掛け戻したら整数に丸める。丸めないと、
        // 掛けた誤差で `upper` の少し下になり（4.39 × 100 = 438.99999999999994）、1 段下げたときに最後の刻みを飛ばす。
        let v = scale == 1 ? value : (value * scale).rounded()
        let k: Double = v >= upper ? (stop(last) < upper ? last + 1 : last) : ((v - lower) / unit).rounded()
        let next = up ? k + 1 : k - 1
        if next < 0 { return lower / scale }
        if next > last { return upper / scale }
        return Swift.min(stop(next), upper) / scale
    }

    private func stop(_ k: Double) -> Double { lower + k * unit }

    /// すべての値が小数 `d` 桁（`d` は 0〜9）の 10 進の数として表せる最小の `10^d`。`x × 10^d` を整数に丸めて `10^d` で割ると
    /// `x` にちょうど戻るかで決める（小数 `d` 桁の 10 進の数に最も近い倍精度の数なら戻る）。整数にした値が 2^53 以上になるなら `nil`。
    private static func scale(for values: [Double]) -> Double? {
        for d in 0...9 {
            let scale = powersOfTen[d]
            let fits = values.allSatisfy { x in
                let n = (x * scale).rounded()
                return abs(n) < 9_007_199_254_740_992 && n / scale == x
            }
            if fits { return scale }
        }
        return nil
    }

    /// 10 の累乗（倍精度でちょうど表せる）。
    private static let powersOfTen: [Double] = [1, 10, 100, 1_000, 10_000, 100_000, 1_000_000, 10_000_000, 100_000_000, 1_000_000_000]
}

extension PropReader {
    /// `slider` の props。`min`・`max` は `±1e15` の中の数（既定は 0・1。外は報告して収める）で、`max` が `min` より小さければ `max` に報告して `min` にする。
    /// `step` は正の数（読めなければ報告して刻まない）。
    func slider() -> JsonUIComponent.Slider {
        let limit = JsonUIComponent.Slider.maxMagnitude
        func bound(_ key: String, _ fallback: Double) -> Double {
            guard let n = number(key, "a number", { $0.isFinite }) else { return fallback }
            if abs(n) > limit {
                report?(JsonUIIssue(.invalidProp, at: "\(location).\(key)", "expected a number from -1e15 to 1e15"))
                return n < 0 ? -limit : limit
            }
            return n
        }
        let lower = bound("min", 0)
        var upper = bound("max", 1)
        if upper < lower {
            report?(JsonUIIssue(.invalidProp, at: "\(location).max", "expected a number not less than min"))
            upper = lower
        }
        return JsonUIComponent.Slider(
            bind: bind(),
            min: lower,
            max: upper,
            step: number("step", "a positive number") { $0.isFinite && $0 > 0 },
            isRange: bool("range") ?? false,
            disabled: bool("disabled") ?? false,
            tint: color("tint")
        )
    }
}
