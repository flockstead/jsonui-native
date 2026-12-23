package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.style.PropReader

/** `swipeCards` のカードを払った向き（画面の左右。書字方向では入れ替えない）。 */
public enum class JsonUISwipeDirection(
    /** JSON・報告での書き方。 */
    public val rawValue: String,
) {
    /** 左へ払った（`onSwipeLeft`）。 */
    LEFT("left"),

    /** 右へ払った（`onSwipeRight`）。 */
    RIGHT("right"),
}

/**
 * `swipeCards`（仕様 14.4 節）の、指の動きから決めること。レンダラは指の動き・速さ・カードの幅を渡し、ここで決めた値で描く。
 * Swift の `JsonUISwipeDeck` と同じ。長さは pt / dp、速さは 1 秒あたりの pt / dp、角度は度。表は `schema/samples/swipe/deck.json`。
 */
public object JsonUISwipeDeck {
    /** 重ねて描く枚数の既定。 */
    public const val DEFAULT_VISIBLE_COUNT: Int = 3

    /** 重ねて描く枚数の上限。 */
    public const val MAX_VISIBLE_COUNT: Int = 5

    /** 払い切ったとみなす横の動きの既定（カードの幅に対する割合）。 */
    public const val DEFAULT_THRESHOLD: Double = 0.3

    /** 読み上げの、左へ払う操作の名前の既定。 */
    public const val DEFAULT_LEFT_LABEL: String = "Swipe left"

    /** 読み上げの、右へ払う操作の名前の既定。 */
    public const val DEFAULT_RIGHT_LABEL: String = "Swipe right"

    /** 指を離したときにこの速さ以上で横に動いていれば、[DEFAULT_THRESHOLD] に届かなくても払い切ったとみなす。 */
    public const val FLING_VELOCITY: Double = 800.0

    /** カードの幅と同じだけ横に動いたときの傾き。動きに比例し、幅を超えたらこれで止める。 */
    public const val MAX_ROTATION_DEGREES: Double = 12.0

    /** 1 枚下のカードを縮める割合。 */
    public const val STACK_SCALE_STEP: Double = 0.05

    /** 1 枚下のカードを下にずらす長さ。 */
    public const val STACK_OFFSET_STEP: Double = 12.0

    /** 払い切ったカードを飛ばす先（横の動き）の、カードの幅に対する倍率。 */
    public const val EXIT_WIDTH_FACTOR: Double = 1.5

    /** 払い切ったカードを飛ばす時間（ミリ秒。`easeOut`）。飛び終えてから番号を書き、アクションを実行する。 */
    public const val FLY_OUT_MILLIS: Int = 250

    /** 払い切らずに離したカードを元の位置に戻す時間と、下のカードが 1 枚上がる時間（ミリ秒。`easeOut`）。 */
    public const val SETTLE_MILLIS: Int = 200

