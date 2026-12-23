package io.github.flockstead.sdui.core.component

/** `toggle` の見た目（`variant`。13.1 節）。Swift の `SduiToggleVariant` と同じ。 */
public enum class SduiToggleVariant(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** スイッチ（既定）。文字を先頭、スイッチを末尾に置く。 */
    SWITCH("switch"),

    /** チェックボックス。箱を先頭、文字を後ろに置く。 */
    CHECKBOX("checkbox"),
}
