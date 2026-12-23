package io.github.flockstead.jsonui.compose

import android.text.InputType
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.AlignmentLine
import androidx.compose.ui.layout.FirstBaseline
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.InterceptPlatformTextInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.PlatformTextInputMethodRequest
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.action.JsonUIChainActivity
import io.github.flockstead.jsonui.core.component.JsonUIAutocapitalize
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIContentType
import io.github.flockstead.jsonui.core.component.JsonUIKeyboard
import io.github.flockstead.jsonui.core.component.JsonUISubmitLabel
import io.github.flockstead.jsonui.core.component.JsonUIToggleVariant
import io.github.flockstead.jsonui.core.component.autocorrects
import io.github.flockstead.jsonui.core.component.capitalization

/**
 * `textField`（仕様 13.1 節）。受け付けるかはコアの `TextField.accept` が決め、レンダラは Store に書いて `onChange` を実行する。
 *
 * 欄は自分の表示（[TextFieldValue]）を持つ。変換中（IME の未確定の文字がある間）も受け付けた入力は書き、受け付けない入力でも
 * 表示は戻さない。確定したら確かめ直し、受け付けない入力は表示を今の値に戻す。
 *
 * 変換中に値が変わったときは、ほかのアクション（送信のボタンの `setState` など）が書いたものなら表示を合わせて変換を終え、
 * その欄の入力・`onChange` が書いたものなら打っている文字を残す（[origin]。`TextField.syncsDisplay`）。
 *
 * @param current 今の表示（`bind` の値から `TextField.text` で作ったもの）。外から変わったら表示を合わせる。
 * @param latest 入力を確かめるときの今の値。描き直しを待たずに Store から読み直す。
 * @param origin 書いたのがこの欄の入力の流れかを見分けるもの。
 * @param blur フォーカスが外れたときに `onBlur` を実行する（仕様 13.1 節。確定キーで外れたときは [submit] の後）。
 */
