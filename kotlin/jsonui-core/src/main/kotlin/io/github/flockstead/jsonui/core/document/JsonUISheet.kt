package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue

/**
 * 下から出るシートの出し方（`navigate` の `presentation: "sheet"`。仕様 1.3 節）。Swift の `JsonUISheet` と同じ。
 *
 * [detents] はシートが止まれる高さ。いつも 1 つ以上あり、重なりが無く、低い順（`medium` → `large`）に並ぶ
 * （書いた順・重なりは意味を持たない）。シートは、いちばん低い高さで開く。
 */
@ConsistentCopyVisibility
public data class JsonUISheet private constructor(
    /** 止まれる高さ（1 つ以上・重なりなし・低い順）。 */
    val detents: List<Detent>,
) {
    /** シートが止まれる高さ。 */
    public enum class Detent(public val rawValue: String) {
        /** 画面の半分ほど（iOS の `.medium`。Android は画面の半分）。 */
        MEDIUM("medium"),

        /** 画面いっぱい（iOS の `.large`。Android は広げきった高さ）。 */
        LARGE("large"),
        ;

        public companion object {
            /** [rawValue] の高さ。知らない値は `null`。 */
            public fun of(rawValue: String): Detent? = entries.firstOrNull { it.rawValue == rawValue }
        }
    }

    /** 開いたときの高さ（いちばん低いもの）。 */
    val initial: Detent get() = detents.firstOrNull() ?: Detent.LARGE

    public companion object {
        /** 既定（`detents` を書かないとき）: 半分と全体。 */
        public val STANDARD: JsonUISheet = JsonUISheet(listOf(Detent.MEDIUM, Detent.LARGE))

        /** [detents] を低い順に並べ、重なりを除いて持つ。空なら [STANDARD] と同じ（`medium`・`large`）。 */
        public fun of(detents: Collection<Detent>): JsonUISheet {
            val sorted = Detent.entries.filter { it in detents }
            return if (sorted.isEmpty()) STANDARD else JsonUISheet(sorted)
        }

        /**
         * `navigate` の `detents` を読む。省略・`null` は [STANDARD]。配列でない値と、知らない値・文字列でない要素は
         * `invalidAction` を報告して読み飛ばす（`navigate` 自体は読む。新しい版で増える高さを、古いアプリが
         * 読める高さで開けるように）。読める値が 1 つも無ければ [STANDARD]。
         */
        internal fun parse(value: JsonValue?, location: String, issues: MutableList<JsonUIIssue>): JsonUISheet {
            if (value == null || value == JsonValue.Null) return STANDARD
            val items = value.arrayValue ?: run {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_ACTION, "$location.detents", "detents must be an array of 'medium' or 'large'")
                return STANDARD
            }
            val detents = items.mapIndexedNotNull { i, item ->
                item.stringValue?.let { Detent.of(it) } ?: null.also {
                    issues += JsonUIIssue(JsonUIIssue.Code.INVALID_ACTION, "$location.detents.$i", "a detent must be 'medium' or 'large'")
                }
            }
            return of(detents)
        }
    }
}
