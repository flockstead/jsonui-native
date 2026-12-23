package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.expression.JsonUITimeFunctions

/**
 * ノードの締め切り（`expiresAt`）に達したときに 1 回だけ走るイベント `onExpire` の判定（仕様 1.1 節「締め切りのイベント」）。
 *
 * - 判定に使う今の時刻は `env.now`（ライブラリが秒の切れ目ごとに進める値か、アプリが入れた値）だけ。端末の時計は読まない。
 * - `env.now ≥ 締め切り` なら走る（ちょうど同じ時刻でも走る）。越えた瞬間ではなく「達しているか」で決めるので、
 *   開いた時点ですでに過ぎていても、裏から戻ったときも、最初の判定で走る。
 * - 1 回だけにするため、判定が返す [Mark]（走った締め切りと、前に判定した `expiresAt` の値）をレンダラが画面の側に
 *   覚えて、次の判定に渡す。同じ締め切りではもう走らず、締め切りの値が変われば、新しい値でもう一度 1 回走れる。
 *   ただし走ったときと同じ `env.now` の間は、別の締め切りでも走らず、`env.now` が進んでから走る（`onExpire` が
 *   `expiresAt` を過ぎた別の時刻に書き換えても、同じ時刻の間に走り続けない）。
 * - 読めない `expiresAt` は、値が前の判定と変わったときだけ報告する（`env.now` が進むたびには報告しない）。
 *
 * レンダラは、`expiresAt` と `onExpire` のあるノードを描いている間、`env.now` か `expiresAt` の値が変わるたびに
 * [decide] を呼び、返った [Decision.mark] を覚え、[Decision.fires] なら `onExpire` の列を実行する。覚える単位はノードの
 * 場所と、囲む `list` / `grid` の項目のキー（`JsonUIDataScope.owner(location, itemKeys)`。連打の扱いのゲートと同じ）
 * （Swift の `JsonUIExpiry` と同じ）。
 */
public object JsonUIExpiry {
    /** ノードの締め切りのキー（報告の場所 `<ノード>.expiresAt` に使う）。 */
    public const val KEY: String = "expiresAt"

    /** 締め切りに達したときのイベント。 */
    public const val EVENT: String = "onExpire"

    /** 1 つのノード（項目）について、画面が判定の間に覚えるもの。作るのは [decide] だけ。 */
    public class Mark internal constructor(
        /** 最後に `onExpire` を走らせた締め切り（エポックからのミリ秒）。まだ走っていなければ `null`。 */
        public val fired: Double?,
        /** 前の判定で渡された `expiresAt` の値（同じ読めない値を繰り返し報告しないため。比べ方は式の `==`）。 */
        internal val checked: JsonValue,
        /**
         * 最後に `onExpire` を走らせたときの `env.now`。同じ `env.now` の間はもう走らせない（`onExpire` が `expiresAt` を
         * 過ぎた別の時刻に書き換え続けても、`env.now` が進むまで止まる）。
         */
        internal val at: Double?,
    ) {
        override fun equals(other: Any?): Boolean =
            other is Mark && fired == other.fired && checked == other.checked && at == other.at

        override fun hashCode(): Int = (31 * fired.hashCode() + checked.hashCode()) * 31 + at.hashCode()

        override fun toString(): String = "Mark(fired=$fired)"
    }

    /** 判定の結果。 */
    public class Decision internal constructor(
        /** `onExpire` を今走らせるか。 */
        public val fires: Boolean,
        /** 次の判定に渡す [Mark]。 */
        public val mark: Mark,
    ) {
        override fun equals(other: Any?): Boolean = other is Decision && fires == other.fires && mark == other.mark

        override fun hashCode(): Int = 31 * fires.hashCode() + mark.hashCode()

        override fun toString(): String = "Decision(fires=$fires, mark=$mark)"
    }

    /**
     * `expiresAt` を評価した値から締め切り（エポックからのミリ秒）を読む。読み方は式の `timestamp(値)` と同じで、
     * 数値（有限で絶対値が 10^15 以下）か、時差の付いた日時の文字列。`null` は締め切りが無い（報告しない）。
     * それ以外（読めない文字列・bool・配列など）は `invalidProp` を [location]（`<ノード>.expiresAt`）に [report] して `null`。
     */
    internal fun deadline(value: JsonValue, location: String, report: JsonUIIssueReporter?): Double? {
        if (value == JsonValue.Null) return null
        JsonUITimeFunctions.millis(value)?.let { return it }
        report?.invoke(
            JsonUIIssue(JsonUIIssue.Code.INVALID_PROP, location, "expiresAt must be epoch milliseconds or a date-time with an offset"),
        )
        return null
    }

    /**
     * `onExpire` を今走らせるか。
     *
     * - [expiresAt]: ノードの `expiresAt` を評価した値。読めなければ走らせず、[mark] の値と違うときだけ報告する。
     * - [now]: 式から見える `env.now`。有限の数値でなければ（`null` など）走らせない（報告しない）。
     * - [mark]: このノードの前の判定が返した [Mark]（最初は `null`）。走った締め切りが今の締め切りと同じか、走ったときの `env.now` が今と同じなら走らせない。
     */
    public fun decide(
        expiresAt: JsonValue,
        now: JsonValue,
        mark: Mark?,
        location: String,
        report: JsonUIIssueReporter?,
    ): Decision {
        val fired = mark?.fired
        val unchanged = Decision(fires = false, mark = Mark(fired, expiresAt, mark?.at))
        val repeated = mark?.checked?.strictlyEquals(expiresAt) ?: false
        val deadline = deadline(expiresAt, location, if (repeated) null else report) ?: return unchanged
        val time = (now as? JsonValue.Number)?.value ?: return unchanged
        // `fired` は Double? なので `==` は equals（-0.0 と 0.0 を別とみなす）。Swift と同じ IEEE の比べ方にするため値で比べる。
        if (!time.isFinite() || time < deadline || (fired != null && fired.toDouble() == deadline)) return unchanged
        // 同じ env.now でもう走っていれば、env.now が進むまで待つ（onExpire が締め切りを書き換えて走り続けないため）。
        val at = mark?.at
        if (at != null && at.toDouble() == time) return unchanged
        return Decision(fires = true, mark = Mark(deadline, expiresAt, time))
    }

    /**
     * [node] が締め切りのイベントを持つか: `expiresAt` を書き、`onExpire` の列が空でないとき。持つノードは、描いている間
     * `env.now` が進むたびに判定し直すので、`env.now` を読むノードとみなす（[JsonUINowClock.reads]）。
     */
    public fun watches(node: JsonUINode): Boolean = node.expiresAt != null && node.events[EVENT]?.isEmpty == false

    /**
     * 画面のドキュメントの JSON のオブジェクトが、締め切りのイベントを持つノードか（[JsonUINowClock.reads] が見る）。
     * パースしたノードの [watches] と同じ答え: `type` が部品の使い方（`@component/`）でない文字列で、`expiresAt` が `null` で
     * なく、`onExpire` をアクション列として読んで空でないとき（読むときの報告は捨てる。パースのときに報告する）。
     */
    internal fun watches(fields: Map<String, JsonValue>): Boolean {
        val type = (fields["type"] as? JsonValue.Str)?.value ?: return false
        if (type.startsWith(JsonUIComponentTable.PREFIX)) return false
        val expiresAt = fields[KEY]
        if (expiresAt == null || expiresAt == JsonValue.Null) return false
        val actions = fields[EVENT]
        if (actions == null || actions == JsonValue.Null) return false
        return !JsonUIActionList.parse(actions, EVENT, mutableListOf()).isEmpty
    }
}
