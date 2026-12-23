import Foundation

extension JsonUIComponent {
    /// 読み込み中に出す、形だけの仮の表示（スケルトン。仕様 13 節）。明滅の明るさと行の幅はここで決め、両プラットフォームで同じにする。
    public struct Skeleton: Sendable, Hashable {
        /// 形。
        public var shape: JsonUISkeletonShape
        /// 文字の行の数（`text` のときだけ使う。1〜``maxLines``）。
        public private(set) var lines: Int
        /// 塗りの色。`nil` なら既定（``defaultColor``）。
        public var color: JsonUIColor?

        /// `lines` の上限。
        public static let maxLines = 20
        /// 既定の塗りの色（薄い灰色。明るい表示・暗い表示のどちらでも見える半透明。`progress` の溝と同じ灰）。
        public static let defaultColor = JsonUIColor(red: 0x78, green: 0x78, blue: 0x80, alpha: 0x33)
        /// 文字の行の高さ・行の間・角の丸み（pt / dp）。
        public static let lineHeight: Double = 12
        public static let lineSpacing: Double = 8
        public static let lineCornerRadius: Double = 4
        /// `rect` の角の丸みと、高さを書かなかったときの高さ（pt / dp）。
        public static let rectCornerRadius: Double = 8
        public static let rectHeight: Double = 16
        /// `circle` の大きさを書かなかったときの直径（pt / dp）。
        public static let circleSize: Double = 40
        /// 明滅の 1 周の秒数と、いちばん暗いときの不透明度。
        public static let pulsePeriod: Double = 1.6
        public static let pulseMinOpacity: Double = 0.4

        /// `lines` は 1〜``maxLines`` に収める。
        public init(shape: JsonUISkeletonShape = .text, lines: Int = 1, color: JsonUIColor? = nil) {
            self.shape = shape
            self.lines = min(max(lines, 1), Self.maxLines)
            self.color = color
        }

        /// `text` の高さ（行の高さと行の間の和）。
        public var textHeight: Double {
            Double(lines) * Self.lineHeight + Double(lines - 1) * Self.lineSpacing
        }

        /// `index` 行目（0 から）の幅の、枠の幅に対する割合。2 行以上の最後の行だけ短くする（段落の終わりに見せる）。
        public func lineWidthFraction(_ index: Int) -> Double {
            lines > 1 && index == lines - 1 ? 0.6 : 1
        }

        /// 時刻 `seconds`（秒）の明滅の不透明度（``pulseMinOpacity``〜1）。0 秒で 1、半周で最も暗く、1 周で 1 に戻る。
        /// `reduceMotion`（端末の「視差効果を減らす」「アニメーションを削除」）なら明滅せず、いつも 1。
        public static func pulseOpacity(atSeconds seconds: Double, reduceMotion: Bool) -> Double {
            guard !reduceMotion, seconds.isFinite else { return 1 }
            let phase = seconds.truncatingRemainder(dividingBy: pulsePeriod) / pulsePeriod
            let middle = (1 + pulseMinOpacity) / 2
            return middle + (1 - middle) * cos(2 * Double.pi * phase)
        }
    }
}

/// スケルトン（`skeleton`）の形。
public enum JsonUISkeletonShape: String, Sendable, Hashable, CaseIterable {
    /// 文字の行の帯（既定）。幅いっぱい、`lines` 行。
    case text
    /// 角の丸い箱（画像・カードの代わり）。枠いっぱい。
    case rect
    /// 丸（アイコン・顔写真の代わり）。枠に収まる大きさ。
    case circle
}

extension PropReader {
    /// `skeleton` の `props` を読む。`lines` は 1〜20 の整数（`text` 以外では使わないが、読めなければ報告する）。
    func skeleton() -> JsonUIComponent.Skeleton {
        let cap = JsonUIComponent.Skeleton.maxLines
        let lines = read("lines", "an integer from 1 to \(cap)") { value -> Int? in
            guard case let .number(n) = value, n >= 1, n <= Double(cap), n.rounded(.towardZero) == n else { return nil }
            return Int(n)
        }
        return JsonUIComponent.Skeleton(
            shape: choice("shape", JsonUISkeletonShape.allCases) ?? .text,
            lines: lines ?? 1,
            color: color("color")
        )
    }
}
