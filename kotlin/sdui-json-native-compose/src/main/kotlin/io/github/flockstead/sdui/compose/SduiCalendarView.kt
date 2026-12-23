package io.github.flockstead.sdui.compose

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.takeOrElse
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiCalendarMark
import io.github.flockstead.sdui.core.component.SduiCalendarMonth
import io.github.flockstead.sdui.core.component.SduiCalendarSelection
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiDate
import java.util.Calendar
import java.util.GregorianCalendar
import kotlin.math.abs

/**
 * `calendar`（仕様 13.1 節）。月の見出しと送りの矢印、曜日の見出し、日の升目を Material 3 の日付選択の升目に寄せて描く
 * （Material 3 の `DatePicker` は日ごとの文字を出せないので自前で描く。今日は枠の丸、選んだ日は塗った丸、範囲の間は帯）。
 * 升目・選べる日・印・押したときに書く値はコアの `Calendar` が決め、押された日を渡すだけにする。月は矢印か横に払って送る。
 */
@Composable
internal fun SduiCalendarView(
    calendar: SduiComponent.Calendar,
    selection: SduiCalendarSelection?,
    latest: () -> JsonValue,
    textStyle: TextStyle,
    modifier: Modifier,
    commit: (JsonValue) -> Unit,
) {
    val enabled = !calendar.disabled && calendar.bind != null
    val dark = isSystemInDarkTheme()
    val palette = if (dark) CALENDAR_DARK else CALENDAR_LIGHT
    // tint が無ければアプリの強調の色（LocalSduiAccentColor）、それも無ければ Material 3 の既定の配色。
    val tint = calendar.tint?.compose ?: sduiAccent()
    val accent = tint ?: palette.primary
    // tint があれば、丸の上の文字は塗りの明るさで黒か白にする（toggle のつまみと同じ）。
    val onAccent = when {
        tint == null -> palette.onPrimary
        accent.compositeOver(palette.surface).luminance() > 0.5f -> Color.Black
        else -> Color.White
    }
    val band = tint?.copy(alpha = 0.2f) ?: palette.rangeBand
    val ink = textStyle.color.takeOrElse { palette.onSurface }
    val subtle = ink.copy(alpha = 0.7f)
    val today = calendar.today ?: deviceToday()
    var shownText by rememberSaveable { mutableStateOf<String?>(null) }
    // 覚えている月も、props が変わって送れなくなったら送れる月に収める。
    val shown = shownText?.let(SduiCalendarMonth::parse)?.let { minOf(maxOf(it, calendar.firstMonth), calendar.lastMonth) }
        ?: calendar.openingMonth(selection, today)
    val currentCalendar by rememberUpdatedState(calendar)
    val currentShown by rememberUpdatedState(shown)
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val swipe = with(LocalDensity.current) { SWIPE_DISTANCE.toPx() }
    fun move(delta: Int) {
        currentCalendar.month(currentShown, delta)?.let { shownText = it.toString() }
    }
    // labels の文字は端末の文字の大きさに合わせて大きくなるので、その分だけ升を高くする（丸と重ならないように。SwiftUI と同じ）。
    val labelRow = with(LocalDensity.current) { LABEL_LINE.toDp() } + LABEL_PADDING * 2
    val cellHeight = if (calendar.labels.isEmpty()) 44.dp else maxOf(56.dp, CIRCLE + labelRow)
    val weeks = remember(calendar, shown) { calendar.weeks(shown) }
    val weekdayNames = remember(calendar) { calendar.weekdayNames }
    val cellColors = remember(accent, onAccent, band, ink, subtle) { CellColors(accent, onAccent, band, ink, subtle) }

    // 押せないときは背景・枠線を含めて全体を薄くする（button・ほかの入力と同じ。仕様 13.1 節）。
    Column(Modifier.alpha(if (enabled) 1f else DISABLED_ALPHA).then(modifier).fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().height(48.dp), verticalAlignment = Alignment.CenterVertically) {
            BasicText(
                calendar.title(shown),
                Modifier.weight(1f).padding(start = 12.dp),
                style = textStyle.copy(color = ink, fontSize = 14.sp, fontWeight = FontWeight.Medium),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Chevron(calendar.previousMonthLabel, forward = false, enabled = enabled && calendar.month(shown, -1) != null, color = subtle) { move(-1) }
            Chevron(calendar.nextMonthLabel, forward = true, enabled = enabled && calendar.month(shown, 1) != null, color = subtle) { move(1) }
        }
        Row(Modifier.fillMaxWidth()) {
            for (name in weekdayNames) {
                Box(Modifier.weight(1f).height(32.dp), contentAlignment = Alignment.Center) {
                    BasicText(name, style = textStyle.copy(color = subtle, fontSize = 12.sp, textAlign = TextAlign.Center), maxLines = 1)
                }
            }
        }
        Column(
            Modifier.pointerInput(rtl, swipe, enabled) {
                // 押せないときは月も送らない（iOS の .disabled と同じ）。
                if (!enabled) return@pointerInput
                var total = 0f
                detectHorizontalDragGestures(
                    onDragStart = { total = 0f },
                    onDragEnd = {
                        // 左へ払うと次の月（右から左の画面では逆）。
                        if (abs(total) >= swipe) move(if ((total < 0) != rtl) 1 else -1)
                    },
                ) { change, dx ->
                    change.consume()
                    total += dx
                }
            },
        ) {
            for (week in weeks) {
                Row(Modifier.fillMaxWidth()) {
                    for (day in week) {
                        Box(Modifier.weight(1f).height(cellHeight)) {
                            if (day != null) {
                                DayCell(
                                    calendar, day, calendar.mark(day, selection), day == today, enabled, enabled && calendar.isSelectable(day), textStyle,
                                    cellColors,
                                ) { currentCalendar.select(day, latest())?.let(commit) }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** 升目の 1 日。上に丸（今日は枠、選んだ日は塗り）と日、下に `labels` の小さな文字。範囲の帯は丸の高さで升の端までつなぐ。 */
@Composable
private fun DayCell(
    calendar: SduiComponent.Calendar,
    day: SduiDate,
    mark: SduiCalendarMark,
    isToday: Boolean,
    enabled: Boolean,
    selectable: Boolean,
    textStyle: TextStyle,
    colors: CellColors,
    onTap: () -> Unit,
) {
    val filled = mark == SduiCalendarMark.SINGLE || mark == SduiCalendarMark.START || mark == SduiCalendarMark.END
    Box(
        Modifier
            .fillMaxSize()
            .semantics {
                contentDescription = calendar.accessibilityLabel(day)
                selected = mark != SduiCalendarMark.UNSELECTED
            }
            .clickable(enabled = selectable, role = Role.Button, onClick = onTap)
            // 全体が押せないときは全体の薄さだけにする（升ごとの薄さを重ねない）。
            .alpha(if (selectable || !enabled) 1f else UNSELECTABLE_ALPHA),
    ) {
        // 帯は書字方向に合わせて、始まりは終わり側の半分、終わりは始まり側の半分、間は全体（Row が右から左の画面で入れ替える）。
        Row(Modifier.fillMaxWidth().height(CIRCLE)) {
            val startHalf = mark == SduiCalendarMark.MIDDLE || mark == SduiCalendarMark.END
            val endHalf = mark == SduiCalendarMark.MIDDLE || mark == SduiCalendarMark.START
            Box(Modifier.weight(1f).fillMaxSize().then(if (startHalf) Modifier.background(colors.band) else Modifier))
            Box(Modifier.weight(1f).fillMaxSize().then(if (endHalf) Modifier.background(colors.band) else Modifier))
        }
        Box(
            Modifier
                .align(Alignment.TopCenter)
                .size(CIRCLE)
                .then(
                    when {
                        filled -> Modifier.background(colors.accent, CircleShape)
                        isToday -> Modifier.border(1.dp, colors.accent, CircleShape)
                        else -> Modifier
                    },
                ),
            contentAlignment = Alignment.Center,
        ) {
            BasicText(
                day.day.toString(),
                style = textStyle.copy(
                    color = when {
                        filled -> colors.onAccent
                        isToday -> colors.accent
                        else -> colors.ink
                    },
                    fontSize = 14.sp,
                    textAlign = TextAlign.Center,
                ),
                maxLines = 1,
            )
        }
        calendar.labels[day]?.takeIf { it.isNotEmpty() }?.let { label ->
            BasicText(
                label,
                Modifier.align(Alignment.BottomCenter).padding(horizontal = 1.dp, vertical = LABEL_PADDING),
                style = textStyle.copy(color = colors.subtle, fontSize = 10.sp, lineHeight = LABEL_LINE, textAlign = TextAlign.Center),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                // 升目の幅は 7 等分で決まるので、大きな文字の設定で入りきらない値段は半分まで縮めて入れる（#1100。iOS と同じ）。
                // 下限は端末の設定で大きくする前の大きさの半分（大きくする前に入っていた値段が切れないように）。
                autoSize = TextAutoSize.StepBased(minFontSize = with(LocalDensity.current) { minOf(5.dp.toSp().value, 5f).sp }, maxFontSize = 10.sp, stepSize = 0.25.sp),
            )
        }
    }
}

/** 前・次の月へ送る矢印。送れないときは薄くして押せなくする。右から左の画面では向きを入れ替える。 */
@Composable
private fun Chevron(label: String, forward: Boolean, enabled: Boolean, color: Color, onTap: () -> Unit) {
    val flip = (LocalLayoutDirection.current == LayoutDirection.Rtl) != !forward
    Box(
        Modifier
            .size(48.dp)
            .semantics { contentDescription = label }
            .clickable(enabled = enabled, role = Role.Button, onClick = onTap)
            .alpha(if (enabled) 1f else UNSELECTABLE_ALPHA),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.size(24.dp).graphicsLayer(scaleX = if (flip) -1f else 1f)) {
            val w = size.width
            val stroke = 2.dp.toPx()
            drawLine(color, Offset(w * 0.4f, w * 0.25f), Offset(w * 0.65f, w * 0.5f), stroke, StrokeCap.Round)
            drawLine(color, Offset(w * 0.65f, w * 0.5f), Offset(w * 0.4f, w * 0.75f), stroke, StrokeCap.Round)
        }
    }
}

private class CellColors(val accent: Color, val onAccent: Color, val band: Color, val ink: Color, val subtle: Color)

/** 升目の色（Material 3 の baseline の primary・onPrimary・secondaryContainer・surface・onSurface）。 */
private class CalendarPalette(val primary: Color, val onPrimary: Color, val rangeBand: Color, val surface: Color, val onSurface: Color)

private val CALENDAR_LIGHT = CalendarPalette(Color(0xFF6750A4), Color.White, Color(0xFFE8DEF8), Color(0xFFFEF7FF), Color(0xFF1D1B20))
private val CALENDAR_DARK = CalendarPalette(Color(0xFFD0BCFF), Color(0xFF381E72), Color(0xFF4A4458), Color(0xFF141218), Color(0xFFE6E0E9))

/** 端末の今日（端末のタイムゾーン・グレゴリオ暦）。`today` が無いときの今日の印と、初めに出す月。 */
private fun deviceToday(): SduiDate? {
    val now = GregorianCalendar()
    return SduiDate.of(now.get(Calendar.YEAR), now.get(Calendar.MONTH) + 1, now.get(Calendar.DAY_OF_MONTH))
}

private val CIRCLE = 40.dp

/** `labels` の文字の行の高さと、その上下の空き。 */
private val LABEL_LINE = 12.sp
private val LABEL_PADDING = 2.dp
private val SWIPE_DISTANCE = 48.dp
private const val DISABLED_ALPHA = 0.4f
private const val UNSELECTABLE_ALPHA = 0.38f
