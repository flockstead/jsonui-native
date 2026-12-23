package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.NonRestartableComposable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.TextStyle
import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiTableSort
import io.github.flockstead.sdui.core.component.sorted
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiNode

/*
 * 入力系（textField・toggle・datePicker・slider・picker）を描く。どれも `SduiNodeView` の一部として描き直す
 * （自分だけの描き直しの範囲を持たない。@NonRestartableComposable）。
 */

/** 入力を `bind` に書き、その後で `onChange` を実行する（仕様 13.1 節）。 */
internal fun write(
    node: SduiNode,
    value: JsonValue,
    path: JsonPath?,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
) {
    path ?: return
    context.model.commitInput(
        value, path, node.events["onChange"], location, gateKey(location, itemKeys, "onChange"),
        propsLocation, locals, context.runner, context.report,
    )
}

/** 文字を打つ欄。 */
@Composable
@NonRestartableComposable
internal fun TextFieldNode(
    component: SduiComponent.TextField,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    textStyle: @Composable () -> TextStyle,
    modifier: Modifier,
    fire: (String) -> Unit,
) {
    val store = context.model.store
    val bind = component.bind
    val value = bind?.let { store.value(it) } ?: JsonValue.Null
    SduiTextFieldView(
        field = component,
        current = SduiComponent.TextField.text(value, "$propsLocation.bind", context.report),
        // 報告は描画の方で出すので、ここでは出さない。
        latest = { SduiComponent.TextField.text(bind?.let { store.value(it) } ?: JsonValue.Null, "", null) },
        textStyle = textStyle(),
        modifier = modifier,
        // template の中の欄は、どの項目も同じ id なので id では選ばない（外すときだけ見る。仕様 9 節）。
        focus = SduiFocusSlot(if (itemKeys.isEmpty()) node.id else null, context.model.focusTargets),
        commit = { write(node, JsonValue.Str(it), bind, location, propsLocation, itemKeys, locals, context) },
        submit = { fire("onSubmit") },
        blur = { fire("onBlur") },
        origin = SduiInputOrigin(context.model.activity, gateKey(location, itemKeys, "onChange"), bind),
        keepsKeyboard = node.events["onSubmit"]?.movesFocus() == true,
    )
}

/** オン・オフの切り替え。 */
@Composable
@NonRestartableComposable
internal fun ToggleNode(
    component: SduiComponent.Toggle,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    textStyle: @Composable () -> TextStyle,
    modifier: Modifier,
) {
    val store = context.model.store
    val bind = component.bind
    val value = bind?.let { store.value(it) } ?: JsonValue.Null
    SduiToggleView(
        toggle = component,
        isOn = SduiComponent.Toggle.isOn(value, "$propsLocation.bind", context.report),
        latest = { SduiComponent.Toggle.isOn(bind?.let { store.value(it) } ?: JsonValue.Null, "", null) },
        textStyle = textStyle(),
        modifier = modifier,
        commit = { write(node, JsonValue.Bool(it), bind, location, propsLocation, itemKeys, locals, context) },
    )
}

/** 日付・時刻を選ぶ欄。 */
@Composable
@NonRestartableComposable
internal fun DatePickerNode(
    component: SduiComponent.DatePicker,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    textStyle: @Composable () -> TextStyle,
    modifier: Modifier,
) {
    val store = context.model.store
    val bind = component.bind
    val value = bind?.let { store.value(it) } ?: JsonValue.Null
    SduiDatePickerView(
        picker = component,
        date = SduiComponent.DatePicker.date(value, "$propsLocation.bind", context.report),
        latest = { bind?.let { store.value(it) } ?: JsonValue.Null },
        textStyle = textStyle(),
        modifier = modifier,
        report = context.report,
        location = location,
        commit = { write(node, JsonValue.Str(it), bind, location, propsLocation, itemKeys, locals, context) },
    )
}

/** その場に出す月のカレンダー（仕様 13.1 節）。 */
@Composable
@NonRestartableComposable
internal fun CalendarNode(
    component: SduiComponent.Calendar,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    modifier: Modifier,
) {
    val store = context.model.store
    val bind = component.bind
    val value = bind?.let { store.value(it) } ?: JsonValue.Null
    SduiCalendarView(
        calendar = component,
        selection = component.selection(value, "$propsLocation.bind", context.report),
        latest = { bind?.let { store.value(it) } ?: JsonValue.Null },
        // 文字の見た目（12 節）は読まない（升目の文字は OS の部品に合わせる。iOS と同じ）。
        textStyle = TextStyle.Default,
        modifier = modifier,
        commit = { write(node, it, bind, location, propsLocation, itemKeys, locals, context) },
    )
}

