package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.document.SduiNode

/**
 * `scrollTo` の `target` の並びが画面に出ていないとき、`firstFit` が別の子を選んだせいかもしれないか（仕様 9 節）。
 * Swift の `SduiHiddenScrollTargets` と同じ。
 */
public object SduiHiddenScrollTargets {
    /**
     * [body] の中の `firstFit` の下に、`id` が [target] の `scroll`・`list`・`grid` があるか。レンダラは、出ている並びが無いときだけ
     * 聞き、`true` なら報告せずに何もしない（どの子を選ぶかは大きさで決まり、画面を書く人が `if` で避けられないため。`visible` で
     * 隠した並びは同じ条件の `if` で避けられるので、いつもどおり報告する）。
     */
    public fun contains(body: SduiNode, target: String): Boolean {
        // 再帰にせず、残りを積んでたどる（深い入れ子でもスタックを使い切らない）。
        val rest = ArrayDeque(listOf(body to false))
        while (rest.isNotEmpty()) {
            val (node, inside) = rest.removeLast()
            if (inside && node.id == target && node.type in SCROLLING) return true
            val below = inside || node.type == "firstFit"
            node.children.forEach { rest.addLast(it to below) }
            node.slots.values.forEach { rest.addLast(it to below) }
        }
        return false
    }

    private val SCROLLING = setOf("scroll", "list", "grid")
}
