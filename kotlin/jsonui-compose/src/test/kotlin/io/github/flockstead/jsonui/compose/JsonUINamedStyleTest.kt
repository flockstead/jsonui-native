package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.clickable
import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.style.JsonUITheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 名前付きのスタイル（`props.style`・テーマの `defaults`。仕様 15.1 節）を描く前に重ねる。重ね方そのものはコアの表
 * （`theme/styles.json`）で確かめるので、ここではレンダラが重ねた `props` をコンポーネントに渡すことを見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUINamedStyleTest {
    @get:Rule
    val rule = createComposeRule()

    private val theme = JsonUITheme.parse(
        JsonValue.parse(
            """{"styles": {"save": {"background": "#00f"}, "danger": {"background": "#f00"}, "tag": {"opacity": 0.5}},
                "defaults": {"tag": "@style/tag"}}""",
        ),
        report = null,
    )

    /** 重ねた props の色を文字で出し、押すと onTap を実行する。 */
    private val swatch: JsonUIComponentBuilder = { node ->
        BasicText(node.props.color("background")?.toString() ?: "none", Modifier.clickable { node.fire("onTap") })
    }

    /** 式で選んだスタイルで描き、state が変わると選び直す。 */
    @Test
    fun aStyleChosenByAnExpressionIsAppliedAndFollowsTheState() {
        val issues = mutableListOf<JsonUIIssue>()
        val document = JsonUIDocument.parse(
            """{"state": {"danger": false}, "body": {"type": "swatch",
              "props": {"style": "${'$'}{state.danger ? '@style/danger' : '@style/save'}"},
              "onTap": {"type": "setState", "path": "danger", "value": true}}}""",
        )
        rule.setContent {
            JsonUIConfiguration(theme = theme, components = JsonUIComponents(mapOf("swatch" to swatch)), issueReporter = { issues += it }) {
                JsonUIView(document)
            }
        }
        rule.onNodeWithText("#0000FFFF").performClick()
        rule.onNodeWithText("#FF0000FF").assertExists()
        rule.onNodeWithText("#0000FFFF").assertDoesNotExist()
        rule.waitForIdle()
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    /** カスタムコンポーネントには type の既定と props.style を重ねた props を渡し、参照の `style` は渡さない。参照でない `style` は残す。 */
    @Test
    fun customComponentsGetTheExpandedProps() {
        val seen = mutableListOf<Map<String, JsonValue>>()
        val tag: JsonUIComponentBuilder = { node ->
            seen += node.props.values
            BasicText("tag")
        }
        val issues = mutableListOf<JsonUIIssue>()
        val document = JsonUIDocument.parse(
            """{"body": {"type": "column", "children": [
              {"type": "tag", "props": {"style": "@style/save"}},
              {"type": "tag", "props": {"style": "warning"}},
              {"type": "text", "props": {"text": "x", "style": "@style/missing"}}
            ]}}""",
        )
        rule.setContent {
            JsonUIConfiguration(theme = theme, components = JsonUIComponents(mapOf("tag" to tag)), issueReporter = { issues += it }) {
                JsonUIView(document)
            }
        }
        rule.waitForIdle()
        assertEquals(
            listOf(
                mapOf("opacity" to JsonValue.Number(0.5), "background" to JsonValue.Str("#00f")),
                mapOf("opacity" to JsonValue.Number(0.5), "style" to JsonValue.Str("warning")),
            ),
            seen.distinct(),
        )
        assertEquals(listOf("invalidProp@body.children.2.props.style"), issues.map { it.key })
    }
}
