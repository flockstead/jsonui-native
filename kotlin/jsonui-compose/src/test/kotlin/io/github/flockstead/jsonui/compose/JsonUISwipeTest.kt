package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 縦の `list` の行の `swipeActions`（仕様 14.1 節）。払うと行がずれて下のボタンが出て、押すとそのボタンの onTap だけが走る。
 * 開いている行を押すと閉じるだけで、行の onTap は走らない。右から左の言語では、同じ指の向きで反対の側が出る。
 * 読み上げでは行の操作の一覧から選べる。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUISwipeTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = JsonUIDocument.parse(
        """
        {"state": {"log": ""},
         "body": {"type": "column", "children": [
           {"type": "list", "props": {"items": [{"id": "a", "t": "行A 📩"}, {"id": "b", "t": "行B"}], "key": "id", "width": 320, "height": 300},
            "template": {"type": "row", "props": {"width": "fill", "padding": 12},
              "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'row;'}"},
              "swipeActions": {
                "leading": [{"label": "既読", "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'read ' + item.id + ';'}"}}],
                "trailing": [{"label": "削除", "role": "destructive",
                  "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'del ' + item.id + ';'}"}}]},
              "children": [{"type": "text", "props": {"text": "${'$'}{item.t}"}}]}},
           {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}
         ]}}
        """.trimIndent(),
    )

    /** 行 A のルート（押せる行の要素。読み上げの操作もここに載る）。払うと一緒にずれる。 */
    private fun row() = rule.onNode(hasText("行A 📩") and SemanticsMatcher.keyIsDefined(SemanticsActions.CustomActions))

    private fun textLeft() = rule.onNodeWithText("行A 📩", useUnmergedTree = true).getUnclippedBoundsInRoot().left.value

    @Test
    fun swipeRevealsTheTrailingButtonAndRunsOnlyItsOnTap() {
        rule.setContent { JsonUIView(document) }
        val left = textLeft()
        row().performTouchInput { swipeLeft() }
        rule.waitForIdle()
        // 左へ払うと、行がボタン 1 つの幅だけ左へずれて止まる（終わりの側の「削除」が出る）。
        assertEquals(left - 74f, textLeft(), 1f)
        // ずれた行の右に出たボタンを押すと、そのボタンの onTap だけが走り、行は閉じる。
        row().performTouchInput { click(Offset(width + 30.dp.toPx(), height / 2f)) }
        rule.waitForIdle()
        rule.onNodeWithText("log=del a;").assertExists()
        assertEquals(left, textLeft(), 1f)
    }

    @Test
    fun tappingAnOpenRowOnlyClosesIt() {
        rule.setContent { JsonUIView(document) }
        val left = textLeft()
        row().performTouchInput { swipeLeft() }
        rule.waitForIdle()
        row().performTouchInput { click(Offset(40f, height / 2f)) }
        rule.waitForIdle()
        rule.onNodeWithText("log=").assertExists()
        assertEquals(left, textLeft(), 1f)
    }

    @Test
    fun rightToLeftShowsTheLeadingButtonForTheSameFinger() {
        rule.setContent {
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) { JsonUIView(document) }
        }
        val left = textLeft()
        row().performTouchInput { swipeLeft() }
        rule.waitForIdle()
        // 右から左の言語では、左へ払うのは書き終わりの向き。始まりの側（右の端）から「既読」が出る。
        assertTrue(textLeft() < left)
        row().performTouchInput { click(Offset(width + 30.dp.toPx(), height / 2f)) }
        rule.waitForIdle()
        rule.onNodeWithText("log=read a;").assertExists()
    }

    @Test
    fun accessibilityActionsListTheButtons() {
        rule.setContent { JsonUIView(document) }
        val actions = row().fetchSemanticsNode().config[SemanticsActions.CustomActions]
        assertEquals(listOf("既読", "削除"), actions.map { it.label })
        rule.runOnIdle { actions[1].action() }
        rule.waitForIdle()
        rule.onNodeWithText("log=del a;").assertExists()
    }

    /** 見出しが `env` を読む行は、アプリが `env` のそのキーを変えると、画面全体を描き直さなくても新しい見出しになる（仕様 2.2 節）。 */
    @Test
    fun labelsFollowEnvChanges() {
        val doc = JsonUIDocument.parse(
            """
            {"body": {"type": "list", "props": {"items": [{"id": "a"}], "key": "id", "width": 320, "height": 200},
              "template": {"type": "row", "props": {"width": "fill", "padding": 12},
                "swipeActions": {"trailing": [{"label": "${'$'}{env.label}", "onTap": {"type": "setState", "path": "x", "value": 1}}]},
                "children": [{"type": "text", "props": {"text": "行A 📩"}}]}}}
            """.trimIndent(),
        )
        var env by mutableStateOf<JsonValue>(JsonValue.Object(mapOf("label" to JsonValue.Str("削除"))))
        rule.setContent { JsonUIView(doc, env = env) }
        assertEquals(listOf("削除"), row().fetchSemanticsNode().config[SemanticsActions.CustomActions].map { it.label })
        rule.runOnIdle { env = JsonValue.Object(mapOf("label" to JsonValue.Str("ごみ箱へ 🗑️"))) }
        rule.waitForIdle()
        assertEquals(listOf("ごみ箱へ 🗑️"), row().fetchSemanticsNode().config[SemanticsActions.CustomActions].map { it.label })
    }
}
