package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue

/**
 * 一覧の行を横に払うと出すボタン（ノードの `swipeActions`。仕様 14.1 節）。
 *
 * 効くのは縦の `list` の `template` のルート（行）だけで、ほかの所では書いても何もしない（`sticky` と同じ）。
 * ボタンは [JsonUIMenuItem] と同じ形（`label`・`icon`・`role`・`onTap`）で、行の端に近い方から JSON の順に並べる。
 */
@ConsistentCopyVisibility
public data class JsonUISwipeActions internal constructor(
    /** 行の始まりの側（左から右の言語では左）から払い出すボタン。端に近い方から JSON の順。 */
    val leading: List<JsonUIMenuItem>,
    /** 行の終わりの側（左から右の言語では右）から払い出すボタン。端に近い方から JSON の順。 */
    val trailing: List<JsonUIMenuItem>,
    /** 端まで払い切ったら、その側の先頭のボタンを実行するか。既定は `false`。 */
    val fullSwipe: Boolean,
) {
    /** 両側のボタン（`leading` の後に `trailing`）。描くときに評価する見出しを集めるのに使う。 */
    internal val buttons: List<JsonUIMenuItem> get() = leading + trailing

    internal companion object {
        /**
         * ノードの `swipeActions` を読みます。`null`・キーが無い・ボタンが 1 つも無いときは `null`。
         * オブジェクトでなければ [location] に、`leading`・`trailing` が配列でなければその場所に、`fullSwipe` が bool でなければ
         * `<location>.fullSwipe` に `invalidNode` を報告します（読めないボタンは読み飛ばして詰め、`fullSwipe` は `false` にする）。
         */
        fun parse(value: JsonValue?, location: String, issues: MutableList<JsonUIIssue>): JsonUISwipeActions? {
            if (value == null || value == JsonValue.Null) return null
            val f = value.objectValue ?: run {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, location, "swipeActions must be an object")
                return null
            }
            val leading = JsonUIMenuItem.parseList(f["leading"], "$location.leading", issues, kind = "swipe action")
            val trailing = JsonUIMenuItem.parseList(f["trailing"], "$location.trailing", issues, kind = "swipe action")
            var fullSwipe = false
            f["fullSwipe"]?.takeIf { it != JsonValue.Null }?.let { v ->
                if (v is JsonValue.Bool) {
                    fullSwipe = v.value
                } else {
                    issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, "$location.fullSwipe", "swipeActions 'fullSwipe' must be a bool")
                }
            }
            if (leading.isEmpty() && trailing.isEmpty()) return null
            return JsonUISwipeActions(leading, trailing, fullSwipe)
        }
    }
}
