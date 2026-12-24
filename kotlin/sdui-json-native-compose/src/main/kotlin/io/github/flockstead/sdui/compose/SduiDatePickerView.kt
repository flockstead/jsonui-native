package io.github.flockstead.sdui.compose

import android.app.Activity
import android.app.DatePickerDialog
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.view.ContextThemeWrapper
import android.view.WindowManager
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiDate
import java.util.Calendar
import java.util.GregorianCalendar

/**
 * `datePicker`（仕様 13.1 節）。横に広がり、選んでいる日（`format` の書式、無ければ `"YYYY-MM-DD"`。どの日も選んでいなければ `placeholder` を薄く）を先頭に、印を末尾に置く。
 * 押すと端末の日付選択のダイアログを出し、日が選ばれたらコアの `DatePicker.select` で書くかを決めて書く。
 * ダイアログとは年・月・日だけを受け渡す（範囲の端は端末のタイムゾーンの正午にして、日の境目でずれないようにする）。
 * 画面かテーマで見た目（ライト・ダーク）を固定していれば、ダイアログもその見た目で出す（iOS のシートが画面の見た目を引き継ぐのと同じ。
 * ダイアログは Activity の Context から作るので、[SduiFixedAppearance] の [LocalConfiguration] が届かない）。
 */
@Composable
internal fun SduiDatePickerView(
    picker: SduiComponent.DatePicker,
    date: SduiDate?,
    latest: () -> JsonValue,
    textStyle: TextStyle,
    modifier: Modifier,
    report: SduiIssueReporter?,
    location: String,
    commit: (String) -> Unit,
) {
    val enabled = !picker.disabled && picker.bind != null
    val context = LocalContext.current
    // 固定した見た目（SduiFixedAppearance が差し替えた uiMode）。ダイアログの Context に写す。
    val configuration = LocalConfiguration.current
    // 開いているダイアログ。選べなくなった・画面から外れたときに閉じる。
    val open = remember { DialogHolder() }
    val currentPicker by rememberUpdatedState(picker)
    val currentCommit by rememberUpdatedState(commit)
    DisposableEffect(enabled) {
        if (!enabled) open.dismiss()
        onDispose { }
    }
    DisposableEffect(Unit) { onDispose { open.dismiss() } }
    // 押せないときは背景・枠線を含めて全体を薄くする（button と同じ）。
    Row(
        Modifier
            .alpha(if (enabled) 1f else DISABLED_ALPHA)
            .then(modifier)
            .fillMaxWidth()
            .clickable(enabled = enabled, role = Role.Button) {
                val start = picker.openingDay(date, today())
                val dialog = DatePickerDialog(
                    context.withNightMode(configuration),
                    { _, year, month, day ->
                        // 開いている間に props が変わっても、今の範囲と書き込み先を使う。
                        SduiDate.of(year, month + 1, day)?.let { chosen -> currentPicker.select(chosen, latest())?.let(currentCommit) }
                    },
                    start.year,
                    start.month - 1,
                    start.day,
                )
                setRange(dialog, picker.pickableRange)
                open.show(dialog) {
                    report?.invoke(SduiIssue(SduiIssue.Code.INVALID_NODE, location, "the date picker dialog needs an Activity"))
                }
            },
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        BasicText(
            date?.let(picker::display) ?: picker.placeholder,
            Modifier.weight(1f).alpha(if (date == null) PLACEHOLDER_ALPHA else 1f),
            style = textStyle,
            // 1 行に収め、入りきらなければ末尾を … で切る（折り返して日付が割れないように。仕様 13.1 節）。
            maxLines = 1,
            softWrap = false,
            overflow = TextOverflow.Ellipsis,
        )
        // 開く印は飾りなので読み上げない。
        BasicText("▾", Modifier.clearAndSetSemantics {}, style = textStyle)
    }
}

/**
 * [configuration] の明るい・暗い（`uiMode` の夜）が Context と違えば、その夜にした Context を返す（同じならそのまま）。
 * Activity のテーマ（無ければアプリのテーマ）を使うので、`DayNight` のテーマならダイアログの色が固定した見た目に変わる。
 * 夜の分かれないテーマのアプリでは、端末の見た目のときと同じ色のまま（アプリが選んだテーマに従う）。
 */
private fun Context.withNightMode(configuration: Configuration): Context {
    val night = configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
    val current = resources.configuration.uiMode
    if (night == Configuration.UI_MODE_NIGHT_UNDEFINED || night == (current and Configuration.UI_MODE_NIGHT_MASK)) return this
    val override = Configuration().apply { uiMode = (current and Configuration.UI_MODE_NIGHT_MASK.inv()) or night }
    return ContextThemeWrapper(this, themeResource()).apply { applyOverrideConfiguration(override) }
}

/** この Context の Activity のテーマ（書いていなければアプリのテーマ。どちらも無ければ 0 で、OS の既定）。 */
private fun Context.themeResource(): Int {
    var current: Context? = this
    while (current is ContextWrapper && current !is Activity) current = current.baseContext
    val activity = current as? Activity
    val activityTheme = try {
        activity?.let { it.packageManager.getActivityInfo(it.componentName, 0).themeResource } ?: 0
    } catch (e: PackageManager.NameNotFoundException) {
        // マニフェストに無い Activity（テストの仮の Activity など）。失敗ではなく、テーマを書いていないのと同じに扱う。
        0
    }
    return activityTheme.takeIf { it != 0 } ?: applicationInfo.theme
}

/** 開いているダイアログを 1 つだけ持つ。 */
private class DialogHolder {
    private var dialog: DatePickerDialog? = null

    /** 出せないとき（Activity でない Context の下に置かれた）は、落とさずに報告する。 */
    fun show(next: DatePickerDialog, report: () -> Unit) {
        dismiss()
        try {
            next.show()
            dialog = next
        } catch (e: WindowManager.BadTokenException) {
            report()
        }
    }

    fun dismiss() {
        dialog?.dismiss()
        dialog = null
    }
}

/**
 * ダイアログの範囲を入れる。端を入れる途中で最初の日が最後の日より後にならないように、先に両端を広げてから入れる
 * （ダイアログの既定は 1900〜2100 年で、それより外の min・max をそのまま入れると逆転する）。
 */
private fun setRange(dialog: DatePickerDialog, range: ClosedRange<SduiDate>) {
    val picker = dialog.datePicker
    picker.minDate = noon(SduiComponent.DatePicker.EARLIEST_PICKABLE)
    picker.maxDate = noon(SduiComponent.DatePicker.LATEST_PICKABLE)
    picker.minDate = noon(range.start)
    picker.maxDate = noon(range.endInclusive)
}

/** 端末の今日（端末のタイムゾーン・グレゴリオ暦）。どの日も選んでいないときに、ダイアログを開く初めの日。 */
private fun today(): SduiDate? {
    val now = GregorianCalendar()
    return SduiDate.of(now.get(Calendar.YEAR), now.get(Calendar.MONTH) + 1, now.get(Calendar.DAY_OF_MONTH))
}

/** 端末のタイムゾーンでのその日の正午（ダイアログの範囲の端。1582-10-15 より前は選ばせないので、暦の切り替えに当たらない）。 */
private fun noon(date: SduiDate): Long =
    GregorianCalendar(date.year, date.month - 1, date.day, 12, 0, 0).timeInMillis

private const val PLACEHOLDER_ALPHA = 0.5f
private const val DISABLED_ALPHA = 0.4f
