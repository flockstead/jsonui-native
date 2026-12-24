package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `firstFit`（仕様 13 節）が描かなかった子は、出たことにならない（`onAppear`・`data` の取得・読み上げ・締め切り）。
 * どれを描くかは共有の表 `schema/samples/layout/frames.json`。Swift の `SduiFirstFitTests` と同じ画面。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiFirstFitTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = SduiDocument.parse(
        JsonValue.parse(
            """
            {"body":{"type":"firstFit","children":[
              ${candidate("wide", 200)},
              ${candidate("narrow", 100)},
              ${candidate("last", 40)}]}}
            """,
        ),
    )

    private fun candidate(name: String, width: Int) = """
        {"type":"column","props":{"width":$width},
         "data":{"$name":{"request":{"name":"$name"}}},
         "onAppear":[{"type":"custom","name":"appear:$name"}],
         "onDisappear":[{"type":"custom","name":"disappear:$name"}],
         "children":[{"type":"text","props":{"text":"$name"},
           "expiresAt":1,"onExpire":[{"type":"custom","name":"expire:$name"}]}]}
    """

    @Test
    fun onlyTheOneDrawnAppears() {
        assertEquals(emptyList<Any>(), document.issues)
        val log = mutableListOf<String>()
        var width by mutableStateOf(150)
        val handler = SduiActionHandler { action ->
            if (action is SduiAction.Custom) log += action.name
            SduiActionResult.Handled()
        }
        rule.setContent {
            SduiConfiguration(
                dataFetcher = { request ->
                    log += "fetch:${request["name"]?.stringValue}"
                    request
                },
                actionHandler = handler,
            ) { Box(Modifier.width(width.dp)) { SduiView(document) } }
        }
        rule.waitForIdle()
        assertEquals(listOf("appear:narrow", "expire:narrow", "fetch:narrow"), log.sorted())
        rule.onAllNodesWithText("narrow").assertCountEquals(1)
        rule.onAllNodesWithText("wide").assertCountEquals(0)
        rule.onAllNodesWithText("last").assertCountEquals(0)

        // 広くなったら、入るようになった前の子に替わる。
        log.clear()
        width = 250
        rule.waitForIdle()
        assertEquals(listOf("appear:wide", "disappear:narrow", "expire:wide", "fetch:wide"), log.sorted())
        rule.onAllNodesWithText("wide").assertCountEquals(1)
        rule.onAllNodesWithText("narrow").assertCountEquals(0)
    }

    @Test
    fun imagesOfTheOnesNotDrawnAreNotRequested() {
        val urls = mutableListOf<String>()
        val screen = SduiDocument.parse(
            JsonValue.parse(
                """
                {"body":{"type":"firstFit","children":[
                  {"type":"image","props":{"url":"https://example.com/wide.png","width":200,"height":10}},
                  {"type":"image","props":{"url":"https://example.com/narrow.png","width":100,"height":10}},
                  {"type":"image","props":{"url":"https://example.com/last.png","width":10,"height":10}}]}}
                """,
            ),
        )
        rule.setContent {
            SduiConfiguration(imageProvider = { image -> image.url?.let { urls += it } }) {
                Box(Modifier.width(150.dp)) { SduiView(screen) }
            }
        }
        rule.waitForIdle()
        assertEquals(setOf("https://example.com/narrow.png"), urls.toSet())
    }
}