/**
 * 表。`bind` があれば並べ替えの状態を読んで行を並べ替え、`sortable` の列の見出しを押すと次の状態を書いて `onChange` を実行する
 * （仕様 13 節「表」）。データの行を押すと、その行の item・index（並べ替える前の位置）で `onRowTap`。
 */
@Composable
@NonRestartableComposable
internal fun TableNode(
    component: SduiComponent.Table,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    textStyle: TextStyle,
    modifier: Modifier,
) {
    val store = context.model.store
    val bind = component.bind
    val read = SduiTableSort.read(bind?.let { store.value(it) } ?: JsonValue.Null, component.columns)
    read.problem?.let { context.report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, "$propsLocation.bind", it)) }
    // 並べ替えは 500 行まで比べ直すので、表と状態が同じなら描き直しで使い回す。
    val shown = remember(component, read.sort) { component.sorted(read.sort) }
    SduiTableView(
        shown,
        textStyle,
        modifier,
        propsLocation,
        context.report,
        // 並べ替えたあとの行の番号から、その行の出どころ（書いた位置の item・index）を引く。
        tapRow = node.events["onRowTap"]?.takeIf { !it.isEmpty }?.let {
            { row: Int ->
                shown.locals(row)?.let { extra -> fireEvent(node, "onRowTap", location, itemKeys, locals + extra, context) }
            }
        },
        sort = read.sort,
        tapHeader = bind?.let {
            { column: Int ->
                // 押した時点の値から次を決める（描いた後に state が変わっていても、今の向きを裏返す）。
                val current = SduiTableSort.read(store.value(bind), component.columns).sort
                write(node, SduiTableSort.next(current, column), bind, location, propsLocation, itemKeys, locals, context)
            }
        },
    )
}

/** スライダー。動かしている間は書くだけで、指を離したときに onChange を実行する（仕様 13.1 節）。 */
@Composable
@NonRestartableComposable
internal fun SliderNode(
    component: SduiComponent.Slider,
    location: String,
    propsLocation: String,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    modifier: Modifier,
    fire: (String) -> Unit,
) {
    val store = context.model.store
    val bind = component.bind
    val value = bind?.let { store.value(it) } ?: JsonValue.Null
    val at = "$propsLocation.bind"
    SduiSliderView(
        slider = component,
        shown = if (component.isRange) component.bounds(value, at, context.report) else component.min..component.value(value, at, context.report),
        latest = { bind?.let { store.value(it) } ?: JsonValue.Null },
        modifier = modifier,
        // 動かしている間は書くだけで、onChange は指を離したときに実行する（仕様 13.1 節）。
        write = { bind?.let { path -> context.model.commitInput(it, path, null, location, "", propsLocation, locals, context.runner, context.report) } },
        finish = { fire("onChange") },
    )
}

/** 選択肢から 1 つ選ぶ欄。 */
@Composable
@NonRestartableComposable
internal fun PickerNode(
    component: SduiComponent.Picker,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    textStyle: @Composable () -> TextStyle,
    modifier: Modifier,
) {
    val store = context.model.store
    val bind = component.bind
    val value = bind?.let { store.value(it) } ?: JsonValue.Null
    SduiPickerView(
        picker = component,
        selected = SduiComponent.Picker.selectedIndex(value, component.options, "$propsLocation.bind", context.report),
        latest = { bind?.let { store.value(it) } ?: JsonValue.Null },
        textStyle = textStyle(),
        modifier = modifier,
        commit = { write(node, it, bind, location, propsLocation, itemKeys, locals, context) },
    )
}

/**
 * 列が、ほかの欄へフォーカスを移す `focus`（`id` が `null` でないもの）を持つか。`if` の枝・`request` と `custom` の
 * `onSuccess`・`onFailure`・`finally` の中も見る（確定キーでキーボードを下げずに移すかを決める。仕様 13.1 節。#846）。
 * 後で人が押す `alert` のボタン・戻ってきたときの `onResult` は見ない。
 */
internal fun SduiActionList.movesFocus(): Boolean = (steps + finally).any { it.movesFocus() }

private fun SduiAction.movesFocus(): Boolean = when (this) {
    is SduiAction.Focus -> id != JsonValue.Null
    is SduiAction.If -> then.movesFocus() || otherwise.movesFocus()
    is SduiAction.Request -> onSuccess.movesFocus() || onFailure.movesFocus()
    is SduiAction.Custom -> onSuccess.movesFocus() || onFailure.movesFocus()
    else -> false
}
