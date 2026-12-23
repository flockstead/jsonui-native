import Foundation

extension JsonUIComponent {
    /// 紙吹雪を一度だけ舞わせる（仕様 13 節）。各片の位置・向き・色は ``pieces(atMilliseconds:width:height:)`` で決め、
    /// 両プラットフォームで同じにする（乱数は `seed` から作る mulberry32）。
    public struct Confetti: Sendable, Hashable {
        /// 片の数（1 以上 ``maxCount`` 以下）。
        public private(set) var count: Int
        /// 片の色（1 以上 ``maxColors`` 以下）。片ごとに乱数で選ぶ。
        public private(set) var colors: [JsonUIColor]
        /// どこから出すか。
        public var origin: JsonUIConfettiOrigin
        /// 舞い始めてから消え終わるまで（ミリ秒。``minDuration`` 以上 ``maxDuration`` 以下）。
        public private(set) var duration: Double
        /// 出てから舞い始めるまで（ミリ秒。0 以上 ``maxDelay`` 以下）。
        public private(set) var delay: Double
        /// 乱数の種（0 以上 4294967295 以下）。同じ種なら同じ舞い方になる。
        public var seed: UInt32
        /// 変わると舞わせ直す値（式の結果。既定 `null`）。
        public var trigger: JsonValue

        public static let defaultCount = 100
        public static let maxCount = 300
        public static let maxColors = 16
        public static let defaultDuration: Double = 4000
        public static let minDuration: Double = 1000
        public static let maxDuration: Double = 10000
        public static let maxDelay: Double = 10000
        /// 既定の色（黄・赤・青・緑・紫・白）。
        public static let defaultColors: [JsonUIColor] = ["#FFC107", "#FF5252", "#40C4FF", "#69F0AE", "#E040FB", "#FFFFFF"].compactMap(JsonUIColor.parse)
        /// 動きを止めたスクショのテストで描く時刻（ミリ秒）。舞い上がって広がったところ。
        public static let stillMilliseconds: Double = 1000

        /// 範囲の外の値は既定値（`count`・`duration`）か端（`delay`）にする。`colors` が空なら既定の色。
        public init(
            count: Int = defaultCount, colors: [JsonUIColor] = defaultColors, origin: JsonUIConfettiOrigin = .bottom,
            duration: Double = defaultDuration, delay: Double = 0, seed: UInt32 = 0, trigger: JsonValue = .null
        ) {
            self.count = (1...Self.maxCount).contains(count) ? count : Self.defaultCount
            self.colors = colors.isEmpty ? Self.defaultColors : Array(colors.prefix(Self.maxColors))
            self.origin = origin
            self.duration = duration.isFinite && duration >= Self.minDuration && duration <= Self.maxDuration ? duration : Self.defaultDuration
            self.delay = delay.isFinite ? min(max(delay, 0), Self.maxDelay) : 0
            self.seed = seed
            self.trigger = trigger
        }