@Composable
internal fun JsonUITextFieldView(
    field: JsonUIComponent.TextField,
    current: String,
    latest: () -> String,
    textStyle: TextStyle,
    modifier: Modifier,
    focus: JsonUIFocusSlot,
    commit: (String) -> Unit,
    submit: () -> Unit,
    origin: JsonUIInputOrigin,
    blur: () -> Unit = {},
    keepsKeyboard: Boolean = false,
) {
    val focusManager = LocalFocusManager.current
    // 確定キーは onSubmit を実行してキーボードを下げる。onSubmit に focus があれば、下げずに次の欄へ移す（仕様 13.1 節・9 節。#846）。
    // KeyboardActions に onDone などを渡すと Compose の既定（キーボードを下げる）は走らないので、ここで外す。
    val confirm: () -> Unit = {
        submit()
        if (!keepsKeyboard) focusManager.clearFocus()
    }
    var shown by remember { mutableStateOf(TextFieldValue(current, TextRange(current.length))) }
    // 前にフォーカスがあったか。描画では読まないので、ふつうの入れ物に置く（外れたときだけ blur を実行する）。
    val hadFocus = remember { BooleanArray(1) }
    val latestBlur by rememberUpdatedState(blur)
    // 最後に入力を書く直前の位置（その後にほかの列が書いたかを見る）。描画では読まないので、ふつうの入れ物に置く。
    val mark = remember { longArrayOf(origin.activity.mark) }
    LaunchedEffect(current) {
        // 描き直しの後に走るので、その間に打たれた文字を戻さないよう、Store から読み直した値と比べる。
        val now = latest()
        val composing = shown.composition != null
        val outside = composing && origin.outside(mark[0])
        if (JsonUIComponent.TextField.syncsDisplay(shown.text, now, composing, outside)) {
            // 変換中の文字ごと置き換える（composition の無い値にすると、IME は変換を終える）。
            shown = TextFieldValue(now, TextRange(now.length))
        }
    }
    val color = textStyle.color
    // 自動修正を切った欄は、候補の帯と打った語の下線も出さない（`autoCorrectEnabled` だけでは IME が候補を出す。仕様 13.1 節。#820）。
    JsonUINoSuggestions(enabled = !field.autocorrects) {
        BasicTextField(
            value = shown,
            onValueChange = { input ->
                // submitLabel のある複数行の欄で、確定キーが改行 1 文字として来たら（行動ボタンを出さないキーボード）、入れずに確定にする（iOS と同じ）。
                if (!field.returnInsertsNewline && field.isMultiline && input.composition == null && isReturnKey(shown, input)) {
                    confirm()
                    return@BasicTextField
                }
                // ほかの列が書いた後、表示を合わせる前に、文字の変わらない通知（選択・変換の範囲だけ）が来たら、前の文字を書き戻さずに合わせる
                // （書き戻すと、送信のボタンで空にしたのが消える）。
                if (input.text == shown.text && origin.outside(mark[0])) {
                    val now = latest()
                    if (now != shown.text) {
                        shown = TextFieldValue(now, TextRange(now.length))
                        return@BasicTextField
                    }
                }
                mark[0] = origin.activity.mark
                val revert = acceptInput(input.text, field, latest(), composing = input.composition != null, commit)
                shown = if (revert == null) input else TextFieldValue(revert, TextRange(revert.length))
            },
            modifier = modifier
                .fillMaxWidth()
                .jsonUIFocusTarget(focus, enabled = !field.disabled && field.bind != null)
                .onFocusChanged { state ->
                    if (hadFocus[0] && !state.isFocused) latestBlur()
                    hadFocus[0] = state.isFocused
                }
                .jsonUIKeyboardField()
                .then(field.contentType?.let { type -> Modifier.semantics { contentType = type.autofill } } ?: Modifier)
                .then(
                    if (field.isMultiline && !field.returnInsertsNewline) {
                        Modifier.submitOnEnter({ shown.composition != null }, confirm)
                    } else {
                        Modifier
                    },
                ),
            enabled = !field.disabled && field.bind != null,
            textStyle = textStyle,
            singleLine = !field.isMultiline,
            minLines = field.minRows,
            maxLines = field.maxRows,
            keyboardOptions = KeyboardOptions(
                // 自動の大文字化・自動修正は、書いた値か欄の種類で決める（コアの capitalization・autocorrects。仕様 13.1 節）。
                capitalization = field.capitalization.compose,
                autoCorrectEnabled = field.autocorrects,
                keyboardType = if (field.secure) field.keyboard.secure else field.keyboard.compose,
                // submitLabel の無い複数行は、確定キーを改行のキーにする（仕様 13.1 節）。
                imeAction = if (field.returnInsertsNewline) ImeAction.Default else field.submitLabel.imeAction,
            ),
            keyboardActions = KeyboardActions(
                onDone = { confirm() },
                onGo = { confirm() },
                onNext = { confirm() },
                onSearch = { confirm() },
                onSend = { confirm() },
            ),
            visualTransformation = if (field.secure) PasswordVisualTransformation() else VisualTransformation.None,
            cursorBrush = SolidColor(color),
            decorationBox = { inner ->
                Box {
                    if (shown.text.isEmpty()) {
                        // 入力した文字と同じ幅に広げ、textAlign の揃え（textStyle）を効かせる（iOS の UITextField と同じ。#96）
                        BasicText(
                            field.placeholder,
                            Modifier.fillMaxWidth(),
                            style = textStyle.copy(color = color.copy(alpha = PLACEHOLDER_ALPHA)),
                            maxLines = 1,
                        )
                    }
                    inner()
                }
            },
        )
    }
}

/**
 * 入力欄の値を書いたのが、その欄の入力の流れ（入力と、ゲートのキーが [key] の `onChange`）かを見分けるもの（仕様 13.1 節）。
 * [bind] は欄の `bind`（無ければ、いつも「その欄の流れ」とみなす）。
 */
