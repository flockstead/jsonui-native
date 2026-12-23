/// `aspectRatio` の枠の大きさ（仕様 12 節）を決める、純粋な関数。両方のレンダラがこれで枠の大きさを決める。
///
/// 親が使わせてよい幅・高さ（決まっていなければ `nil`）を、それぞれ `limit`（長さの上限 10000）までに抑え、その中に比を保ったまま
/// 収まるいちばん大きい枠にする（SwiftUI の `aspectRatio(_:contentMode: .fit)` と同じ。まず幅いっぱいにし、高さが足りなければ
/// 高さいっぱいにする）。とても細い・平たい比でも、比で決まる長さが上限を越えない（Compose の制約で表せない大きさで落ちない。#610）。
/// 表は `schema/samples/layout/aspect-fit.json`。
public enum JsonUIAspectRatioFit {
    /// 比で決まる長さの上限（pt / dp。固定の長さの上限と同じ）。
    public static let limit = 10_000.0

    /// 枠の大きさ。
    public struct Size: Sendable, Hashable {
        public var width: Double
        public var height: Double

        public init(width: Double, height: Double) {
            self.width = width
            self.height = height
        }
    }

    /// 比 `ratio`（幅 ÷ 高さ）の枠の大きさ。`width`・`height` は親が使わせてよい長さ（無限・`nil` は決まっていない）。
    /// 比が 0 より大きい有限の数でなければ、比を掛けずに使わせてよい長さ（決まっていなければ 0）を返す。
    public static func size(ratio: Double, width: Double?, height: Double?, limit: Double = limit) -> Size {
        let w = available(width, limit: limit)
        let h = available(height, limit: limit)
        guard ratio > 0, ratio.isFinite else { return Size(width: w.isFinite ? w : 0, height: h.isFinite ? h : 0) }
        let tall = w / ratio
        if tall <= h { return Size(width: w, height: tall) }
        return Size(width: h * ratio, height: h)
    }

    /// 使わせてよい長さを 0〜`limit` に収める（`nil`・無限は `limit`、負・NaN は 0）。
    private static func available(_ value: Double?, limit: Double) -> Double {
        let cap = limit.isNaN ? 0 : max(limit, 0)
        guard let value else { return cap }
        guard !value.isNaN else { return 0 }
        return min(max(value, 0), cap)
    }
}
