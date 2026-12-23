package io.github.flockstead.jsonui.compose

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `table` の `onRowTap`（仕様 13 節「表」）。押した行の `item`（JSON に書いた行）と `index`（`rows` の中の番号）で実行する。
 * 見出しで並べ替える（`sortable`・`bind`）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUITableViewTest {
    @get:Rule
    val rule = createComposeRule()

    /** 読めない行（3）を挟む。index は飛ばした行を詰めない。見出しの行は押せない。 */
    private val document = JsonUIDocument.parse(
        """
        {"state": {"hit": ""},
         "body": {"type": "column", "children": [
           {"type": "table", "props": {"columns": [{"title": "サイズ", "key": "size"}, {"title": "印", "key": "mark"}],
             "rows": [{"size": "S"}, 3, {"size": "🍎"}, {"size": "L", "mark": {"text": "✓", "alt": "あり"}}]},
            "onRowTap": {"type": "setState", "path": "hit", "value": "${'$'}{item.size}:${'$'}{index}"}},
           {"type": "text", "props": {"text": "hit=${'$'}{state.hit}"}}
         ]}}
        """.trimIndent(),
    )

    @Test
    fun aDataRowRunsOnRowTapWithItsItemAndIndex() {
        rule.setContent { JsonUIView(document) }
        rule.onNodeWithText("hit=").assertExists()
        rule.onNodeWithText("🍎").performClick()
        rule.onNodeWithText("hit=🍎:2").assertExists()
        rule.onNodeWithText("S").performClick()
        rule.onNodeWithText("hit=S:0").assertExists()
    }

    /** alt のセルも押せる（alt だけを読ませても、押す操作は残る）。 */
    @Test
    fun aCellWithAltIsStillTappable() {
        rule.setContent { JsonUIView(document) }
        rule.onNodeWithContentDescription("あり").assertHasClickAction().performClick()
        rule.onNodeWithText("hit=L:3").assertExists()
    }

    @Test
    fun theHeaderRowIsNotTappable() {
        rule.setContent { JsonUIView(document) }
        rule.onNodeWithText("サイズ").assertHasNoClickAction()
    }

    /** list の項目の中の表では、onRowTap の item・index が外の項目の item・index を隠す。 */
    @Test
    fun theTappedRowShadowsTheOuterItem() {
        val nested = JsonUIDocument.parse(
            """
            {"state": {"hit": ""},
             "body": {"type": "column", "children": [
               {"type": "list", "props": {"items": [{"size": "外"}], "height": 200}, "template":
                 {"type": "table", "props": {"columns": [{"title": "サイズ", "key": "size"}], "rows": [{"size": "中"}]},
                  "onRowTap": {"type": "setState", "path": "hit", "value": "${'$'}{item.size}:${'$'}{index}"}}},
               {"type": "text", "props": {"text": "hit=${'$'}{state.hit}"}}
             ]}}
            """.trimIndent(),
        )
        rule.setContent { JsonUIView(nested) }
        rule.onNodeWithText("中").performClick()
        rule.onNodeWithText("hit=中:0").assertExists()
    }

    private val sortable = JsonUIDocument.parse(
        """
        {"state": {"sort": null, "hit": "", "changed": 0},
         "body": {"type": "column", "children": [
           {"type": "table", "props": {"bind": "sort",
             "columns": [{"title": "価格", "key": "p", "sortable": true}, {"title": "名前", "key": "n"}],
             "rows": [{"p": 300, "n": "c"}, {"p": 100, "n": "a"}, {"p": 200, "n": "b"}]},
            "onChange": {"type": "setState", "path": "changed", "value": "${'$'}{state.changed + 1}"},
            "onRowTap": {"type": "setState", "path": "hit", "value": "${'$'}{item.n}:${'$'}{index}"}},
           {"type": "text", "props": {"text": "sort=${'$'}{state.sort.column}:${'$'}{state.sort.descending} changed=${'$'}{state.changed}"}},
           {"type": "text", "props": {"text": "hit=${'$'}{state.hit}"}}
         ]}}
        """.trimIndent(),
    )

    private fun order(): List<String> =
        listOf("a", "b", "c").sortedBy { rule.onNodeWithText(it).getUnclippedBoundsInRoot().top.value }

    /** 並べ替えられる見出しを押すと bind に {column, descending} を書いて onChange。もう一度押すと向きを裏返す。 */
    @Test
    fun aSortableHeaderSortsTheRowsAndFlipsTheDirection() {
        rule.setContent { JsonUIView(sortable) }
        assertEquals(listOf("c", "a", "b"), order())
        rule.onNodeWithText("価格").assertHasClickAction().assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.Selected)).performClick()
        rule.onNodeWithText("sort=0:false changed=1").assertExists()
        assertEquals(listOf("a", "b", "c"), order())
        rule.onNodeWithText("価格").assertIsSelected().performClick()
        rule.onNodeWithText("sort=0:true changed=2").assertExists()
        assertEquals(listOf("c", "b", "a"), order())
        // onRowTap の index は書いた位置のまま。
        rule.onNodeWithText("a").performClick()
        rule.onNodeWithText("hit=a:1").assertExists()
    }

    /** sortable でない列の見出しは押せない。 */
    @Test
    fun aColumnThatIsNotSortableHasNoClickAction() {
        rule.setContent { JsonUIView(sortable) }
        rule.onNodeWithText("名前").assertHasNoClickAction()
    }

    /** bind の無い表では、sortable の見出しも押せない。 */
    @Test
    fun aSortableHeaderWithoutBindHasNoClickAction() {
        val unbound = JsonUIDocument.parse(
            """{"body": {"type": "table", "props": {"columns": [{"title": "価格", "key": "p", "sortable": true}], "rows": [{"p": 1}]}}}""",
        )
        rule.setContent { JsonUIView(unbound) }
        rule.onNodeWithText("価格").assertHasNoClickAction()
    }
}