internal class JsonUIInputOrigin(val activity: JsonUIChainActivity, val key: String, val bind: JsonPath?) {
    /** [mark] の後に、この欄の `onChange` 以外の列が `bind` に書いたか。 */
    fun outside(mark: Long): Boolean = bind != null && activity.outside(mark, key, bind)
}

/** キーボードの確定キーの種類（指定なしは Done）。 */
private val JsonUISubmitLabel?.imeAction: ImeAction
    get() = when (this) {
        null, JsonUISubmitLabel.DONE -> ImeAction.Done
        JsonUISubmitLabel.NEXT -> ImeAction.Next
        JsonUISubmitLabel.SEND -> ImeAction.Send
        JsonUISubmitLabel.SEARCH -> ImeAction.Search
        JsonUISubmitLabel.GO -> ImeAction.Go
    }

/** [before] の選んでいる所を改行 1 文字で置き換えただけの入力か（確定キー。2 文字以上の貼り付けは含まない）。 */
private fun isReturnKey(before: TextFieldValue, after: TextFieldValue): Boolean {
    val start = before.selection.min
    val end = before.selection.max
    return after.text.length == before.text.length - (end - start) + 1 &&
        after.text == before.text.replaceRange(start, end, "\n") &&
        after.selection == TextRange(start + 1)
}

/**
 * `submitLabel` のある複数行の欄で、外付けのキーボードの Enter を改行にせず確定にする（iOS の Return と同じ。仕様 13.1 節）。
 * 1 行の欄は `singleLine` が Enter を確定キーにする。
 */
private fun Modifier.submitOnEnter(composing: () -> Boolean, submit: () -> Unit): Modifier = onPreviewKeyEvent { event ->
    if (event.key != Key.Enter && event.key != Key.NumPadEnter) return@onPreviewKeyEvent false
    // 変換中の Enter は変換の確定（IME に渡す）。
    if (composing()) return@onPreviewKeyEvent false
    if (event.type == KeyEventType.KeyDown) submit()
    true
}

/**
 * 打たれた [input] をコアの `TextField.accept` で確かめ、受け付けたら [commit] する。表示を戻すべきなら、戻す先の文字列を返す（SwiftUI の `accept` と同じ）。
 * 今の値と同じ入力（表示を合わせただけ）は何もしない。
 *
 * 変換中（[composing]。IME の未確定の文字がある。Android のキーボードは英字でも打っている単語を変換中として持つ）は、
 * 受け付けた入力は書くが、受け付けない入力でも表示は戻さない（変換を壊さない）。確定したときに確かめ直す（仕様 13.1 節）。
 */
internal fun acceptInput(
    input: String,
    field: JsonUIComponent.TextField,
    current: String,
    composing: Boolean,
    commit: (String) -> Unit,
): String? {
    val result = field.accept(input, current, composing)
    result.write?.let(commit)
    return result.revert
}

/**
 * `toggle`（仕様 13.1 節）。横に広がり（`row` の中では残りを分け合う）、文字を先頭に、スイッチを末尾に置く（iOS の `Toggle` と同じ並び。スイッチの形は Android の標準）。
 * 押されたら、Store から読み直した値を反転して書く（続けて押されても毎回反転する）。
 */
