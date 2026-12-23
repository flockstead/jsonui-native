package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 縦の `scroll` の中の `column` に置いた、高さを書かない `list`・`grid` は、中身の大きさを取る（仕様 14.1 節。#677・#755）。
 * 横の `list` は項目の高さ、縦の `grid` は全部の行を並べた高さ。残りを分け合う（weight）と、上限の無い向きでは高さ 0 になって消える。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class JsonUIListInScrollTest {
    @get:Rule
    val rule = createComposeRule()

    private fun render(collection: String) {
        val document = JsonUIDocument.parse(
            """{"state":{"items":[{"id":"a","name":"棚 1"},{"id":"b","name":"棚 2"},{"id":"c","name":"棚 3"},{"id":"d","name":"棚 4"}]},
              "body":{"type":"scroll","props":{"width":"fill","height":"fill"},"children":[
                {"type":"column","props":{"width":"fill","spacing":8},"children":[
                  {"type":"probe","props":{"text":"上","height":20}},
                  $collection,
                  {"type":"probe","props":{"text":"下","height":20}}
                ]}
              ]}}""",
        )
        // 部品の枠いっぱいの箱に、文字を目印（testTag）として付ける（文字の意味づけの枠は文字の行の高さになるので使わない）。
        val probe: JsonUIComponentBuilder = { node -> Box(Modifier.fillMaxSize().testTag(node.props.string("text") ?: "")) }
        rule.setContent {
            JsonUIConfiguration(components = JsonUIComponents(mapOf("probe" to probe))) {
                Box(Modifier.size(320.dp, 600.dp)) { JsonUIView(document, Modifier.fillMaxSize()) }
            }
        }
        rule.waitForIdle()
    }

    private fun template(): String = """{"type":"probe","props":{"text":"${'$'}{item.name}","width":100,"height":50}}"""

    @Test
    fun horizontalListTakesTheItemHeight() {
        render("""{"type":"list","props":{"items":"${'$'}{state.items}","key":"id","axis":"horizontal","spacing":8,"width":"fill"},"template":${template()}}""")
        val item = rule.onNodeWithTag("棚 1").getBoundsInRoot()
        assertEquals(28f, item.top.value, 0.5f)
        assertEquals(50f, (item.bottom - item.top).value, 0.5f)
        // 下の子は、項目の高さのすぐ下に来る（上 20 + 間 8 + 項目 50 + 間 8）。
        assertEquals(86f, rule.onNodeWithTag("下").getBoundsInRoot().top.value, 0.5f)
    }

    @Test
    fun verticalGridDrawsEveryRow() {
        render("""{"type":"grid","props":{"items":"${'$'}{state.items}","key":"id","columns":2,"spacing":8,"width":"fill"},"template":${template()}}""")
        // 2 行目の項目は、1 行目（50）と間 8 の下に来る。
        assertEquals(28f + 58f, rule.onNodeWithTag("棚 4").getBoundsInRoot().top.value, 0.5f)
        // 2 行（50 + 間 8 + 50）を並べた下に、下の子が来る。
        val below = rule.onNodeWithTag("下").getBoundsInRoot().top.value
        assertTrue("下の子の位置 $below", below >= 20f + 8f + 108f - 0.5f)
    }
}
