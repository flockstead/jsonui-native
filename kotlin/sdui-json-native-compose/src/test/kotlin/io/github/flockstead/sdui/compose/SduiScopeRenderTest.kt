package io.github.flockstead.sdui.compose

import androidx.compose.ui.test.junit4.createComposeRule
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
import java.io.File

/**
 * 式を評価する場所ごとに読める値（共有の表 `schema/samples/scopes/render.json`）。コアの表は評価器に範囲を渡した後を確かめるので、
 * ここではレンダラが場所ごとに正しい範囲を渡していることを、画面を描いて確かめる。Swift の `SduiScopeRenderTests` と同じ表。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiScopeRenderTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun everyPlaceReadsItsScope() {
        val dir = checkNotNull(System.getProperty("sdui.samplesDir")) { "sdui.samplesDir is not set" }
        val table = JsonValue.parse(File(dir, "scopes/render.json").readText())
        val document = SduiDocument.parse(checkNotNull(table["document"]))
        val seen = mutableListOf<String>()
        val handler = SduiActionHandler { action ->
            if (action is SduiAction.Custom) seen += "${action.name} ${action.params.canonicalJson}"
            SduiActionResult.Handled()
        }
        // 取得を待つ間は描かれず、描き直しでは同じ値になるので、props は 1 回だけ数える。
        val probe: SduiComponentBuilder = { node ->
            val line = "props ${JsonValue.Object(node.props.values).canonicalJson}"
            if (line !in seen) seen += line
        }
        rule.setContent {
            SduiConfiguration(
                dataFetcher = { it },
                actionHandler = handler,
                components = SduiComponents(mapOf("probe" to probe)),
            ) { SduiView(document, env = table["env"] ?: JsonValue.Null) }
        }
        rule.waitForIdle()
        val expected = table["expect"]?.arrayValue.orEmpty().map { "${it["name"]?.stringValue} ${it["params"]?.canonicalJson}" }
        assertEquals(expected.sorted().joinToString("\n"), seen.sorted().joinToString("\n"))
    }
}