@Composable
internal fun JsonUIToggleView(
    toggle: JsonUIComponent.Toggle,
    isOn: Boolean,
    latest: () -> Boolean,
    textStyle: TextStyle,
    modifier: Modifier,
    commit: (Boolean) -> Unit,
) {
    val enabled = !toggle.disabled && toggle.bind != null
    if (toggle.variant == JsonUIToggleVariant.CHECKBOX) {
        JsonUICheckboxView(toggle, isOn, enabled, latest, textStyle, modifier, commit)
        return
    }
    // 押せないときは背景・枠線を含めて全体を薄くする（button と同じ）。
    Row(
        Modifier
            .keepSwitchWidth()
            .alpha(if (enabled) 1f else DISABLED_ALPHA)
            .then(modifier)
            .fillMaxWidth()
            .toggleable(value = isOn, enabled = enabled, role = Role.Switch) { commit(!latest()) },
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // 文字は残りの幅に収め、スイッチは潰さない。
        BasicText(toggle.label, Modifier.weight(1f), style = textStyle)
        JsonUISwitchShape(isOn, toggle.tint?.compose ?: jsonUIAccent())
    }
}

/**
 * `toggle` の `variant: checkbox`（仕様 13.1 節）。箱を先頭に、文字を後ろに置き（Android の標準の並び）、行全体を押せる。
 * 箱は Material 3 の Checkbox（18dp・角 2dp・枠 2dp）の形にそろえ、オンは塗りとチェック（既定は Material 3 の onPrimary、`tint` があれば
 * 箱の明るさで白か黒）。文字が折り返したら箱は 1 行目にそろえる（iOS と同じ）。Material のライブラリには依存しない。
 */
@Composable
private fun JsonUICheckboxView(
    toggle: JsonUIComponent.Toggle,
    isOn: Boolean,
    enabled: Boolean,
    latest: () -> Boolean,
    textStyle: TextStyle,
    modifier: Modifier,
    commit: (Boolean) -> Unit,
) {
    val base = if (isSystemInDarkTheme()) SWITCH_DARK else SWITCH_LIGHT
    val tint = toggle.tint?.compose ?: jsonUIAccent()
    val fill = tint ?: base.onTrack
    // チェックの色は、既定なら Material 3 の onPrimary（スイッチのつまみと同じ）、tint（かアプリの強調の色）があれば箱の明るさで白か黒
    // （半透明の色は地の色に重ねた明るさ）。
    val check =
        when {
            tint == null -> base.onThumb
            fill.compositeOver(base.offTrack).luminance() > 0.5f -> Color.Black
            else -> Color.White
        }
    Row(
        Modifier
            .alpha(if (enabled) 1f else DISABLED_ALPHA)
            .then(modifier)
            .fillMaxWidth()
            .toggleable(value = isOn, enabled = enabled, role = Role.Checkbox) { commit(!latest()) },
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.Top,
    ) {
        // 狭い取り分でも箱は縮めない（はみ出させる。iOS の固定の大きさと同じ）。
        Canvas(Modifier.requiredSize(24.dp).padding(3.dp)) {
            val corner = CornerRadius(2.dp.toPx())
            val stroke = 2.dp.toPx()
            if (isOn) {
                drawRoundRect(fill, cornerRadius = corner)
                val path =
                    Path().apply {
                        moveTo(size.width * 0.22f, size.height * 0.52f)
                        lineTo(size.width * 0.42f, size.height * 0.72f)
                        lineTo(size.width * 0.80f, size.height * 0.32f)
                    }
                drawPath(path, check, style = Stroke(width = stroke, cap = StrokeCap.Square, join = StrokeJoin.Miter))
            } else {
                drawRoundRect(
                    base.outline,
                    topLeft = Offset(stroke / 2, stroke / 2),
                    size = Size(size.width - stroke, size.height - stroke),
                    cornerRadius = corner,
                    style = Stroke(width = stroke),
                )
            }
        }
        // 1 行目の真ん中を箱の真ん中（12dp）にそろえる。
        BasicText(toggle.label, Modifier.weight(1f).firstLineCentered(12.dp), style = textStyle)
    }
}

