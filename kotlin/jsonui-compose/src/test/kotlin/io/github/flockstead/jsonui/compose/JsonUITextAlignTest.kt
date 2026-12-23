package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.style.JsonUITextAlign
import io.github.flockstead.jsonui.core.style.JsonUITextStyle
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `text` が文字より広い枠にあるとき、文字のかたまりを `textAlign` の向きに寄せる（仕様 12 節。#82）。
 * 文字の大きさはフォントで変わるので共有の表には入れず、置き場所（左端・中央・右端）だけを確かめる。
 * Robolectric の既定の描画では文字の幅が仮の小さな値になるので、折り返しはここでは確かめない（両実装の読み合わせで確かめた）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w480dp-h800dp-mdpi")
class JsonUITextAlignTest {
    @get:Rule
    val rule = createComposeRule()

    private fun bounds(textAlign: String?, text: String, direction: LayoutDirection = LayoutDirection.Ltr): Rect {
        val align = textAlign?.let { ""","textAlign": "$it"""" }.orEmpty()
        val document = JsonUIDocument.parse(
            """{"body": {"type": "column", "props": {"width": "fill"}, "children": [
                {"type": "text", "props": {"text": "$text", "width": "fill"$align}}
              ]}}""",
        )
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f), LocalLayoutDirection provides direction) {
                Box(Modifier.size(320.dp, 480.dp)) { JsonUIView(document) }
            }
        }
        return rule.onNodeWithText(text, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
    }

    @Test
    fun withoutTextAlignTheTextStaysAtTheStart() {
        val rect = bounds(null, "はい")
        assertEquals(0f, rect.left, 0.5f)
    }

    @Test
    fun centerPutsTheTextInTheMiddleOfAWideFrame() {
        val rect = bounds("center", "が❤️")
        assertEquals(160f, rect.center.x, 1f)
        assertEquals(0f, rect.top, 0.5f)
    }

    @Test
    fun endPutsTheTextAtTheEndOfAWideFrame() {
        val rect = bounds("end", "はい")
        assertEquals(320f, rect.right, 0.5f)
    }

    /** 右から左の画面では、end は左端（行どうしの揃えと同じく、画面の向きで決まる）。 */
    @Test
    fun endIsTheLeftEdgeInRightToLeftLayouts() {
        val rect = bounds("end", "はい", LayoutDirection.Rtl)
        assertEquals(0f, rect.left, 0.5f)
    }

    /**
     * 行どうしの揃えは画面の向きで決め、段落の中身の向きでは決めない（#92）。`TextAlign.Start` のままだと、
     * 左から右の画面に置いた右から左の段落（ヘブライ語）だけ、行が右に揃う。
     */
    @Test
    fun lineAlignmentFollowsTheLayoutDirectionNotTheParagraph() {
        val cases = listOf(
            Triple(null, LayoutDirection.Ltr, TextAlign.Left),
            Triple(JsonUITextAlign.START, LayoutDirection.Ltr, TextAlign.Left),
            Triple(JsonUITextAlign.CENTER, LayoutDirection.Ltr, TextAlign.Center),
            Triple(JsonUITextAlign.END, LayoutDirection.Ltr, TextAlign.Right),
            Triple(null, LayoutDirection.Rtl, TextAlign.Right),
            Triple(JsonUITextAlign.START, LayoutDirection.Rtl, TextAlign.Right),
            Triple(JsonUITextAlign.CENTER, LayoutDirection.Rtl, TextAlign.Center),
            Triple(JsonUITextAlign.END, LayoutDirection.Rtl, TextAlign.Left),
        )
        for ((align, direction, expected) in cases) {
            assertEquals("$align $direction", expected, align.lineAlign(direction))
        }
    }

    /**
     * 描く文字の見た目にも、画面の向きで決めた揃えが入る（段落の中身を見ない `Left` / `Right` なので、右から左の段落を
     * 左から右の画面に置いても行は左に揃う）。Robolectric の仮の文字の幅では折り返しを確かめられないので、見た目の値で確かめる。
     */
    @Test
    fun theTextStyleCarriesTheLayoutDirectionAlignment() {
        assertEquals(TextAlign.Left, JsonUITextStyle().compose(Color.Black, LayoutDirection.Ltr).textAlign)
        assertEquals(TextAlign.Right, JsonUITextStyle().compose(Color.Black, LayoutDirection.Rtl).textAlign)
        val end = JsonUITextStyle(textAlign = JsonUITextAlign.END)
        assertEquals(TextAlign.Right, end.compose(Color.Black, LayoutDirection.Ltr).textAlign)
    }

    /**
     * 描いた text・button・textField の行の揃えを、文字の配置の結果から読む。button は組み込みの既定が `center` なので
     * （仕様 15.2 節）、`start` を書いて画面の向きでの読み替えを確かめる。
     */
    private fun lineAligns(direction: LayoutDirection): List<TextAlign?> {
        val document = JsonUIDocument.parse(
            """{"state": {"q": "שלום"}, "body": {"type": "column", "children": [
                {"type": "text", "props": {"text": "שלום עולם"}},
                {"type": "button", "props": {"title": "אישור", "textAlign": "start"}},
                {"type": "textField", "props": {"bind": "q", "width": "fill"}}
              ]}}""",
        )
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f), LocalLayoutDirection provides direction) {
                Box(Modifier.size(320.dp, 480.dp)) { JsonUIView(document) }
            }
        }
        return listOf("שלום עולם", "אישור", "שלום").map { text ->
            val node = rule.onNodeWithText(text, useUnmergedTree = true).fetchSemanticsNode()
            val results = mutableListOf<TextLayoutResult>()
            node.config[SemanticsActions.GetTextLayoutResult].action?.invoke(results)
            results.singleOrNull()?.layoutInput?.style?.textAlign
        }
    }

    /** 左から右の画面に置いた右から左の段落も、行は画面の先頭（左）に揃う（#92）。 */
    @Test
    fun rightToLeftParagraphsInALeftToRightLayoutAlignToTheLeft() {
        assertEquals(List(3) { TextAlign.Left }, lineAligns(LayoutDirection.Ltr))
    }

    /** 右から左の画面では、行は右に揃う。 */
    @Test
    fun rightToLeftLayoutsAlignLinesToTheRight() {
        assertEquals(List(3) { TextAlign.Right }, lineAligns(LayoutDirection.Rtl))
    }

    /**
     * 空の textField のプレースホルダも、入力した文字と同じ幅で textAlign に揃う（iOS の UITextField と同じ。#96）。
     * 前はプレースホルダが中身の幅しか取らず、`end` でも先頭に出ていた。
     */
    @Test
    fun aPlaceholderFollowsTextAlign() {
        val document = JsonUIDocument.parse(
            """{"state": {"q": ""}, "body": {"type": "column", "props": {"width": "fill"}, "children": [
                {"type": "textField", "props": {"bind": "q", "placeholder": "検索❤️", "textAlign": "end", "width": "fill"}}
              ]}}""",
        )
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f)) {
                Box(Modifier.size(320.dp, 480.dp)) { JsonUIView(document) }
            }
        }
        val node = rule.onNodeWithText("検索❤️", useUnmergedTree = true).fetchSemanticsNode()
        assertEquals(0f, node.boundsInRoot.left, 0.5f)
        assertEquals(320f, node.boundsInRoot.right, 0.5f)
        // 揃えの値は前から Right だった（壊れていたのは幅）。欄の幅で右に寄っていることを、行の位置でも確かめる
        val results = mutableListOf<TextLayoutResult>()
        node.config[SemanticsActions.GetTextLayoutResult].action?.invoke(results)
        val layout = results.single()
        assertEquals(TextAlign.Right, layout.layoutInput.style.textAlign)
        assertEquals(320f, layout.getLineRight(0), 0.5f)
    }

    /** 文字を中央に寄せても、押せる範囲は枠全体のまま（右端の近くを押しても onTap が来る）。 */
    @Test
    fun aWideButtonIsPressableAcrossItsWholeFrame() {
        val document = JsonUIDocument.parse(
            """{"state": {"n": 0}, "body": {"type": "column", "props": {"width": "fill"}, "children": [
                {"type": "button", "props": {"title": "押す", "width": "fill", "textAlign": "center"},
                 "onTap": {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}},
                {"type": "text", "props": {"text": "回数 ${'$'}{state.n}"}}
              ]}}""",
        )
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f)) {
                Box(Modifier.size(320.dp, 480.dp)) { JsonUIView(document) }
            }
        }
        rule.onNodeWithText("押す").performTouchInput { click(Offset(right - 2f, centerY)) }
        rule.waitUntil(2_000) { rule.onAllNodes(hasText("回数 1")).fetchSemanticsNodes().isNotEmpty() }
    }
}
