package io.github.flockstead.jsonui.core.component

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/** 行の端のどちら側のボタンか（`swipeActions` の `leading`・`trailing`。仕様 14.1 節）。 */
public enum class JsonUISwipeSide(public val rawValue: String) {
    /** 行の始まりの側（左から右の言語では左）。行を書き終わりの向きへずらすと出る。 */
    LEADING("leading"),

    /** 行の終わりの側（左から右の言語では右）。行を書き始めの向きへずらすと出る。 */
    TRAILING("trailing"),
}

/** 指を離したときに行が落ち着く先（[JsonUISwipeGesture.settle]）。 */
public sealed interface JsonUISwipeSettle {
    /** 閉じる（ずれ 0）。 */
    public data object Closed : JsonUISwipeSettle

    /** その側のボタンを出したまま止める。 */
    public data class Open(val side: JsonUISwipeSide) : JsonUISwipeSettle

    /** 払い切った。その側の先頭（行の端に近い）のボタンを押したのと同じにする（`fullSwipe`）。 */
    public data class Full(val side: JsonUISwipeSide) : JsonUISwipeSettle
}

/**
 * 一覧の行を横に払う操作（`swipeActions`。仕様 14.1 節）の判定。払っている間の行のずれと、指を離したときの落ち着く先を決める
 * 純粋な関数で、両プラットフォームで同じ値になる（表は `schema/samples/lists/swipe.json`。Swift の `JsonUISwipeGesture` と同じ）。
 *
 * ずれ（offset）は pt / dp で、行の書き終わりの向き（左から右の言語では右）が正。正なら `leading` のボタンが、負なら
 * `trailing` のボタンが出る。描くときに右から左の言語の向きに直すのは描く側。
 */
public object JsonUISwipeGesture {
    /**
     * 指を離した後に、落ち着く先へ動かす長さ（ミリ秒）。速さの変わり方は easeOut（3 次ベジェ 0, 0, 0.58, 1）。
     * 払い切ったときは、行の幅まで動かし終えてから閉じ始める。
     */
    public const val SETTLE_MILLIS: Int = 250

    /** ボタン 1 つの幅。 */
    internal const val BUTTON_WIDTH: Double = 74.0

    /** `fullSwipe` で、行の幅のこの割合以上ずらして離したら払い切ったとみなす。 */
    internal const val FULL_SWIPE_RATIO: Double = 0.6

    /** 指を離したときの速さ（pt / dp 毎秒）がこれ以上なら、ずれの大きさによらずその向きへ開く・閉じる。 */
    internal const val FLING_VELOCITY: Double = 300.0

    /** `fullSwipe` でないとき、ボタンの幅を越えて引いた分のうち動かす割合。 */
    internal const val RESISTANCE: Double = 0.25

    /** [count] 個のボタンを出し切ったときのずれの大きさ。 */
    public fun revealWidth(count: Int): Double = BUTTON_WIDTH * max(count, 0)

    /**
     * 片側の [count] 個のボタンの幅（行の端に近い方から）。出した幅 [revealed] を等分し、[fullSwipe] でボタンの幅を越えたら
     * 先頭のボタンが残りを取る。[revealed] が 0 以下・数でなければすべて 0、[count] が 0 以下なら空。
     */
    public fun buttonWidths(count: Int, revealed: Double, fullSwipe: Boolean): List<Double> {
        if (count <= 0) return emptyList()
        if (!revealed.isFinite() || revealed <= 0) return List(count) { 0.0 }
        if (fullSwipe && revealed > revealWidth(count)) {
            return listOf(revealed - BUTTON_WIDTH * (count - 1)) + List(count - 1) { BUTTON_WIDTH }
        }
        return List(count) { revealed / count }
    }

    /**
     * 指の動きから決めたずれ [raw]（落ち着いていたずれ + 指の動き）を、描くずれに収める。ボタンの無い側には動かず、
     * [fullSwipe] なら行の幅 [width] まで指に付いて動き、そうでなければボタンの幅を越えた分は [RESISTANCE] だけ動く。
     * 幅が 0 以下・数でないときは [fullSwipe] を使わない。数でない [raw] は 0。
     */
    public fun dragged(raw: Double, leading: Int, trailing: Int, fullSwipe: Boolean, width: Double): Double {
        if (!raw.isFinite() || raw == 0.0) return 0.0
        val count = if (raw > 0) leading else trailing
        if (count <= 0) return 0.0
        val sign = if (raw > 0) 1.0 else -1.0
        val magnitude = abs(raw)
        if (fullSwipe && usable(width)) return sign * min(magnitude, width)
        val reveal = revealWidth(count)
        if (magnitude <= reveal) return sign * magnitude
        return sign * (reveal + (magnitude - reveal) * RESISTANCE)
    }

    /**
     * 指を離したときのずれ [offset] と速さ [velocity]（pt / dp 毎秒。書き終わりの向きが正）から、落ち着く先を決める。
     * [fullSwipe] で行の幅の [FULL_SWIPE_RATIO] 以上なら払い切り、開く向きに [FLING_VELOCITY] 以上の速さなら開き、閉じる向きに
     * それ以上なら閉じ、それ以外はその側のボタン全部の幅の半分以上ずれていれば開く。数でない [offset] は閉じ、`NaN` の速さは 0 とみなす。
     */
    public fun settle(offset: Double, velocity: Double, leading: Int, trailing: Int, fullSwipe: Boolean, width: Double): JsonUISwipeSettle {
        if (!offset.isFinite() || offset == 0.0) return JsonUISwipeSettle.Closed
        val side = if (offset > 0) JsonUISwipeSide.LEADING else JsonUISwipeSide.TRAILING
        val count = if (offset > 0) leading else trailing
        if (count <= 0) return JsonUISwipeSettle.Closed
        val magnitude = abs(offset)
        if (fullSwipe && usable(width) && magnitude >= width * FULL_SWIPE_RATIO) return JsonUISwipeSettle.Full(side)
        val v = if (velocity.isNaN()) 0.0 else velocity
        val opening = if (offset > 0) v else -v
        if (opening <= -FLING_VELOCITY) return JsonUISwipeSettle.Closed
        if (opening >= FLING_VELOCITY) return JsonUISwipeSettle.Open(side)
        return if (magnitude >= revealWidth(count) / 2) JsonUISwipeSettle.Open(side) else JsonUISwipeSettle.Closed
    }

    /** 落ち着く先 [settle] のずれ。閉じれば 0、開けばその側のボタンの幅、払い切れば行の幅（使えない幅ならボタンの幅）。 */
    public fun offset(settle: JsonUISwipeSettle, leading: Int, trailing: Int, width: Double): Double = when (settle) {
        JsonUISwipeSettle.Closed -> 0.0
        is JsonUISwipeSettle.Open -> sign(settle.side) * revealWidth(if (settle.side == JsonUISwipeSide.LEADING) leading else trailing)
        is JsonUISwipeSettle.Full ->
            sign(settle.side) * if (usable(width)) width else revealWidth(if (settle.side == JsonUISwipeSide.LEADING) leading else trailing)
    }

    private fun sign(side: JsonUISwipeSide): Double = if (side == JsonUISwipeSide.LEADING) 1.0 else -1.0

    private fun usable(width: Double): Boolean = width.isFinite() && width > 0
}
