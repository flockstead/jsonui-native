package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Density
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** `button` 以外のノードの `onTap`（仕様 13 節）。text・image・icon・column・row・stack は枠全体が押せる。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUITapTest {
    @get:Rule
    val rule = createComposeRule()

    /** 押した場所の onTap だけが走る（text 単体、row の中の文字を押すと row の onTap、日本語・絵文字の文字）。 */
    @Test
    fun textRowAndStackRunTheirOnTap() {
        val document = JsonUIDocument.parse(
            """
            {"state": {"n": 0, "last": ""},
             "body": {"type": "column", "children": [
               {"type": "text", "props": {"text": "‹ ホーム"},
                "onTap": [{"type": "setState", "path": "last", "value": "text"}, {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}]},
               {"type": "row", "props": {"padding": 8},
                "onTap": {"type": "setState", "path": "last", "value": "row"},
                "children": [{"type": "text", "props": {"text": "カフェラテ ☕️"}}]},
               {"type": "stack", "onTap": {"type": "setState", "path": "last", "value": "stack"},
                "children": [{"type": "text", "props": {"text": "が"}}]},
               {"type": "text", "props": {"text": "${'$'}{state.last}:${'$'}{state.n}"}}
             ]}}
            """.trimIndent(),
        )
        rule.setContent { JsonUIView(document) }
        rule.onNodeWithText(":0").assertExists()
        rule.onNodeWithText("‹ ホーム").performClick()
        rule.onNodeWithText("text:1").assertExists()
        rule.onNodeWithText("カフェラテ ☕️").performClick()
        rule.onNodeWithText("row:1").assertExists()
        rule.onNodeWithText("が").performClick()
        rule.onNodeWithText("stack:1").assertExists()
    }

    /** 入れ子の両方に onTap があれば、押した場所にいちばん近い内側だけが走る（外側は走らない）。 */
    @Test
    fun theInnermostOnTapWins() {
        val document = JsonUIDocument.parse(
            """
            {"state": {"log": ""},
             "body": {"type": "column", "children": [
               {"type": "row", "props": {"padding": 8},
                "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'outer;'}"},
                "children": [{"type": "text", "props": {"text": "内側"},
                  "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'inner;'}"}}]},
               {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}
             ]}}
            """.trimIndent(),
        )
        rule.setContent { JsonUIView(document) }
        rule.onNodeWithText("内側").performClick()
        rule.onNodeWithText("log=inner;").assertExists()
    }

    /** icon の onTap も走る（設定・共有などのアイコンのボタン）。 */
    @Test
    fun iconRunsItsOnTap() {
        val document = JsonUIDocument.parse(
            """
            {"state": {"n": 0},
             "body": {"type": "column", "children": [
               {"type": "icon", "props": {"name": "settings", "alt": "設定"},
                "onTap": {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}},
               {"type": "text", "props": {"text": "n=${'$'}{state.n}"}}
             ]}}
            """.trimIndent(),
        )
        rule.setContent { JsonUIView(document) }
        rule.onNodeWithContentDescription("設定").performClick()
        rule.onNodeWithText("n=1").assertExists()
    }

    /**
     * `stack` で上に重ねた描いたもの（塗りのある帯・文字）を押しても、下に重なった兄弟の onTap は走らない（SwiftUI と同じ）。
     * 帯の外の、下の兄弟だけがある所を押せば走る。
     */
    @Test
    fun drawnOverlayInStackBlocksTapsToSiblingsBelow() {
        val document = JsonUIDocument.parse(
            """
            {"state": {"log": ""},
             "body": {"type": "column", "children": [
               {"type": "stack", "props": {"width": 300, "height": 300, "alignment": "top"}, "children": [
                 {"type": "column", "props": {"width": "fill", "height": "fill", "alignment": "center"},
                  "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'below;'}"},
                  "children": [{"type": "spacer"}, {"type": "text", "props": {"text": "下の詳細"}}]},
                 {"type": "column", "props": {"width": "fill", "background": "#00000066", "padding": 8}, "children": [
                   {"type": "text", "props": {"text": "よぞら"}}]}
               ]},
               {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}
             ]}}
            """.trimIndent(),
        )
        rule.setContent { JsonUIView(document) }
        rule.onNodeWithText("よぞら").performClick()
        rule.onNodeWithText("log=").assertExists()
        rule.onNodeWithText("下の詳細").performClick()
        rule.onNodeWithText("log=below;").assertExists()
    }

    /**
     * 枠が文字より広い text（`width: fill` の短い文字）は、文字の無い所でも枠全体で止め、下に重なった兄弟の onTap を走らせない
     * （iOS も同じ。仕様 13 節）。performClick は枠の中央を押すので、文字の右の空いた所を押す。
     */
    @Test
    fun wideTextFrameBlocksTapsInItsEmptyArea() {
        val document = JsonUIDocument.parse(
            """
            {"state": {"log": ""},
             "body": {"type": "column", "children": [
               {"type": "stack", "props": {"width": 300, "height": 300}, "children": [
                 {"type": "column", "props": {"width": "fill", "height": "fill"},
                  "onTap": {"type": "setState", "path": "log", "value": "below"}, "children": []},
                 {"type": "text", "props": {"text": "短い", "width": "fill", "padding": 16}}
               ]},
               {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}
             ]}}
            """.trimIndent(),
        )
        rule.setContent { JsonUIView(document) }
        rule.onNodeWithText("短い").performClick()
        rule.onNodeWithText("log=").assertExists()
    }

    /** onTap の無い text は押せる場所にしない（クリックの操作を持たない）。 */
    @Test
    fun textWithoutOnTapIsNotClickable() {
        val document = JsonUIDocument.parse("""{"body": {"type": "text", "props": {"text": "ただの文字"}}}""")
        rule.setContent { JsonUIView(document) }
        val node = rule.onNodeWithText("ただの文字").fetchSemanticsNode()
        assertEquals(false, node.config.contains(androidx.compose.ui.semantics.SemanticsActions.OnClick))
    }

    /**
     * `stack` で上に重ねた [code]（`qrCode`・`barcode`・`table` の描いたもの）を押しても、下に重なった兄弟の onTap は走らない（image と同じ。
     * 仕様 13 節）。絵の外の、下の兄弟だけがある所を押せば走る。
     */
    private fun assertCodeBlocksTapsBelow(code: String) {
        val document = JsonUIDocument.parse(
            """
            {"state": {"log": ""},
             "body": {"type": "column", "children": [
               {"type": "stack", "props": {"width": 300, "height": 300}, "children": [
                 {"type": "column", "props": {"width": "fill", "height": "fill"},
                  "onTap": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'below;'}"}, "children": []},
                 $code
               ]},
               {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}
             ]}}
            """.trimIndent(),
        )
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f)) { JsonUIView(document) }
        }
        rule.waitForIdle()
        // 絵の上（左上の 100×100 の中）を押しても、下の兄弟は走らない。
        rule.onRoot().performTouchInput { click(Offset(50f, 50f)) }
        rule.onNodeWithText("log=").assertExists()
        // 絵の外を押せば走る。
        rule.onRoot().performTouchInput { click(Offset(200f, 200f)) }
        rule.onNodeWithText("log=below;").assertExists()
    }

    @Test
    fun qrCodeInStackBlocksTapsToSiblingsBelow() {
        assertCodeBlocksTapsBelow("""{"type": "qrCode", "props": {"value": "https://example.com", "width": 100, "height": 100}}""")
    }

    @Test
    fun barcodeInStackBlocksTapsToSiblingsBelow() {
        assertCodeBlocksTapsBelow("""{"type": "barcode", "props": {"value": "MEMBER-0042", "width": 100, "height": 100}}""")
    }

    @Test
    fun tableInStackBlocksTapsToSiblingsBelow() {
        assertCodeBlocksTapsBelow("""{"type": "table", "props": {"columns": ["A"], "rows": [["1"]], "width": 100, "height": 100}}""")
    }

    @Test
    fun chartInStackBlocksTapsToSiblingsBelow() {
        assertCodeBlocksTapsBelow("""{"type": "chart", "props": {"items": [{"v": 1}], "series": [{"value": "v"}], "width": 100, "height": 100}}""")
    }
}
