package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiComponent

/**
 * 入れる値の候補を作れず、状態をたどる検査が値を入れなかった入力部品 1 つ（仕様 `docs/spec/screen-explore.md` の `notExplored`、#1480）。
 * [node] はノードの `id`（無ければ `null`）、[location] はノードの場所、[reason] は値を入れなかった訳。
 * その入力で変わる先は確かめていないので、`findings` が空でも、ここに出た入力は手で（か `given` を変えて）確かめる。
 */
public data class SduiScreenExploreSkippedInput(
    val node: String?,
    val location: String,
    val reason: Reason,
) {
    /** 値を入れなかった訳。 */
    public enum class Reason(
        /** JSON での書き方。 */
        public val rawValue: String,
    ) {
        /** 範囲を選ぶ `slider`・`calendar`。 */
        RANGE("range"),

        /** `bind` が無い・読めない。 */
        NO_BIND("noBind"),

        /** 選択肢が無い、`min`・`max`・`today` の無い日付の入力など。 */
        NO_VALUES("noValues"),
    }
}

/** たどった状態のどれでも値を入れられなかった入力部品を集める（どこかの状態で値を入れられたものは外す）。 */
internal class ExploreSkippedInputs {
    private val skipped = LinkedHashMap<String, SduiScreenExploreSkippedInput>()
    private val entered = HashSet<String>()

    /** 出ていて押せる入力部品 1 つを見た。[input] は作れた値の候補（作れなければ `null`）。 */
    fun note(id: String?, location: String, type: String, props: Map<String, JsonValue>, input: ExploreInputs.Input?) {
        if (type !in ExploreInputs.INPUT_TYPES) return
        if (input != null) {
            entered += location
            return
        }
        if (location in skipped) return
        val reason = reason(type, props, location) ?: return
        skipped[location] = SduiScreenExploreSkippedInput(id, location, reason)
    }

    /** 場所の順（UTF-16）に並べた結果。 */
    fun result(): List<SduiScreenExploreSkippedInput> = skipped.values.filter { it.location !in entered }.sortedBy { it.location }

    /** [ExploreInputs.of] が候補を作らなかった訳（同じ順で調べる）。 */
    private fun reason(type: String, props: Map<String, JsonValue>, location: String): SduiScreenExploreSkippedInput.Reason? {
        val bound = when (val c = SduiComponent.resolve(type, props, location, report = null)) {
            is SduiComponent.Toggle -> c.bind != null
            is SduiComponent.Picker -> c.bind != null
            is SduiComponent.Slider -> if (c.isRange) return SduiScreenExploreSkippedInput.Reason.RANGE else c.bind != null
            is SduiComponent.TextField -> c.bind != null
            is SduiComponent.DatePicker -> c.bind != null
            is SduiComponent.Calendar -> if (c.isRange) return SduiScreenExploreSkippedInput.Reason.RANGE else c.bind != null
            else -> return null
        }
        return if (bound) SduiScreenExploreSkippedInput.Reason.NO_VALUES else SduiScreenExploreSkippedInput.Reason.NO_BIND
    }
}
