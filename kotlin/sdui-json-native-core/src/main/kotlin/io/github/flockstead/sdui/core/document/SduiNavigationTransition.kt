package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue

/**
 * 画面の移り方（`navigate` の `transition`。仕様 1.3 節）。Swift の `SduiNavigationTransition` と同じ。
 *
 * `push`・`modal` で開く画面が持ち、開くときと、JSON の `back`・閉じるボタンで戻るとき（開いたときの逆）に使う。
 * 指に付いて動く OS の戻る操作（iOS の端から払う、Android の予測型の戻る）は、種類によらず OS の動きのまま。
 */
public enum class SduiNavigationTransition(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** その OS の標準（既定）。iOS の `push` は横から、Android の `push` は Navigation 3 の標準（薄れて入れ替わる）。`modal` は下から出る。 */
    STANDARD("standard"),

    /** 動かさず、すぐ切り替える。 */
    NONE("none"),

    /** 前の画面が薄れて、次の画面が浮かび上がる（クロスフェード）。 */
    FADE("fade"),
    ;

    public companion object {
        /** [rawValue] の種類。知らない値は `null`。 */
        public fun of(rawValue: String): SduiNavigationTransition? = entries.firstOrNull { it.rawValue == rawValue }

        /**
         * `navigate` の `transition` を読む。省略・`null` は [STANDARD]。知らない値・文字列でない値は `invalidAction` を
         * `L.transition` に報告して [STANDARD]（`navigate` は読み飛ばさない。新しい版で増える種類を、古いアプリが標準で開けるように）。
         */
        internal fun parse(value: JsonValue?, location: String, issues: MutableList<SduiIssue>): SduiNavigationTransition {
            if (value == null || value == JsonValue.Null) return STANDARD
            return value.stringValue?.let { of(it) } ?: STANDARD.also {
                issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, "$location.transition", "transition must be 'standard', 'none' or 'fade'")
            }
        }
    }
}
