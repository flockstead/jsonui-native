import Foundation

/// `zoomable` の `image`（仕様 13 節）の拡大の状態。ピンチ・ダブルタップ・ずらしで次の状態を決める純粋な遷移で、
/// 両プラットフォームで同じ値になる（表は `schema/samples/image/zoom.json`）。
///
/// 描くときは、枠の真ん中を中心に ``scale`` 倍にし、そのあと ``offsetX``・``offsetY``（pt / dp）だけずらす。
/// ずらしは、拡大した絵が枠の外に余白を見せない範囲に収める（どちらの向きも 枠の長さ × (倍率 − 1) ÷ 2 まで）。
public struct JsonUIImageZoom: Sendable, Hashable {
    /// 倍率の上限と下限。下限は元の大きさ（縮めない）。
    public static let maxScale: Double = 4
    public static let minScale: Double = 1
    /// 元の大きさでダブルタップしたときの倍率。
    public static let doubleTapScale: Double = 2.5
    /// ピンチを終えたとき、この倍率より小さければ元の大きさに戻す（1 の近くで止まって、めくれなくならないように）。
    public static let settleScale: Double = 1.05
    /// ダブルタップで拡大・元に戻すときに動かす長さ（ミリ秒）。速さの変わり方は easeOut（3 次ベジェ 0, 0, 0.58, 1）。
    public static let doubleTapMillis = 250
    /// ピンチを終えて元の大きさに戻すときに動かす長さ（ミリ秒）。速さの変わり方は easeOut。
    public static let settleMillis = 200
    /// 元の大きさ（拡大していない）。
    public static let identity = JsonUIImageZoom(scale: 1, offsetX: 0, offsetY: 0)

    /// 倍率（``minScale``〜``maxScale``）。
    public private(set) var scale: Double
    /// 拡大した後のずらし（pt / dp。右・下が正）。
    public private(set) var offsetX: Double
    public private(set) var offsetY: Double

    /// 倍率とずらしを、枠の大きさ `width`×`height` で収めて作ります。数でない値（NaN・無限）は元の大きさとして扱います。
    public init(scale: Double, offsetX: Double, offsetY: Double, width: Double = .infinity, height: Double = .infinity) {
        let s = scale.isFinite ? min(max(scale, Self.minScale), Self.maxScale) : Self.minScale
        self.scale = s
        self.offsetX = Self.clamp(offsetX, scale: s, length: width)
        self.offsetY = Self.clamp(offsetY, scale: s, length: height)
    }

    /// 拡大しているか（ずらせるのは拡大しているときだけ。元の大きさの横のドラッグは `pager` のめくりに渡す）。
    public var isZoomed: Bool { scale > Self.minScale }

    /// ピンチで倍率を `factor` 倍にします（枠の真ん中を中心に拡大し、真ん中に見えている所を真ん中に残す）。
    public func pinched(by factor: Double, width: Double, height: Double) -> JsonUIImageZoom {
        guard factor.isFinite, factor > 0 else { return self }
        // 掛けてあふれたら（無限）、上限として扱う。
        let target = scale * factor
        let next = JsonUIImageZoom(scale: target.isFinite ? target : Self.maxScale, offsetX: 0, offsetY: 0)
        let ratio = next.scale / scale
        return JsonUIImageZoom(scale: next.scale, offsetX: offsetX * ratio, offsetY: offsetY * ratio, width: width, height: height)
    }

    /// ピンチを終えたときの状態。倍率が ``settleScale`` より小さければ元の大きさに戻し、そうでなければ変えません。
    public func settled() -> JsonUIImageZoom {
        scale < Self.settleScale ? .identity : self
    }

    /// 指でずらします。拡大していなければ変えません。
    public func panned(dx: Double, dy: Double, width: Double, height: Double) -> JsonUIImageZoom {
        guard isZoomed, dx.isFinite, dy.isFinite else { return self }
        return JsonUIImageZoom(scale: scale, offsetX: offsetX + dx, offsetY: offsetY + dy, width: width, height: height)
    }

    /// 枠の中の点 (`x`, `y`)（左上から。pt / dp）でダブルタップしたときの状態。拡大していれば元の大きさに戻し、
    /// 元の大きさなら ``doubleTapScale`` 倍にして、押した所を指の下に残す（収められる範囲で）。
    public func doubleTapped(x: Double, y: Double, width: Double, height: Double) -> JsonUIImageZoom {
        if isZoomed { return .identity }
        let s = Self.doubleTapScale
        let dx = x.isFinite && width.isFinite ? (x - width / 2) * (1 - s) : 0
        let dy = y.isFinite && height.isFinite ? (y - height / 2) * (1 - s) : 0
        return JsonUIImageZoom(scale: s, offsetX: dx, offsetY: dy, width: width, height: height)
    }

    private static func clamp(_ offset: Double, scale: Double, length: Double) -> Double {
        guard offset.isFinite else { return 0 }
        guard length.isFinite else { return scale > minScale ? offset : 0 }
        let limit = max(length, 0) * (scale - 1) / 2
        // -0 は 0 にそろえる（Kotlin の等しさと合わせる）。
        return min(max(offset, -limit), limit) + 0
    }
}