    /**
     * `bind` の値と項目の数 [count] から、いちばん上のカードの番号（0 から）を決める。`null` は 0。整数は 0〜[count] に収める
     * （[count] は全部払い終えたことを表し、`empty` を描く。報告しない）。整数でない値は `invalidProp` を [location] に報告して 0。
     */
    public fun top(value: JsonValue, count: Int, location: String, report: JsonUIIssueReporter?): Int = when {
        value is JsonValue.Number && value.value == kotlin.math.truncate(value.value) && !value.value.isInfinite() ->
            value.value.coerceIn(0.0, maxOf(count, 0).toDouble()).toInt()
        value == JsonValue.Null -> 0
        else -> {
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, location, "a swipeCards index is an integer"))
            0
        }
    }

    /**
     * 描くときのいちばん上の番号。払い終えて書いた番号 [pending]（`bind` の値が変わるまで持つ。描き直しが Store に追いつく前の
     * 1 コマで、払ったカードが元の位置に戻って見えないように）、`bind` から決めた番号 [bound]、`bind` が無いときにレンダラが持つ番号
     * [local] の順に使い、0〜[count] に収める。
     */
    public fun current(bound: Int?, local: Int, pending: Int?, count: Int): Int = (pending ?: bound ?: local).coerceIn(0, maxOf(count, 0))

    /**
     * 指を離したときに払い切ったか。横の動き [offset] が幅 [width] × [threshold] 以上（逆向きに [FLING_VELOCITY] 以上で投げ戻して
     * いなければ）か、動いた向きに [FLING_VELOCITY] 以上の速さ [velocity] なら、その向き。どちらでもない・幅が 0 以下・数でない値は `null`
     * （元の位置に戻す）。
     */
    public fun decide(offset: Double, velocity: Double, width: Double, threshold: Double): JsonUISwipeDirection? {
        if (!offset.isFinite() || !velocity.isFinite() || !width.isFinite() || width <= 0 || offset == 0.0) return null
        val sign = if (offset > 0) 1.0 else -1.0
        val distance = width * threshold
        val along = velocity * sign
        val passed = (offset * sign >= distance && along > -FLING_VELOCITY) || along >= FLING_VELOCITY
        return when {
            !passed -> null
            sign > 0 -> JsonUISwipeDirection.RIGHT
            else -> JsonUISwipeDirection.LEFT
        }
    }

    /** 払い切るまでの進み具合（0〜1）。横の動きの大きさを 幅 × [threshold] で割って 1 で止める。幅が 0 以下・数でない値は 0。 */
    public fun progress(offset: Double, width: Double, threshold: Double): Double {
        if (!offset.isFinite() || !width.isFinite() || width <= 0 || !(threshold > 0)) return 0.0
        return (kotlin.math.abs(offset) / (width * threshold)).coerceIn(0.0, 1.0)
    }

    /** [direction] の側に重ねる `leftOverlay` / `rightOverlay` の不透明度。その向きに動いていれば [progress]、そうでなければ 0。 */
    public fun overlayOpacity(direction: JsonUISwipeDirection, offset: Double, width: Double, threshold: Double): Double {
        val toward = if (direction == JsonUISwipeDirection.RIGHT) offset > 0 else offset < 0
        return if (toward) progress(offset, width, threshold) else 0.0
    }

    /** いちばん上のカードの傾き（度。右へ動けば時計回りが正）。幅に対する横の動きの割合 × [MAX_ROTATION_DEGREES] を ±それで止める。 */
    public fun rotation(offset: Double, width: Double): Double {
        if (!offset.isFinite() || !width.isFinite() || width <= 0) return 0.0
        val r = (offset / width).coerceIn(-1.0, 1.0) * MAX_ROTATION_DEGREES
        return if (r == 0.0) 0.0 else r
    }

    /**
     * いちばん上から [depth] 枚下（0 がいちばん上）のカードの縮め方。上のカードを動かしている間は、[progress] だけ 1 枚上の形に近づける
     * （`depth - progress`。0 より上にはしない）。
     */
    public fun stackScale(depth: Int, progress: Double): Double = 1 - STACK_SCALE_STEP * lifted(depth, progress)

    /** [stackScale] と同じ決め方の、下へのずらし。 */
    public fun stackOffset(depth: Int, progress: Double): Double = STACK_OFFSET_STEP * lifted(depth, progress)

    /** 払い切ったカードを飛ばす先の横の位置。 */
    public fun exitOffset(direction: JsonUISwipeDirection, width: Double): Double {
        val w = if (width.isFinite() && width > 0) width else 0.0
        return (if (direction == JsonUISwipeDirection.RIGHT) 1 else -1) * w * EXIT_WIDTH_FACTOR
    }

    private fun lifted(depth: Int, progress: Double): Double {
        if (depth <= 0) return 0.0
        val p = if (progress.isFinite()) progress.coerceIn(0.0, 1.0) else 0.0
        return maxOf(depth - p, 0.0)
    }
}

/** `swipeCards` の `props`。`visibleCount` は 1〜5 の整数、`threshold` は 0 より大きく 1 以下の数、`leftLabel`・`rightLabel` は空でない文字。 */
internal fun PropReader.swipeCards(): JsonUIComponent.SwipeCards {
    val max = JsonUISwipeDeck.MAX_VISIBLE_COUNT
    val visible = read("visibleCount", "an integer from 1 to $max") { v ->
        v.numberValue?.takeIf { it >= 1 && it <= max && it == kotlin.math.truncate(it) }?.toInt()
    }
    val threshold = read("threshold", "a number greater than 0 and at most 1") { v -> v.numberValue?.takeIf { it > 0 && it <= 1 } }
    return JsonUIComponent.SwipeCards(
        entries = entries(readsSection = false),
        bind = optionalBind(),
        visibleCount = visible ?: JsonUISwipeDeck.DEFAULT_VISIBLE_COUNT,
        threshold = threshold ?: JsonUISwipeDeck.DEFAULT_THRESHOLD,
        leftLabel = text("leftLabel").ifEmpty { JsonUISwipeDeck.DEFAULT_LEFT_LABEL },
        rightLabel = text("rightLabel").ifEmpty { JsonUISwipeDeck.DEFAULT_RIGHT_LABEL },
    )
}
