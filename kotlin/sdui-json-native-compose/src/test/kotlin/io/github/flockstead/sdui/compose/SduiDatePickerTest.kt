package io.github.flockstead.sdui.compose

import android.app.DatePickerDialog
import android.content.DialogInterface
import android.content.res.Configuration
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.style.SduiAppearance
import io.github.flockstead.sdui.core.style.SduiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog
import java.util.Calendar
import java.util.GregorianCalendar

/**
 * `datePicker`（仕様 13.1 節）。日付の読み方と書く値の判定はコアの表（`inputs/values.json` の `date`・`pickDate`）で確かめるので、
 * ここではダイアログを今の日で開き、範囲を渡し、選ばれた日を `"YYYY-MM-DD"` で書いて `onChange` を実行することを見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiDatePickerTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = SduiDocument.parse(
        """{"state": {"day": "2026-11-21", "changes": 0}, "body": {"type": "column", "children": [
          {"type": "datePicker", "props": {"bind": "day", "min": "2026-01-01", "max": "2026-12-31"},
           "onChange": {"type": "setState", "path": "changes", "value": "${'$'}{state.changes + 1}"}},
          {"type": "text", "props": {"text": "day=${'$'}{state.day} changes=${'$'}{state.changes}"}}
        ]}}""",
    )

    @Test
    fun choosingADayWritesItAsAnIsoDate() {
        val issues = mutableListOf<SduiIssue>()
        rule.setContent {
            SduiConfiguration(issueReporter = { issues += it }) { SduiView(document) }
        }
        // 開く印は飾りなので読み上げない。
        rule.onNodeWithText("▾", useUnmergedTree = true).assertDoesNotExist()
        rule.onNodeWithText("2026-11-21").performClick()
        rule.waitForIdle()
        val dialog = ShadowDialog.getLatestDialog() as DatePickerDialog
        assertTrue(dialog.isShowing)
        // 今の日で開く（月は 0 から数える）。
        assertEquals(2026, dialog.datePicker.year)
        assertEquals(10, dialog.datePicker.month)
        assertEquals(21, dialog.datePicker.dayOfMonth)
        // 範囲の端は min・max の日（端末のタイムゾーンの正午）。
        assertEquals("2026-01-01", day(dialog.datePicker.minDate))
        assertEquals("2026-12-31", day(dialog.datePicker.maxDate))
        dialog.updateDate(2026, 1, 3)
        dialog.getButton(DialogInterface.BUTTON_POSITIVE).performClick()
        rule.onNodeWithText("day=2026-02-03 changes=1").assertExists()
        rule.waitForIdle()
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    /** disabled なら押してもダイアログを出さない。 */
    @Test
    fun aDisabledDatePickerDoesNotOpen() {
        val disabled = SduiDocument.parse(
            """{"state": {"day": null}, "body": {"type": "datePicker", "props": {"bind": "day", "disabled": true, "placeholder": "日付を選ぶ"}}}""",
        )
        rule.setContent { SduiView(disabled) }
        rule.onNodeWithText("日付を選ぶ").performClick()
        rule.waitForIdle()
        assertNull(ShadowDialog.getLatestDialog())
    }

    /** 既定の範囲（1900〜2100 年）の外の min でも、範囲を逆転させずに開く。 */
    @Test
    fun aMinAfterTheDialogDefaultRangeOpens() {
        val late = SduiDocument.parse(
            """{"state": {"day": null}, "body": {"type": "datePicker", "props": {"bind": "day", "min": "2200-01-01", "placeholder": "日付を選ぶ"}}}""",
        )
        rule.setContent { SduiView(late) }
        rule.onNodeWithText("日付を選ぶ").performClick()
        rule.waitForIdle()
        val dialog = ShadowDialog.getLatestDialog() as DatePickerDialog
        assertEquals("2200-01-01", day(dialog.datePicker.minDate))
        assertEquals("9999-12-31", day(dialog.datePicker.maxDate))
        assertEquals(2200, dialog.datePicker.year)
    }

    /** 開いたまま選べなくなったら閉じる。 */
    @Test
    fun becomingDisabledClosesTheDialog() {
        val document = SduiDocument.parse(
            """{"state": {"day": "2026-11-21", "locked": false}, "body": {"type": "column", "children": [
              {"type": "datePicker", "props": {"bind": "day", "disabled": "${'$'}{state.locked}"}},
              {"type": "button", "props": {"title": "lock"}, "onTap": {"type": "setState", "path": "locked", "value": true}}
            ]}}""",
        )
        rule.setContent { SduiView(document) }
        // 開く印は飾りなので読み上げない。
        rule.onNodeWithText("▾", useUnmergedTree = true).assertDoesNotExist()
        rule.onNodeWithText("2026-11-21").performClick()
        rule.waitForIdle()
        val dialog = ShadowDialog.getLatestDialog() as DatePickerDialog
        assertTrue(dialog.isShowing)
        rule.onNodeWithText("lock").performClick()
        rule.waitForIdle()
        assertFalse(dialog.isShowing)
    }

    /** テーマで固定した見た目でダイアログを開き、ダイアログの Context の夜（uiMode）を返す。 */
    private fun dialogNight(appearance: SduiAppearance): Int {
        val document = SduiDocument.parse(
            """{"state": {"day": "2026-11-21"}, "body": {"type": "datePicker", "props": {"bind": "day"}}}""",
        )
        rule.setContent {
            SduiConfiguration(theme = SduiTheme(appearance = appearance)) { SduiView(document) }
        }
        // 開く印は飾りなので読み上げない。
        rule.onNodeWithText("▾", useUnmergedTree = true).assertDoesNotExist()
        rule.onNodeWithText("2026-11-21").performClick()
        rule.waitForIdle()
        val dialog = ShadowDialog.getLatestDialog() as DatePickerDialog
        assertTrue(dialog.isShowing)
        return dialog.context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
    }

    /** ダークに固定した画面では、端末がライトでもダイアログをダークで出す（iOS のシートが画面の見た目を引き継ぐのと同じ）。 */
    @Test
    @Config(qualifiers = "notnight")
    fun aDarkThemeOpensADarkDialogOnALightDevice() {
        assertEquals(Configuration.UI_MODE_NIGHT_YES, dialogNight(SduiAppearance.DARK))
    }

    /** ライトに固定した画面では、端末がダークでもダイアログをライトで出す。 */
    @Test
    @Config(qualifiers = "night")
    fun aLightThemeOpensALightDialogOnADarkDevice() {
        assertEquals(Configuration.UI_MODE_NIGHT_NO, dialogNight(SduiAppearance.LIGHT))
    }

    /** 固定していなければ端末の見た目のまま。 */
    @Test
    @Config(qualifiers = "night")
    fun theSystemAppearanceFollowsTheDevice() {
        assertEquals(Configuration.UI_MODE_NIGHT_YES, dialogNight(SduiAppearance.SYSTEM))
    }

    private fun day(millis: Long): String {
        val c = GregorianCalendar().apply { timeInMillis = millis }
        return "%04d-%02d-%02d".format(c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))
    }
}
