package io.github.flockstead.jsonui.compose

import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.style.JsonUIAccessibility

/**
 * 読み上げの指定（[JsonUIAccessibility.applied] の結果）を semantics に写す（仕様 12.1 節）。
 * 何を掛けるかはコアが決めるので、ここは置き換えるだけ。
 *
 * ノードの一番外（`clickable` などより外）に掛ける。同じノードの内側の semantics は、外の
 * `clearAndSetSemantics` で消えるので、`button` の役割・押す操作・長押し（[onLongPress]）・押せない状態はここで付け直す。
 * [framePressable] は `button` 以外で枠全体が押せるか（`onTap`・`onLongPress` のどちらかがある。仕様 13 節）、
 * [frameTaps] はそのとき `onTap` があるか。
 */
internal fun Modifier.jsonUIAccessibility(
    accessibility: JsonUIAccessibility,
    component: JsonUIComponent,
    onLongPress: (() -> Unit)? = null,
    framePressable: Boolean = false,
    frameTaps: Boolean = false,
    onTap: () -> Unit,
): Modifier {
    if (accessibility.hidden == true) return clearAndSetSemantics {}
    val button = component as? JsonUIComponent.Button
    val hint = accessibility.hint
    val heading = accessibility.heading == true
    val selected = accessibility.selected == true
    val label = accessibility.label
    if (label != null) {
        // 子孫と合わせて 1 つにし、子孫の文字の代わりにラベルを読む。
        return clearAndSetSemantics {
            contentDescription = label
            if (heading) heading()
            if (selected) this.selected = true
            if (component is JsonUIComponent.Image || component is JsonUIComponent.Icon) role = Role.Image
            if (button == null && framePressable) {
                // 押せる枠は、画像・アイコンでもボタンとして読む（label の無いときの clickable と同じ）。
                role = Role.Button
                if (frameTaps) onClick(label = hint) { onTap(); true }
            }
            // 進み具合は作り直すと消えるので付け直す（「何パーセント」を読む。SwiftUI は要素をまとめ直さない）。
            if (component is JsonUIComponent.Progress) progressBarRangeInfo = component.rangeInfo
            if (button != null) {
                role = Role.Button
                if (button.disabled) {
                    disabled()
                } else {
                    onClick(label = hint) { onTap(); true }
                }
            }
            if (onLongPress != null && button?.disabled != true) onLongClick { onLongPress(); true }
        }
    }
    if (!heading && !selected && (button == null || hint == null)) return this
    return semantics(mergeDescendants = true) {
        if (heading) heading()
        if (selected) this.selected = true
        // ヒントは押したときの説明として読む（TalkBack の「ダブルタップで〜」）。外側が勝つので clickable の onClick を上書きする。
        if (button != null && hint != null && !button.disabled) onClick(label = hint) { onTap(); true }
    }
}