/** 文字の 1 行目の真ん中が上から [center] に来るように、上に余白を足す（1 行目が箱より高ければ何もしない）。 */
private fun Modifier.firstLineCentered(center: Dp): Modifier =
    layout { measurable, constraints ->
        val placeable = measurable.measure(constraints)
        val first = placeable[FirstBaseline]
        // 1 行目の真ん中は、ベースラインから字の高さの半分ほど上（ベースラインの位置の 0.65 倍を目安にする）。
        val lineCenter = if (first == AlignmentLine.Unspecified) placeable.height / 2 else (first * 0.65f).toInt()
        val top = (center.roundToPx() - lineCenter).coerceAtLeast(0)
        layout(placeable.width, placeable.height + top) { placeable.placeRelative(0, top) }
    }

/**
 * スイッチの見た目。Android の標準（Material 3 の Switch。52×32 の溝、オンは塗りと 24dp のつまみ、オフは枠線と
 * 16dp のつまみ）にそろえ、端末のダークモードに合わせて色を変える。Material のライブラリには依存せず、色は
 * Material 3 の既定の配色（baseline）の値を写す。[tint]（`toggle` の `tint`）があれば、オンの溝をその色にし、つまみは溝の明るさで
 * 白か黒にする（iOS の `tint` と同じく、オンの色だけを変える）。
 */
@Composable
private fun JsonUISwitchShape(isOn: Boolean, tint: Color?) {
    val base = if (isSystemInDarkTheme()) SWITCH_DARK else SWITCH_LIGHT
    val colors =
        if (tint == null) {
            base
        } else {
            // 半透明の色は、オフの溝の色に重ねた明るさで決める。
            val light = tint.compositeOver(base.offTrack).luminance() > 0.5f
            SwitchColors(tint, if (light) Color.Black else Color.White, base.offTrack, base.outline)
        }
    Box(
        Modifier
            .size(width = SWITCH_WIDTH, height = 32.dp)
            .background(if (isOn) colors.onTrack else colors.offTrack, CircleShape)
            .then(if (isOn) Modifier else Modifier.border(2.dp, colors.outline, CircleShape))
            .padding(horizontal = 4.dp),
        contentAlignment = if (isOn) Alignment.CenterEnd else Alignment.CenterStart,
    ) {
        Box(
            Modifier
                .padding(horizontal = if (isOn) 0.dp else 4.dp)
                .size(if (isOn) 24.dp else 16.dp)
                .background(if (isOn) colors.onThumb else colors.outline, CircleShape),
        )
    }
}

/**
 * 親の `row` が残りを分け合って、スイッチの幅（[SWITCH_WIDTH]）と文字との間隔より狭い取り分しか来なくても、スイッチを潰さない
 * （SwiftUI の `JsonUIMinimumWidthLayout` と同じ）。取り分の幅として振る舞い、はみ出した分は先頭側
 * （隣の `spacer` の側）に出す。
 */
private fun Modifier.keepSwitchWidth(): Modifier = layout { measurable, constraints ->
    // 文字との間隔（8dp）も残す（文字が空でも Row は間隔を取る）。
    val min = (SWITCH_WIDTH + 8.dp).roundToPx()
    val inner = if (constraints.maxWidth < min) constraints.copy(minWidth = min, maxWidth = min) else constraints
    val placeable = measurable.measure(inner)
    val width = placeable.width.coerceIn(constraints.minWidth, constraints.maxWidth)
    layout(width, placeable.height) { placeable.placeRelative(width - placeable.width, 0) }
}

private val SWITCH_WIDTH = 52.dp

/** スイッチの色（Material 3 の baseline の primary・onPrimary・surfaceContainerHighest・outline）。 */
private class SwitchColors(val onTrack: Color, val onThumb: Color, val offTrack: Color, val outline: Color)

private val SWITCH_LIGHT = SwitchColors(Color(0xFF6750A4), Color(0xFFFFFFFF), Color(0xFFE6E0E9), Color(0xFF79747E))
private val SWITCH_DARK = SwitchColors(Color(0xFFD0BCFF), Color(0xFF381E72), Color(0xFF36343B), Color(0xFF938F99))

