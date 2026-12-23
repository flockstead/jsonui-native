package io.github.flockstead.jsonui.core.component

/**
 * `zoomable` の `image`（仕様 13 節）の拡大の状態。ピンチ・ダブルタップ・ずらしで次の状態を決める純粋な遷移で、
 * 両プラットフォームで同じ値になる（表は `schema/samples/image/zoom.json`）。
 *
 * 描くときは、枠の真ん中を中心に [scale] 倍にし、そのあと [offsetX]・[offsetY]（pt / dp）だけずらす。
 * ずらしは、拡大した絵が枠の外に余白を見せない範囲に収める（どちらの向きも 枠の長さ × (倍率 − 1) ÷ 2 まで）。
 */
@ConsistentCopyVisibility
public data class JsonUIImageZoom private constructor(
    /** 倍率（[MIN_SCALE]〜[MAX_SCALE]）。 */
    val scale: Double,
    /** 拡大した後のずらし（pt / dp。右・下が正）。 */
    val offsetX: Double,
    val offsetY: Double,
) {
    /** 拡大しているか（ずらせるのは拡大しているときだけ。元の大きさの横のドラッグは `pager` のめくりに渡す）。 */
    val isZoomed: Boolean get() = scale > MIN_SCALE

    /** ピンチで倍率を [factor] 倍にします（枠の真ん中を中心に拡大し、真ん中に見えている所を真ん中に残す）。 */
    public fun pinched(factor: Double, width: Double, height: Double): JsonUIImageZoom {
        if (!factor.isFinite() || factor <= 0) return this
        // 掛けてあふれたら（無限）、上限として扱う。
        val target = scale * factor
        val next = of(if (target.isFinite()) target else MAX_SCALE, 0.0, 0.0)
        val ratio = next.scale / scale
        return of(next.scale, offsetX * ratio, offsetY * ratio, width, height)
    }

    /** ピンチを終えたときの状態。倍率が [SETTLE_SCALE] より小さければ元の大きさに戻し、そうでなければ変えません。 */
    public fun settled(): JsonUIImageZoom = if (scale < SETTLE_SCALE) IDENTITY else this

    /** 指でずらします。拡大していなければ変えません。 */
    public fun panned(dx: Double, dy: Double, width: Double, height: Double): JsonUIImageZoom {
        if (!isZoomed || !dx.isFinite() || !dy.isFinite()) return this
        return of(scale, offsetX + dx, offsetY + dy, width, height)
    }

    /**
     * 枠の中の点 ([x], [y])（左上から。pt / dp）でダブルタップしたときの状態。拡大していれば元の大きさに戻し、
     * 元の大きさなら [DOUBLE_TAP_SCALE] 倍にして、押した所を指の下に残す（収められる範囲で）。
     */
    public fun doubleTapped(x: Double, y: Double, width: Double, height: Double): JsonUIImageZoom {
        if (isZoomed) return IDENTITY
        val s = DOUBLE_TAP_SCALE
        val dx = if (x.isFinite() && width.isFinite()) (x - width / 2) * (1 - s) else 0.0
        val dy = if (y.isFinite() && height.isFinite()) (y - height / 2) * (1 - s) else 0.0
        return of(s, dx, dy, width, height)
    }

    public companion object {
        /** 倍率の上限。 */
        public const val MAX_SCALE: Double = 4.0

        /** 倍率の下限（元の大きさ。縮めない）。 */
        public const val MIN_SCALE: Double = 1.0

        /** 元の大きさでダブルタップしたときの倍率。 */
        public const val DOUBLE_TAP_SCALE: Double = 2.5

        /** ピンチを終えたとき、この倍率より小さければ元の大きさに戻す（1 の近くで止まって、めくれなくならないように）。 */
        public const val SETTLE_SCALE: Double = 1.05

        /** ダブルタップで拡大・元に戻すときに動かす長さ（ミリ秒）。速さの変わり方は easeOut（3 次ベジェ 0, 0, 0.58, 1）。 */
        public const val DOUBLE_TAP_MILLIS: Int = 250

        /** ピンチを終えて元の大きさに戻すときに動かす長さ（ミリ秒）。速さの変わり方は easeOut。 */
        public const val SETTLE_MILLIS: Int = 200

        /** 元の大きさ（拡大していない）。 */
        public val IDENTITY: JsonUIImageZoom = JsonUIImageZoom(1.0, 0.0, 0.0)

        /** 倍率とずらしを、枠の大きさ [width]×[height] で収めて作ります。数でない値（NaN・無限）は元の大きさとして扱います。 */
        public fun of(
            scale: Double,
            offsetX: Double,
            offsetY: Double,
            width: Double = Double.POSITIVE_INFINITY,
            height: Double = Double.POSITIVE_INFINITY,
        ): JsonUIImageZoom {
            val s = if (scale.isFinite()) scale.coerceIn(MIN_SCALE, MAX_SCALE) else MIN_SCALE
            return JsonUIImageZoom(s, clamp(offsetX, s, width), clamp(offsetY, s, height))
        }

        private fun clamp(offset: Double, scale: Double, length: Double): Double {
            if (!offset.isFinite()) return 0.0
            if (!length.isFinite()) return if (scale > MIN_SCALE) offset else 0.0
            val limit = maxOf(length, 0.0) * (scale - 1) / 2
            // -0.0 は 0.0 にそろえる（data class の等しさで IDENTITY と同じにする。Swift と合わせる）。
            return offset.coerceIn(-limit, limit) + 0.0
        }
    }
}