        /// 舞い始めてから `milliseconds` ミリ秒の、見えている片（枠は `width` × `height`。pt / dp）。
        ///
        /// 始まる前・``duration`` 以後・枠が 0 以下・数でない値は空。片は出だしが 0〜220 ミリ秒ずれ、下に 40 を超えて抜けた片と、
        /// 薄くなって色の不透明度が 0 になった片は入れない。式は共有の表 `schema/samples/confetti/frames.json`（`gen_confetti.py`）。
        public func pieces(atMilliseconds milliseconds: Double, width: Double, height: Double) -> [JsonUIConfettiPiece] {
            // colors は init で空にならない（空なら既定の色）が、念のため空なら何も出さない（添字の範囲外で落とさない）。
            guard !colors.isEmpty, milliseconds.isFinite, width.isFinite, height.isFinite, width > 0, height > 0, milliseconds >= 0, milliseconds < duration else {
                return []
            }
            let fade = min(Physics.fade, duration / 2)
            let opacity = milliseconds <= duration - fade ? 1 : (duration - milliseconds) / fade
            var random = Mulberry32(seed: seed)
            var out: [JsonUIConfettiPiece] = []
            for i in 0..<count {
                let pieceDelay = random.next() * Physics.pieceDelay
                let shapeRoll = random.next(), a = random.next(), b = random.next()
                let shape: JsonUIConfettiShape
                let size: (width: Double, height: Double)
                if shapeRoll < 0.6 {
                    shape = .strip
                    size = (4.5 + a * 3.75, 9 + b * 7.5)
                } else {
                    shape = shapeRoll < 0.85 ? .square : .circle
                    size = (4.5 + a * 2.25, 4.5 + a * 2.25)
                }
                let color = colors[min(Int(random.next() * Double(colors.count)), colors.count - 1)]
                let direction = random.next(), speed = random.next()
                let spin = (random.next() * 2 - 1) * 8
                let rotation0 = random.next() * 2 * .pi
                let flip0 = random.next() * 2 * .pi
                let flipSpeed = 4.8 + random.next() * 8.4
                let wobble0 = random.next() * 2 * .pi
                let x0: Double, y0: Double, vx: Double, vy: Double
                switch origin {
                case .bottom:
                    let spread = direction * 2 - 1
                    let lane: (x: Double, angle: Double) = switch i % 3 {
                    case 0: (0.5, -90 + spread * 35)
                    case 1: (0.08, -62 + spread * 14)
                    default: (0.92, -118 + spread * 14)
                    }
                    let launch = height * Physics.drag * (0.55 + 0.45 * speed)
                    let radians = lane.angle * .pi / 180
                    (x0, y0, vx, vy) = (lane.x * width, height + 10, launch * cos(radians), launch * sin(radians))
                case .top:
                    (x0, y0, vx, vy) = (direction * width, -10 - speed * height * 0.25, 0, Physics.fall)
                }
                let tau = (milliseconds - pieceDelay) / 1000
                guard tau >= 0 else { continue }
                let eased = (1 - exp(-Physics.drag * tau)) / Physics.drag
                let x = x0 + vx * eased + Physics.wobble * (sin(wobble0 + Physics.wobbleSpeed * tau) - sin(wobble0))
                let y = y0 + Physics.fall * tau + (vy - Physics.fall) * eased
                guard y <= height + 40 else { continue }
                let rotation = rotation0 + spin * tau
                let flip = flip0 + flipSpeed * tau
                let shade = min(max(cos(flip) * 0.9 + sin(rotation) * 0.25, -1), 1) * Physics.shade
                let shaded = Self.shaded(color, shade: shade, opacity: opacity)
                guard shaded.alpha > 0 else { continue }
                out.append(JsonUIConfettiPiece(
                    index: i, shape: shape, x: x, y: y, width: size.width, height: size.height, rotation: rotation,
                    squash: max(abs(cos(flip)), Physics.minSquash), color: shaded
                ))
            }
            return out
        }

        /// 陰（負なら黒へ、正なら白へ寄せる割合）と、薄くなる分（不透明度に掛ける）を掛けた色。0.5 は切り上げる。
        static func shaded(_ color: JsonUIColor, shade: Double, opacity: Double) -> JsonUIColor {
            func channel(_ c: UInt8) -> UInt8 {
                let v = Double(c)
                let mixed = shade < 0 ? v * (1 + shade) : v + (255 - v) * shade
                return UInt8(min(max((mixed + 0.5).rounded(.down), 0), 255))
            }
            let alpha = UInt8(min(max((Double(color.alpha) * opacity + 0.5).rounded(.down), 0), 255))
            return JsonUIColor(red: channel(color.red), green: channel(color.green), blue: channel(color.blue), alpha: alpha)
        }

        /// 動きの定数（仕様 13 節・`gen_confetti.py` と同じ値）。
        enum Physics {
            /// 片ごとの出だしのずれの上限（ミリ秒）。
            static let pieceDelay: Double = 220
            /// 空気の抵抗（毎秒）。
            static let drag: Double = 3
            /// 落ちる速さの行き着く先（pt / dp 毎秒）。
            static let fall: Double = 150
            /// 横の揺れの幅（pt / dp）と速さ（ラジアン毎秒）。
            static let wobble: Double = 10
            static let wobbleSpeed: Double = 4
            /// 終わりに向けて薄くなる長さ（ミリ秒。長さの半分を超えない）。
            static let fade: Double = 900
            static let minSquash: Double = 0.08
            static let shade: Double = 0.45
        }
    }
}