private val JsonUIKeyboard.compose: KeyboardType
    get() = when (this) {
        JsonUIKeyboard.TEXT -> KeyboardType.Text
        JsonUIKeyboard.EMAIL -> KeyboardType.Email
        JsonUIKeyboard.NUMBER -> KeyboardType.Number
        JsonUIKeyboard.DECIMAL -> KeyboardType.Decimal
        JsonUIKeyboard.PHONE -> KeyboardType.Phone
        JsonUIKeyboard.URL -> KeyboardType.Uri
    }

/** `secure` のときのキーボード。数字だけのもの（暗証番号）は数字のまま伏せる。 */
private val JsonUIKeyboard.secure: KeyboardType
    get() = when (this) {
        JsonUIKeyboard.NUMBER, JsonUIKeyboard.DECIMAL -> KeyboardType.NumberPassword
        else -> KeyboardType.Password
    }

/** 自動入力の種類（Android の autofill）。 */
private val JsonUIContentType.autofill: ContentType
    get() = when (this) {
        JsonUIContentType.NAME -> ContentType.PersonFullName
        JsonUIContentType.GIVEN_NAME -> ContentType.PersonFirstName
        JsonUIContentType.FAMILY_NAME -> ContentType.PersonLastName
        JsonUIContentType.EMAIL -> ContentType.EmailAddress
        JsonUIContentType.USERNAME -> ContentType.Username
        JsonUIContentType.PASSWORD -> ContentType.Password
        JsonUIContentType.NEW_PASSWORD -> ContentType.NewPassword
        JsonUIContentType.ONE_TIME_CODE -> ContentType.SmsOtpCode
        JsonUIContentType.PHONE -> ContentType.PhoneNumber
        JsonUIContentType.POSTAL_CODE -> ContentType.PostalCode
        JsonUIContentType.ADDRESS_LINE1 -> ContentType.AddressStreet
        JsonUIContentType.ADDRESS_LINE2 -> ContentType.AddressAuxiliaryDetails
        JsonUIContentType.CITY -> ContentType.AddressLocality
        JsonUIContentType.REGION -> ContentType.AddressRegion
        JsonUIContentType.COUNTRY -> ContentType.AddressCountry
        JsonUIContentType.CREDIT_CARD_NUMBER -> ContentType.CreditCardNumber
    }

private const val PLACEHOLDER_ALPHA = 0.4f
private const val DISABLED_ALPHA = 0.4f

/** 自動の大文字化を Compose の `KeyboardCapitalization` に写す。 */
private val JsonUIAutocapitalize.compose: KeyboardCapitalization
    get() = when (this) {
        JsonUIAutocapitalize.NONE -> KeyboardCapitalization.None
        JsonUIAutocapitalize.WORDS -> KeyboardCapitalization.Words
        JsonUIAutocapitalize.SENTENCES -> KeyboardCapitalization.Sentences
        JsonUIAutocapitalize.CHARACTERS -> KeyboardCapitalization.Characters
    }

/**
 * [enabled] なら、[content] の入力欄が IME を始めるとき `TYPE_TEXT_FLAG_NO_SUGGESTIONS` を足し、候補の帯と打った語の下線を出させない
 * （Compose の `KeyboardOptions` は自動修正を切っても候補を止める指定を持たない。iOS は `autocorrectionType = .no` で候補も出ない）。
 * かな漢字の変換は IME の中の動きなので、この指定で止まらない。
 */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun JsonUINoSuggestions(enabled: Boolean, content: @Composable () -> Unit) {
    if (!enabled) return content()
    InterceptPlatformTextInput(
        interceptor = { request, next ->
            next.startInputMethod(
                PlatformTextInputMethodRequest { outAttributes ->
                    request.createInputConnection(outAttributes).also {
                        outAttributes.inputType = outAttributes.inputType or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
                    }
                },
            )
        },
        content = content,
    )
}
