package io.github.flockstead.sdui.compose

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiPresentation
import io.github.flockstead.sdui.core.document.SduiStatePath
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * 入れ子の `SduiView` から送った `navigate` の `onResult`（仕様 1.5 節）: 捨てて開き、報告する。入れ子でない画面ではそのまま渡す。
 * Swift の `SduiNestedScreenHandlerTests` と同じことを見る。
 */
class SduiNestedResultTest {
    private val onResult = SduiActionList(listOf(SduiAction.SetState(SduiStatePath.Fixed(JsonPath.of("picked")), JsonValue.Str("\${result}"))))
    private val navigate = SduiAction.Navigate(JsonValue.Str("住所"), JsonValue.Str("が❤️"), SduiPresentation.Sheet(), onResult = onResult)
    private val received = mutableListOf<SduiAction>()
    private val issues = mutableListOf<SduiIssue>()
    private val handler = SduiCurrentHandler().apply {
        current = SduiActionHandler { action ->
            received += action
            SduiActionResult.Handled()
        }
        report = { issues += it }
    }

    @Test
    fun nestedScreenDropsOnResultAndReports() {
        handler.nested = true
        assertEquals(SduiActionResult.Handled(), runBlocking { handler.handle(navigate) })
        assertEquals(listOf<SduiAction>(navigate.copy(onResult = SduiActionList.EMPTY)), received)
        assertEquals(listOf(SduiIssue(SduiIssue.Code.INVALID_ACTION, "onResult", NESTED_RESULT_MESSAGE)), issues)
        // onResult の無い navigate・ほかのアクションは、そのまま渡して報告しない。
        val plain = navigate.copy(onResult = SduiActionList.EMPTY)
        runBlocking { handler.handle(plain) }
        runBlocking { handler.handle(SduiAction.Back(JsonValue.Str("x"))) }
        assertEquals(listOf(plain, plain, SduiAction.Back(JsonValue.Str("x"))), received)
        assertEquals(1, issues.size)
    }

    @Test
    fun screenKeepsOnResult() {
        runBlocking { handler.handle(navigate) }
        assertEquals(listOf<SduiAction>(navigate), received)
        assertEquals(emptyList<SduiIssue>(), issues)
    }
}
