package io.github.flockstead.jsonui.core.style

import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue

/**
 * 読み上げ（TalkBack・VoiceOver）の指定（`props` の `accessibilityLabel` など。仕様 12.1 節）。どのコンポーネントにも書ける。
 *
 * どのプロパティも `null` は「指定なし」（プラットフォームの既定の読み上げ）。読み方は [JsonUIStyle] と同じで、
 * 読めない値は `invalidProp` を報告して指定なしとする。
 */
public data class JsonUIAccessibility(
    /** 読み上げる名前（空でない文字列）。付けたノードは子孫と合わせて 1 つの要素になり、子孫の文字の代わりにこの名前を読む。 */
    val label: String? = null,
    /** 操作したときに起きることの説明（空でない文字列。ラベルの後に読む）。 */
    val hint: String? = null,
    /** `true` なら、ノードと子孫を読み上げない（飾りの画像など）。ほかの指定より勝つ。 */
    val hidden: Boolean? = null,
    /** `true` なら見出しとして読む（見出しだけを順にたどれる）。 */
    val heading: Boolean? = null,
    /** `true` なら選択中として読む（チップ・タブ風のボタンなど。iOS の `isSelected`、Android の `selected`）。 */
    val selected: Boolean? = null,
) {
    /** 何も指定していない。 */
    public val isEmpty: Boolean get() = label == null && hint == null && hidden == null && heading == null && selected == null

    /**
     * [type] のノードに実際に掛ける指定（仕様 12.1 節）。レンダラはこれを写すだけにする。
     *
     * - `hidden: true` なら、ほかを使わない。
     * - 入力（`textField`・`toggle`・`picker`・`datePicker`・`calendar`・`slider`）と地図（`map`）では、ラベル・ヒント・見出し・選択中を使わない。
     * - ヒントは `button` だけ。
     * - `false` は指定なしと同じなので `null` にする（結果の `hidden`・`heading`・`selected` は `true` か `null`）。
     */
    public fun applied(type: String): JsonUIAccessibility = when {
        hidden == true -> JsonUIAccessibility(hidden = true)
        type in INPUT_TYPES -> JsonUIAccessibility()
        else -> JsonUIAccessibility(
            label = label,
            hint = if (type == "button") hint else null,
            heading = if (heading == true) true else null,
            selected = if (selected == true) true else null,
        )
    }

    public companion object {
        /** ラベル・ヒント・見出し・選択中を使わない入力のコンポーネント（入力の読み上げ・操作を消さないため。仕様 12.1 節）。 */
        private val INPUT_TYPES = setOf("textField", "toggle", "picker", "datePicker", "calendar", "slider", "map")

        /** 空でない文字列。空の文字列は読み上げを消すのか既定に戻すのかがプラットフォームで違うので、読めない値とする。 */
        private fun nonEmpty(value: JsonValue): String? = value.stringValue?.takeIf { it.isNotEmpty() }

        /** 評価済みの `props` から読む。[location] は `props` の場所。 */
        public fun resolve(props: Map<String, JsonValue>, location: String, report: JsonUIIssueReporter?): JsonUIAccessibility {
            val reader = PropReader(props, location, report)
            return JsonUIAccessibility(
                label = reader.read("accessibilityLabel", "a non-empty string", ::nonEmpty),
                hint = reader.read("accessibilityHint", "a non-empty string", ::nonEmpty),
                hidden = reader.read("accessibilityHidden", "true or false") { it.boolValue },
                heading = reader.read("accessibilityHeading", "true or false") { it.boolValue },
                selected = reader.read("accessibilitySelected", "true or false") { it.boolValue },
            )
        }
    }
}
