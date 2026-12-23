package io.github.flockstead.jsonui.core.testing

import io.github.flockstead.jsonui.core.JsonValue

/**
 * 見つけたもの 1 つ。
 *
 * @property kind 見つけたものの種類。
 * @property code `issue` は報告の種類、`undefinedRead` は読んだパス、`typeMismatch` は演算子、`deadEnd` は空、
 *   `neverOperable` はノードの `id`（無ければ空）、`visibleOverlap` は同時に出た兄弟の添字（`1,2`）。
 * @property location 報告・式の場所。
 * @property steps 初めの状態からの手順（幅優先で最初に見つけたもの＝一番短い手数）。
 * @property test 同じ手順の画面のユニットテスト（`docs/spec/screen-tests.md` の `{given, steps}`。最後に、手順を終えた後の
 *   `state` を `expect` で確かめる）。`id` の無いノードを押す・
 *   同じアクションへの返事が手順の中で変わるなど、テストの書式で書けなければ `null`。
 */
public data class JsonUIScreenExploreFinding(
    val kind: Kind,
    val code: String,
    val location: String,
    val message: String,
    val steps: List<JsonUIScreenExploreStep>,
    val test: JsonValue?,
) {
    /** 見つけたものの種類。 */
    public enum class Kind(
        /** JSON での書き方。 */
        public val rawValue: String,
    ) {
        /** 実行・評価の報告。 */
        ISSUE("issue"),

        /** 無いキーを読んだ。 */
        UNDEFINED_READ("undefinedRead"),

        /** 型の合わない演算。 */
        TYPE_MISMATCH("typeMismatch"),

        /** 初めは押せたのに、押せるものが 1 つも無くなった。 */
        DEAD_END("deadEnd"),

        /** どの状態でも押せないノード。 */
        NEVER_OPERABLE("neverOperable"),

        /** 同じ値で出し分けている兄弟が 2 つ以上同時に出た。 */
        VISIBLE_OVERLAP("visibleOverlap"),
    }
}

/**
 * 状態をたどった結果。[truncated] が `true` なら上限で打ち切った（[findings] が空でも「上限の中では無い」の意味）。
 * [states] はたどった状態の数。[truncatedBy] は当たった上限（[Limit] の並びの順。どれを上げればよいか）。
 */
public data class JsonUIScreenExploreResult(
    val findings: List<JsonUIScreenExploreFinding>,
    val states: Int,
    val truncated: Boolean,
    val truncatedBy: List<Limit> = emptyList(),
    /** 値の候補を作れず、どの状態でも値を入れなかった入力部品（場所の順）。その入力の先はたどっていない。 */
    val notExplored: List<JsonUIScreenExploreSkippedInput> = emptyList(),
    /**
     * たどった手で `back` が返した値（`null` でないもの。見つけた順、同じ値は 1 つ、[JsonUIScreenExplorer.MAX_RETURNS] 個まで）。この画面を
     * 開く画面の探索の `results` に渡す。
     */
    val returns: List<JsonValue> = emptyList(),
) {
    /** 探索の上限（`JsonUIScreenExploreLimits` の名前）。 */
    public enum class Limit(
        /** JSON での書き方。 */
        public val rawValue: String,
    ) {
        /** 手順の長さ。 */
        MAX_DEPTH("maxDepth"),

        /** たどる状態の数。 */
        MAX_STATES("maxStates"),

        /** 手を実行する回数。 */
        MAX_RUNS("maxRuns"),
    }
}
