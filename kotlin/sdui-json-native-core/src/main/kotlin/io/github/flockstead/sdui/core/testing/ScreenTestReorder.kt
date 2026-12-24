package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiListReorder

/**
 * 画面のテストの `reorder` の手順で、縦の `list` の行を指で動かしたときの結果（仕様 `docs/spec/screen-tests.md`）。
 * 描画と同じコアの判定（[SduiListReorder]）で決め、状態をたどる検査も同じものを使う。Swift の `ScreenTestReorder`・エディタの
 * `screen-test-reorder.ts` と同じ。
 */
internal sealed interface ScreenTestReorder {
    /** 行が動く。[bind] に [value] を書いてから、[locals] を足して `onReorder` を実行する。 */
    class Write(val bind: JsonPath, val value: JsonValue, val locals: Map<String, JsonValue>) : ScreenTestReorder

    /** 元の場所で離した。書かず、`onReorder` も実行しない。 */
    data object Unchanged : ScreenTestReorder

    /** 動かせない（手順の失敗）。[reason] は文言用の訳。 */
    class Refused(val reason: String) : ScreenTestReorder

    companion object {
        /** [type] の部品（評価した [props]）の [from] 番の行を [to] 番へ動かしたときの結果。[current] は Store の今の値を読む。 */
        fun of(type: String, props: Map<String, JsonValue>, from: Int, to: Int, current: (JsonPath) -> JsonValue): ScreenTestReorder {
            val list = SduiComponent.resolve(type, props, "", report = null) as? SduiComponent.List
            val rule = list?.reorder ?: return Refused("行を並べ替えられる縦の list でない")
            val items = list.entries.map { it.item }
            if (from !in items.indices || to !in items.indices) return Refused("${items.size} 行で、$from 番目か $to 番目が無い")
            val now = current(rule.bind)
            if (SduiListReorder.mismatched(now, items)) return Refused("reorder の bind が items と同じ配列でない")
            val moved = SduiListReorder.moved(now, items, from, to) ?: return Unchanged
            return Write(rule.bind, moved, mapOf("item" to items[from], "index" to JsonValue.Number(to.toDouble())))
        }
    }
}
