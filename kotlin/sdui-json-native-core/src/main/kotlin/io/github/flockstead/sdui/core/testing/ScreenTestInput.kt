package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.document.SduiNavigationBar

/**
 * 画面のテストの `input` の値が、描画の部品に入るか（仕様 `docs/spec/screen-tests.md` の「入らない値」）。
 * 描画と同じコアの判定（`TextField.edit`・`Picker.select`・`Slider.snap` など）で決める。Swift の `ScreenTestInput`・エディタの
 * `screen-test-inputs.ts` と同じ。
 */
internal sealed interface ScreenTestInput {
    /** 入る。値を書いて `onChange` を実行する。 */
    data object Write : ScreenTestInput

    /** 今の表示と同じ。書かず、`onChange` も実行しない。 */
    data object Unchanged : ScreenTestInput

    /** 入らない（手順の失敗）。[reason] は文言用の訳。 */
    class Refused(val reason: String) : ScreenTestInput

    companion object {
        /** [type] の部品（評価した [props]、`bind` の今の値 [current]）に [value] を入れたときの結果。入力部品でなければ、いつも [Write]。 */
        fun of(type: String, props: Map<String, JsonValue>, location: String, value: JsonValue, current: JsonValue): ScreenTestInput {
            unselectableDate(type, props, location, value)?.let { return Refused("$it は選べない日") }
            return when (val c = SduiComponent.resolve(type, props, location, report = null)) {
                is SduiComponent.TextField -> text(c, value, SduiComponent.TextField.text(current, location, null))
                is SduiComponent.Toggle -> when {
                    value !is JsonValue.Bool -> Refused("${value.canonicalJson} は true / false でない")
                    value.value == SduiComponent.Toggle.isOn(current, location, null) -> Unchanged
                    else -> Write
                }
                is SduiComponent.Picker -> {
                    val index = c.options.indexOfFirst { it.value.strictlyEquals(value) }
                    when {
                        index < 0 -> Refused("${value.canonicalJson} は選択肢に無い")
                        c.select(index, current) == null -> Unchanged
                        else -> Write
                    }
                }
                is SduiComponent.Slider -> slider(c, value, location, current)
                is SduiComponent.Pager -> pager(c, value, current)
                is SduiComponent.DatePicker, is SduiComponent.Calendar -> if (value.strictlyEquals(current)) Unchanged else Write
                else -> Write
            }
        }

        /** ナビゲーションのバーの検索欄（`bind` の今の値 [current]）に [value] を入れたときの結果。 */
        fun search(value: JsonValue, current: JsonValue): ScreenTestInput = when {
            value !is JsonValue.Str -> Refused("${value.canonicalJson} は文字列でない")
            SduiNavigationBar.Search.edit(value.value, SduiNavigationBar.Search.text(current).orEmpty()) == null -> Unchanged
            else -> Write
        }

        private fun text(field: SduiComponent.TextField, value: JsonValue, shown: String): ScreenTestInput = when {
            value !is JsonValue.Str -> Refused("${value.canonicalJson} は文字列でない")
            value.value == shown -> Unchanged
            field.edit(value.value, shown) == null -> Refused("maxLength の ${field.maxLength} 文字を超える")
            // 確定キーは改行を入れず onSubmit になる（改行 1 文字だけの貼り付けも見分けられない。仕様 13.1 節）。
            field.isMultiline && !field.returnInsertsNewline && addsOneNewline(value.value, shown) -> Refused("submitLabel のある欄に改行 1 文字は打てない")
            else -> Write
        }

        /** [input] が [shown] のどこかに改行を 1 つ足しただけの文字か。 */
        private fun addsOneNewline(input: String, shown: String): Boolean =
            input.length == shown.length + 1 && input.indices.any { input[it] == '\n' && input.removeRange(it, it + 1) == shown }

        private fun pager(pager: SduiComponent.Pager, value: JsonValue, current: JsonValue): ScreenTestInput {
            val page = pager.entries.indices.firstOrNull { value.strictlyEquals(JsonValue.Number(it.toDouble())) }
                ?: return Refused("${value.canonicalJson} はページの番号（0〜ページの数 - 1）でない")
            return if (SduiComponent.Pager.settle(page, current, pager.entries.size, bound = true) == null) Unchanged else Write
        }

        private fun slider(slider: SduiComponent.Slider, value: JsonValue, location: String, current: JsonValue): ScreenTestInput {
            /** つまみの止まる位置なら、その数。 */
            fun stop(v: JsonValue?): Double? = (v as? JsonValue.Number)?.value?.takeIf { slider.snap(it) == it }
            if (!slider.isRange) {
                val n = stop(value) ?: return Refused("${value.canonicalJson} はつまみの止まる位置（min〜max の刻み）でない")
                return if (n == slider.value(current, location, null)) Unchanged else Write
            }
            val items = (value as? JsonValue.Array)?.items?.takeIf { it.size == 2 }
            val lower = stop(items?.get(0))
            val upper = stop(items?.get(1))
            if (lower == null || upper == null || lower > upper) {
                return Refused("${value.canonicalJson} は [下限, 上限] のつまみの止まる位置（min〜max の刻み）でない")
            }
            val now = slider.bounds(current, location, null)
            return if (lower == now.start && upper == now.endInclusive) Unchanged else Write
        }
    }
}
