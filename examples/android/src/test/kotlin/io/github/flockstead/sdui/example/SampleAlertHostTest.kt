package io.github.flockstead.sdui.example

import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiAlertButton
import io.github.flockstead.sdui.core.document.SduiAlertStyle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 見本アプリの `alert`（[SampleAlertHost]）が、Material 3 のダイアログ・シートで出て、押したボタンの番号を返すか（#766）。
 * iOS は OS の alert を使うので対応するテストは無い。
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w360dp-h800dp-port-hdpi")
class SampleAlertHostTest {
    @get:Rule
    val rule = createComposeRule()

    private val buttons = listOf(
        SduiAlertButton(JsonValue.Str("やめる"), SduiAlertButton.Role.CANCEL),
        SduiAlertButton(JsonValue.Str("削除する"), SduiAlertButton.Role.DESTRUCTIVE),
    )

    private fun pressIn(style: SduiAlertStyle, label: String): SduiActionResult? {
        val host = SampleAlertHost()
        rule.setContent { MaterialTheme { host.Content() } }
        val scope = CoroutineScope(Dispatchers.Main)
        try {
            val result = scope.async { host.show(SduiAction.Alert(JsonValue.Str("カートから削除しますか"), JsonValue.Null, buttons, style)) }
            rule.waitForIdle()
            rule.onNodeWithText("カートから削除しますか").assertExists()
            rule.onNodeWithText(label).performClick()
            // 押したあとの再開はメインの Looper で走るので、毎回 idle にしてから見る（.claude/rules/ui-tests.md）。
            repeat(50) {
                rule.waitForIdle()
                if (result.isCompleted) return runBlocking { result.await() }
            }
            return null
        } finally {
            scope.cancel()
        }
    }

    @Test
    fun dialogReturnsPressedButtonIndex() {
        assertEquals(SduiActionResult.Handled(JsonValue.Number(1.0)), pressIn(SduiAlertStyle.ALERT, "削除する"))
    }

    @Test
    fun dialogReturnsCancelIndex() {
        assertEquals(SduiActionResult.Handled(JsonValue.Number(0.0)), pressIn(SduiAlertStyle.ALERT, "やめる"))
    }

    @Test
    fun actionSheetReturnsPressedButtonIndex() {
        assertEquals(SduiActionResult.Handled(JsonValue.Number(1.0)), pressIn(SduiAlertStyle.ACTION_SHEET, "削除する"))
    }
}
