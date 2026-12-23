package io.github.flockstead.jsonui.core.style

/**
 * `aspectRatio` の枠の大きさ（仕様 12 節）を決める、純粋な関数。両方のレンダラがこれで枠の大きさを決める。
 *
 * 親が使わせてよい幅・高さ（決まっていなければ `null`）を、それぞれ `limit`（長さの上限 10000）までに抑え、その中に比を保ったまま
 * 収まるいちばん大きい枠にする（SwiftUI の `aspectRatio(_:contentMode: .fit)` と同じ。まず幅いっぱいにし、高さが足りなければ
 * 高さいっぱいにする）。とても細い・平たい比でも、比で決まる長さが上限を越えない（Compose の制約で表せない大きさで落ちない。#610）。
 * 表は `schema/samples/layout/aspect-fit.json`。Swift の `JsonUIAspectRatioFit` と同じ。
 */
public object JsonUIAspectRatioFit {
    /** 比で決まる長さの上限（pt / dp。固定の長さの上限と同じ）。 */
    public const val LIMIT: Double = 10_000.0

    /** 枠の大きさ。 */
    public data class Size(val width: Double, val height: Double)

    /**
     * 比 [ratio]（幅 ÷ 高さ）の枠の大きさ。[width]・[height] は親が使わせてよい長さ（無限・`null` は決まっていない）。
     * 比が 0 より大きい有限の数でなければ、比を掛けずに使わせてよい長さ（決まっていなければ 0）を返す。
     */
    public fun size(ratio: Double, width: Double?, height: Double?, limit: Double = LIMIT): Size {
        val w = available(width, limit)
        val h = available(height, limit)
        if (!(ratio > 0) || !ratio.isFinite()) return Size(if (w.isFinite()) w else 0.0, if (h.isFinite()) h else 0.0)
        val tall = w / ratio
        if (tall <= h) return Size(w, tall)
        return Size(h * ratio, h)
    }

    /** 使わせてよい長さを 0〜[limit] に収める（`null`・無限は [limit]、負・NaN は 0）。 */
    private fun available(value: Double?, limit: Double): Double {
        val cap = if (limit.isNaN()) 0.0 else maxOf(limit, 0.0)
        if (value == null) return cap
        if (value.isNaN()) return 0.0
        return value.coerceIn(0.0, cap)
    }
}
