package io.github.flockstead.jsonui.core.action

import io.github.flockstead.jsonui.core.component.JsonUIAxis
import io.github.flockstead.jsonui.core.document.JsonUIActionList

/**
 * 引っ張って更新（`onRefresh`。仕様 14.1 節）を受けるかの判定。レンダラは縦にスクロールするもの（`list`・`grid`・`scroll`）で、
 * そのスクロールの向きを渡して使う。
 */
public enum class JsonUIRefreshRule {
    /** 引っ張れない（`onRefresh` が無い・空の列）。報告しない。 */
    NONE,

    /** 引っ張れる。 */
    ENABLED,

    /** 書いてあるが横にスクロールするので無視する。`<ノード>.onRefresh` に `invalidNode` を報告する。 */
    IGNORED_HORIZONTAL,
    ;

    public companion object {
        /** ノードのイベントとスクロールの向きから決める。 */
        public fun of(events: Map<String, JsonUIActionList>, axis: JsonUIAxis): JsonUIRefreshRule {
            val list = events["onRefresh"]
            if (list == null || list.isEmpty) return NONE
            return if (axis == JsonUIAxis.VERTICAL) ENABLED else IGNORED_HORIZONTAL
        }
    }
}
