package io.github.flockstead.sdui.compose

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupProperties
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiComponent

/**
 * `picker`（仕様 13.1 節）。横に広がり（`row` の中では残りを分け合う）、選んでいる選択肢の文字（無ければ `placeholder` を薄く）を先頭に、
 * 印を末尾に置く。押すと選択肢の一覧を重ねて出し、選ばれたらコアの `Picker.select` で書くかを決めて書く（今の値と同じなら書かない）。
 */
@Composable
internal fun SduiPickerView(
    picker: SduiComponent.Picker,
    selected: Int?,
    latest: () -> JsonValue,
    textStyle: TextStyle,
    modifier: Modifier,
    commit: (JsonValue) -> Unit,
) {
    val enabled = !picker.disabled && picker.bind != null
    // 選べなくなったら閉じた状態に戻す（開いたまま disabled になり、また選べるようになった時に勝手に開かないように）。
    var expanded by remember(enabled) { mutableStateOf(false) }
    val selectedOption = selected?.let { picker.options.getOrNull(it) }
    // 押せないときは背景・枠線を含めて全体を薄くする（button と同じ）。
    Box(Modifier.alpha(if (enabled) 1f else DISABLED_ALPHA).then(modifier).fillMaxWidth()) {
        Row(
            Modifier
                .fillMaxWidth()
                .clickable(enabled = enabled, role = Role.DropdownList) { expanded = true },
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            BasicText(
                selectedOption?.label ?: picker.placeholder,
                Modifier.weight(1f).alpha(if (selectedOption == null) PLACEHOLDER_ALPHA else 1f),
                style = textStyle,
                // 1 行に収め、入りきらなければ末尾を … で切る（折り返して日付が割れないように。仕様 13.1 節）。
                maxLines = 1,
                softWrap = false,
                overflow = TextOverflow.Ellipsis,
            )
            // 開く印は飾り（読み上げは「選んだ項目、プルダウン」。印の文字は読ませない）。
            BasicText("▾", Modifier.clearAndSetSemantics {}, style = textStyle)
        }
        if (expanded && enabled) {
            val dark = isSystemInDarkTheme()
            Popup(
                alignment = Alignment.TopStart,
                onDismissRequest = { expanded = false },
                properties = PopupProperties(focusable = true),
            ) {
                // 一覧の背景はこちらで決めるので、文字色も背景に合わせる（ノードの色の指定で読めなくならないように）。
                val menuText = textStyle.copy(color = if (dark) Color.White else Color.Black)
                LazyColumn(
                    Modifier
                        .widthIn(min = 160.dp, max = 320.dp)
                        .heightIn(max = 360.dp)
                        .shadow(8.dp, MENU_SHAPE)
                        .background(if (dark) MENU_DARK else Color.White, MENU_SHAPE),
                    contentPadding = PaddingValues(vertical = 6.dp),
                ) {
                    itemsIndexed(picker.options) { index, option ->
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .selectable(selected = index == selected) {
                                    expanded = false
                                    picker.select(index, latest())?.let(commit)
                                }
                                .padding(horizontal = 16.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            // 選んでいることは selectable が読み上げるので、印の文字は読ませない。
                            BasicText(
                                if (index == selected) "✓" else "",
                                Modifier.widthIn(min = 16.dp).clearAndSetSemantics {},
                                style = menuText,
                            )
                            BasicText(option.label, Modifier.weight(1f), style = menuText)
                        }
                    }
                }
            }
        }
    }
}

private val MENU_SHAPE = RoundedCornerShape(12.dp)
private val MENU_DARK = Color(0xFF2C2C2E)
private const val PLACEHOLDER_ALPHA = 0.5f
private const val DISABLED_ALPHA = 0.4f
