package io.github.flockstead.jsonui.core.style

import io.github.flockstead.jsonui.core.component.JsonUIStackAlignment

/** グラデーションの 1 つの色と、その位置（仕様 12 節の `background` の `linear`）。 */
public data class JsonUIGradientStop(
    /** 色。 */
    val color: JsonUIColor,
    /** 始点からの位置（0〜1）。 */
    val location: Double,
)

/**
 * グラデーション（仕様 12 節の `background: {linear: {colors, stops, from, to}}` と `{radial: {colors, stops, center, radius}}`）。
 *
 * 線形（[radial] が `null`）は、[from] から [to] へ、枠の中の 2 点を結ぶ向きに色を変える。点は `stack` の `alignment` と同じ 9 点で、
 * `start` / `end` は書字方向に従う（右から左の画面では左右が入れ替わる）。放射状（[radial] がある）は [JsonUIRadialGradient]。
 */
public data class JsonUIGradient(
    /** 色と位置。2 つ以上、位置の小さい順。 */
    val stops: List<JsonUIGradientStop>,
    /** 始点（線形のとき）。 */
    val from: JsonUIStackAlignment = JsonUIStackAlignment.TOP,
    /** 終点（線形のとき）。 */
    val to: JsonUIStackAlignment = JsonUIStackAlignment.BOTTOM,
    /** 放射状の中心と大きさ。あれば放射状で、[from]・[to] は使わない。 */
    val radial: JsonUIRadialGradient? = null,
) {
    public companion object {
        /** 色の数の上限。 */
        public const val MAX_COLORS: Int = 16
    }
}

/**
 * 放射状のグラデーションの中心と大きさ（仕様 12 節の `{radial: {colors, stops, center, radius}}`）。
 *
 * 中心から外へ色を変える。形は枠と同じ縦横比の楕円（正方形の枠なら円）で、横の半径は枠の幅 × [radius]、縦の半径は枠の高さ ×
 * [radius]（中心が真ん中で [radius] が 0.5 なら、楕円が枠の 4 辺に接する）。楕円の外は最後の色。Swift の `JsonUIRadialGradient` と同じ。
 */
public data class JsonUIRadialGradient(
    /** 中心の横の位置。枠の書き始めの辺が 0、書き終わりの辺が 1（右から左の画面では右が 0）。 */
    val x: Double = 0.5,
    /** 中心の縦の位置。上が 0、下が 1。 */
    val y: Double = 0.5,
    /** 半径の、枠の幅・高さに対する割合（0 より大きく 10 以下）。 */
    val radius: Double = DEFAULT_RADIUS,
) {
    /** 枠の中の中心（左上が 0、右下が 1）を `(x, y)` で返す。右から左の画面では x を 1 - x にする。 */
    public fun center(rightToLeft: Boolean): Pair<Double, Double> = (if (rightToLeft) 1.0 - x else x) to y

    public companion object {
        /** [radius] の既定値。 */
        public const val DEFAULT_RADIUS: Double = 0.5

        /** [radius] の上限。 */
        public const val MAX_RADIUS: Double = 10.0
    }
}

/** 中心について反対の点（`topStart` ↔ `bottomEnd`・`top` ↔ `bottom`・`center` は自分）。 */
public val JsonUIStackAlignment.opposite: JsonUIStackAlignment
    get() = when (this) {
        JsonUIStackAlignment.TOP_START -> JsonUIStackAlignment.BOTTOM_END
        JsonUIStackAlignment.TOP -> JsonUIStackAlignment.BOTTOM
        JsonUIStackAlignment.TOP_END -> JsonUIStackAlignment.BOTTOM_START
        JsonUIStackAlignment.START -> JsonUIStackAlignment.END
        JsonUIStackAlignment.CENTER -> JsonUIStackAlignment.CENTER
        JsonUIStackAlignment.END -> JsonUIStackAlignment.START
        JsonUIStackAlignment.BOTTOM_START -> JsonUIStackAlignment.TOP_END
        JsonUIStackAlignment.BOTTOM -> JsonUIStackAlignment.TOP
        JsonUIStackAlignment.BOTTOM_END -> JsonUIStackAlignment.TOP_START
    }

/**
 * 枠の中の点（左上が 0、右下が 1）を `(x, y)` で返す。`start` / `end` は画面の向きで左右を決める
 * （右から左の画面では x を 1 - x にする）。
 */
public fun JsonUIStackAlignment.point(rightToLeft: Boolean): Pair<Double, Double> {
    val (x, y) = when (this) {
        JsonUIStackAlignment.TOP_START -> 0.0 to 0.0
        JsonUIStackAlignment.TOP -> 0.5 to 0.0
        JsonUIStackAlignment.TOP_END -> 1.0 to 0.0
        JsonUIStackAlignment.START -> 0.0 to 0.5
        JsonUIStackAlignment.CENTER -> 0.5 to 0.5
        JsonUIStackAlignment.END -> 1.0 to 0.5
        JsonUIStackAlignment.BOTTOM_START -> 0.0 to 1.0
        JsonUIStackAlignment.BOTTOM -> 0.5 to 1.0
        JsonUIStackAlignment.BOTTOM_END -> 1.0 to 1.0
    }
    return (if (rightToLeft) 1.0 - x else x) to y
}

/**
 * 安全領域（状態バー・ナビゲーションバー・下のジェスチャーの帯）を無視して広げる辺（仕様 12 節の `ignoresSafeArea`）。
 * 画像をバー・状態バーの下まで敷くのに使う。Swift の `JsonUISafeAreaEdges` と同じ。
 */
public enum class JsonUISafeAreaEdges(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 上（状態バーと、透かしたナビゲーションバーの下まで）。 */
    TOP("top"),

    /** 下（ジェスチャーの帯の下まで）。 */
    BOTTOM("bottom"),

    /** 上と下。 */
    ALL("all"),
    ;

    /** 上を含むか。 */
    internal val includesTop: Boolean get() = this != BOTTOM

    /** 下を含むか。 */
    internal val includesBottom: Boolean get() = this != TOP

    internal companion object {
        /** 上と下のどちらを含むかから作る（どちらも含まなければ `null`）。 */
        fun of(top: Boolean, bottom: Boolean): JsonUISafeAreaEdges? = when {
            top && bottom -> ALL
            top -> TOP
            bottom -> BOTTOM
            else -> null
        }
    }
}

/** 背景に敷く「すりガラス」（仕様 12 節の `material`）。後ろにあるものを透かしてぼかす。後ろのものほど不透明。 */
public enum class JsonUIMaterial(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    ULTRA_THIN("ultraThin"),
    THIN("thin"),
    REGULAR("regular"),
    THICK("thick"),
}
