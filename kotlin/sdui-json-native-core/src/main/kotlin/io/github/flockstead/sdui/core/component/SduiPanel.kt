package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter

/** パネルが出てくる辺（13 節）。左右は書字方向に従う（[START] は書き始め側）。Swift の `SduiPanelEdge` と同じ。 */
public enum class SduiPanelEdge(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 下から出るシート（既定）。 */
    BOTTOM("bottom"),

    /** 書き始め側から出る引き出し。 */
    START("start"),

    /** 書き終わり側から出る引き出し。 */
    END("end"),
}

/** 引き出しの幅の上限（pt / dp。320）。窓が狭ければ、窓の幅から [drawerMargin] を引いた幅にする。 */
public val SduiComponent.Panel.Companion.drawerMaxWidth: Double get() = 320.0

/** 引き出しの外に残す、幕の見える幅（pt / dp。56）。 */
public val SduiComponent.Panel.Companion.drawerMargin: Double get() = 56.0

/**
 * `bind` の値から、パネルが開いているかを決めます（`toggle` と同じ読み方）。`null` は閉じている。bool 以外は `invalidProp` を
 * [location]（`<ノード>.props.bind`）に報告して閉じている。
 */
public fun SduiComponent.Panel.Companion.isOpen(value: JsonValue, location: String, report: SduiIssueReporter?): Boolean = when (value) {
    is JsonValue.Bool -> value.value
    JsonValue.Null -> false
    else -> {
        report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, location, "a panel opens with a bool"))
        false
    }
}

/**
 * 利用者が閉じたとき（幕を押す・払う・戻る操作）に、`false` を書いて `onDismiss` を実行するか決めます。
 * `bind` があり（[bound]）、今の Store の値 [value] が `true` のときだけ（ほかのアクションがもう閉じていれば、二重に閉じない）。
 */
public fun SduiComponent.Panel.Companion.dismisses(value: JsonValue, bound: Boolean): Boolean = bound && value == JsonValue.Bool(true)

/** 引き出しの幅（pt / dp）。[drawerMaxWidth] と、窓の幅 [windowWidth] から [drawerMargin] を引いた幅の小さい方（0 より小さくしない。数でなければ 0）。 */
public fun SduiComponent.Panel.Companion.drawerWidth(windowWidth: Double): Double =
    if (!windowWidth.isFinite()) 0.0 else (windowWidth - drawerMargin).coerceAtMost(drawerMaxWidth).coerceAtLeast(0.0)