/// 紙吹雪をどこから出すか。
public enum JsonUIConfettiOrigin: String, Sendable, Hashable, CaseIterable {
    /// 枠の下の 3 か所（中央・左右の端の近く）から打ち上げ、ひらひら落とす（既定）。
    case bottom
    /// 枠の上から降らせる。
    case top
}

/// 紙吹雪の片の形。
public enum JsonUIConfettiShape: String, Sendable, Hashable, CaseIterable {
    /// 細長い短冊。
    case strip
    /// 正方形。
    case square
    /// 円。
    case circle
}

/// ある時刻の紙吹雪の 1 片（``JsonUIComponent/Confetti/pieces(atMilliseconds:width:height:)``）。
public struct JsonUIConfettiPiece: Sendable, Hashable {
    /// 何番目の片か。
    public var index: Int
    public var shape: JsonUIConfettiShape
    /// 片の中心（紙吹雪の枠の左上から。pt / dp）。
    public var x: Double
    public var y: Double
    /// 片の大きさ（縮める前。pt / dp）。
    public var width: Double
    public var height: Double
    /// 面の中の回転（ラジアン。時計回りが正）。回してから縦を ``squash`` 倍に縮めて描く。
    public var rotation: Double
    /// 縦の縮み（裏返る見かけ。0.08 以上 1 以下）。
    public var squash: Double
    /// 陰と薄くなる分を掛けた色。
    public var color: JsonUIColor
}

/// 32 ビットの小さな乱数（mulberry32）。両プラットフォームで同じ列を出す（Kotlin は `Int` の折り返しで同じ計算をする）。
struct Mulberry32 {
    private var state: UInt32

    init(seed: UInt32) { state = seed }

    /// 0 以上 1 未満。
    mutating func next() -> Double {
        state = state &+ 0x6D2B_79F5
        var z = state
        z = (z ^ (z >> 15)) &* (z | 1)
        z ^= z &+ ((z ^ (z >> 7)) &* (z | 61))
        return Double(z ^ (z >> 14)) / 4_294_967_296
    }
}

extension PropReader {
    /// `confetti` の `props` を読む（仕様 13 節）。`colors` は 1 つでも読めなければ全体を報告して既定の色。`trigger` はそのまま持つ。
    func confetti() -> JsonUIComponent.Confetti {
        typealias C = JsonUIComponent.Confetti
        func integer(_ key: String, _ range: ClosedRange<Double>) -> Double? {
            read(key, "an integer from \(Int64(range.lowerBound)) to \(Int64(range.upperBound))") { value -> Double? in
                guard case let .number(n) = value, range.contains(n), n.rounded(.towardZero) == n else { return nil }
                return n
            }
        }
        func milliseconds(_ key: String, _ range: ClosedRange<Double>) -> Double? {
            read(key, "a number of milliseconds from \(Int(range.lowerBound)) to \(Int(range.upperBound))") { value -> Double? in
                guard case let .number(n) = value, range.contains(n) else { return nil }
                return PropReader.unsigned(n)
            }
        }
        let colors = read("colors", "1 to \(C.maxColors) colors") { value -> [JsonUIColor]? in
            guard let items = value.arrayValue, !items.isEmpty, items.count <= C.maxColors else { return nil }
            let parsed = items.compactMap { $0.isNull ? nil : colorOrToken($0) }
            return parsed.count == items.count ? parsed : nil
        }
        return C(
            count: integer("count", 1...Double(C.maxCount)).map { Int($0) } ?? C.defaultCount,
            colors: colors ?? C.defaultColors,
            origin: choice("origin", JsonUIConfettiOrigin.allCases) ?? .bottom,
            duration: milliseconds("duration", C.minDuration...C.maxDuration) ?? C.defaultDuration,
            delay: milliseconds("delay", 0...C.maxDelay) ?? 0,
            seed: integer("seed", 0...Double(UInt32.max)).map { UInt32($0) } ?? 0,
            trigger: props.exactValue(forKey: "trigger") ?? .null
        )
    }
}
