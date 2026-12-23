package io.github.flockstead.jsonui.core.component

/** 並べた子の揃え。`column` では横（`START` は書き始め側）、`row` では縦（`START` は上）の揃え。 */
public enum class JsonUIAlignment(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    START("start"),
    CENTER("center"),
    END("end"),
}

/** `stack` の子の置き場所。左右は書字方向に従う。`START` / `END` は縦が中央。 */
public enum class JsonUIStackAlignment(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    TOP_START("topStart"),
    TOP("top"),
    TOP_END("topEnd"),
    START("start"),
    CENTER("center"),
    END("end"),
    BOTTOM_START("bottomStart"),
    BOTTOM("bottom"),
    BOTTOM_END("bottomEnd"),
}

/** 画像の枠への収め方。 */
public enum class JsonUIContentMode(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 縦横比を保って枠に全部収める（余白ができうる）。 */
    FIT("fit"),

    /** 縦横比を保って枠を埋める（はみ出した分は切り抜く）。 */
    FILL("fill"),
}

/** スクロールの向き。 */
public enum class JsonUIAxis(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    VERTICAL("vertical"),
    HORIZONTAL("horizontal"),
}

/** 縦の `list` の並べ始める端（`anchor`。仕様 14.1 節）。 */
public enum class JsonUIListAnchor(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 上から見せる（既定）。 */
    TOP("top"),

    /** 下から見せ、下端にいる間は下端に付いたままにする（チャット・コメント欄。[JsonUIBottomAnchor]）。 */
    BOTTOM("bottom"),
}

/** 進み具合（`progress`）の形。 */
public enum class JsonUIProgressShape(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 横に伸びるバー（既定）。 */
    BAR("bar"),

    /** 円。 */
    CIRCLE("circle"),
}
