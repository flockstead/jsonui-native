package io.github.flockstead.jsonui.compose

import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIActionHandler
import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.document.JsonUIAction
import io.github.flockstead.jsonui.core.document.JsonUIActionList
import io.github.flockstead.jsonui.core.document.JsonUIPresentation
import io.github.flockstead.jsonui.core.document.JsonUIStatePath
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * 入れ子の `JsonUIView` から送った `navigate` の `onResult`（仕様 1.5 節）: 捨てて開き、報告する。入れ子でない画面ではそのまま渡す。
 * Swift の `JsonUINestedScreenHandlerTests` と同じことを見る。
 */
class JsonUINestedResultTest {
    private val onResult = JsonUIActionList(listOf(JsonUIAction.SetState(JsonUIStatePath.Fixed(JsonPath.of("picked")), JsonValue.Str("\${result}"))))
    private val navigate = JsonUIAction.Navigate(JsonValue.Str("住所"), JsonValue.Str("が❤️"), JsonUIPresentation.Sheet(), onResult = onResult)
    private val received = mutableListOf<JsonUIAction>()
    private val issues = mutableListOf<JsonUIIssue>()
    private val handler = JsonUICurrentHandler().apply {
        current = JsonUIActionHandler { action ->
            received += action
            JsonUIActionResult.Handled()
        }
        report = { issues += it }
    }

    @Test
    fun nestedScreenDropsOnResultAndReports() {
        handler.nested = true
        assertEquals(JsonUIActionResult.Handled(), runBlocking { handler.handle(navigate) })
        assertEquals(listOf<JsonUIAction>(navigate.copy(onResult = JsonUIActionList.EMPTY)), received)
        assertEquals(listOf(JsonUIIssue(JsonUIIssue.Code.INVALID_ACTION, "onResult", NESTED_RESULT_MESSAGE)), issues)
        // onResult の無い navigate・ほかのアクションは、そのまま渡して報告しない。
        val plain = navigate.copy(onResult = JsonUIActionList.EMPTY)
        runBlocking { handler.handle(plain) }
        runBlocking { handler.handle(JsonUIAction.Back(JsonValue.Str("x"))) }
        assertEquals(listOf(plain, plain, JsonUIAction.Back(JsonValue.Str("x"))), received)
        assertEquals(1, issues.size)
    }

    @Test
    fun screenKeepsOnResult() {
        runBlocking { handler.handle(navigate) }
        assertEquals(listOf<JsonUIAction>(navigate), received)
        assertEquals(emptyList<JsonUIIssue>(), issues)
    }
}
