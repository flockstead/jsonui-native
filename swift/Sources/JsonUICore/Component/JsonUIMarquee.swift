import Foundation

extension JsonUIComponent {
    /// 中身（子を横に並べたもの）を、帯の中で横に流し続ける（仕様 13 節）。中身の位置は ``offset(atSeconds:contentWidth:frameWidth:paused:)``
    /// で決め、両プラットフォームで同じにする。
    public struct Marquee: Sendable, Hashable {
        /// 流れる速さ（pt / dp 毎秒）。0 より大きく ``maxSpeed`` 以下。
        public private(set) var speed: Double
        /// 中身が進む向き。既定は `start`（書き始めの端へ向かう。左から右の画面なら左へ）。
        public var direction: JsonUIMarqueeDirection
        /// 子と子の間隔（pt / dp。`row` と同じ）。
        public var spacing: Double
        /// 子の縦方向の揃え（`row` と同じ。`start` は上、`end` は下）。既定は `center`。
        public var alignment: JsonUIAlignment

        /// `speed` の既定（pt / dp 毎秒）。
        public static let defaultSpeed: Double = 30
        /// `speed` の上限（pt / dp 毎秒）。
        public static let maxSpeed: Double = 1000

        /// `speed` が 0 以下・数でないときは ``defaultSpeed``、``maxSpeed`` を超えるときは ``maxSpeed`` にする。
        public init(speed: Double = defaultSpeed, direction: JsonUIMarqueeDirection = .start, spacing: Double = 0, alignment: JsonUIAlignment = .center) {
            self.speed = speed.isFinite && speed > 0 ? min(speed, Self.maxSpeed) : Self.defaultSpeed
            self.direction = direction
            self.spacing = spacing
            self.alignment = alignment
        }

        /// 時刻 `seconds`（流し始めてからの秒）の、中身の先頭の位置（帯の先頭から、書き終わりの向きを正とする pt / dp）。
        ///
        /// 1 周は（中身の幅 + 帯の幅）を ``speed`` で進む時間。`start` は 0 から中身が先頭の端の外へ出切るまで進み、出切ったら末尾の端の外から
        /// 入って 0 に戻る（`end` はその逆）。中身が帯より短くても長くても同じように流す。`paused`（視差効果を減らす・裏にいる・スクショのテスト）、
        /// 0 秒以下、幅が 0 以下、数でない値のときは動かさず 0。
        public func offset(atSeconds seconds: Double, contentWidth: Double, frameWidth: Double, paused: Bool) -> Double {
            guard !paused, seconds.isFinite, contentWidth.isFinite, frameWidth.isFinite, seconds > 0, contentWidth > 0, frameWidth > 0 else {
                return 0
            }
            let period = contentWidth + frameWidth
            let moved = (speed * seconds).truncatingRemainder(dividingBy: period)
            switch direction {
            case .start: return moved <= contentWidth ? -moved : period - moved
            case .end: return moved <= frameWidth ? moved : moved - period
            }
        }
    }
}

/// `marquee` の中身が進む向き。書字方向に従う（左から右の画面なら `start` は左）。
public enum JsonUIMarqueeDirection: String, Sendable, Hashable, CaseIterable {
    case start, end
}

extension PropReader {
    /// `marquee` の `props` を読む。`speed` は 0 より大きく 1000 以下の数、`direction` は `start` / `end`、`spacing`・`alignment` は `row` と同じ。
    func marquee() -> JsonUIComponent.Marquee {
        let cap = JsonUIComponent.Marquee.maxSpeed
        let speed = read("speed", "a number greater than 0 and at most \(Int(cap))") { value -> Double? in
            guard case let .number(n) = value, n > 0, n <= cap else { return nil }
            return n
        }
        return JsonUIComponent.Marquee(
            speed: speed ?? JsonUIComponent.Marquee.defaultSpeed,
            direction: choice("direction", JsonUIMarqueeDirection.allCases) ?? .start,
            spacing: length("spacing") ?? 0,
            alignment: choice("alignment", JsonUIAlignment.allCases) ?? .center
        )
    }
}
