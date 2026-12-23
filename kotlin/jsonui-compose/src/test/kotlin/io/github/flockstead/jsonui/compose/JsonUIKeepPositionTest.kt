package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `onStartReached` で前に項目を足しても、見ている項目の位置を保つ（仕様 14.1 節。SwiftUI は `JsonUIKeepPosition` で同じにする）。
 * Compose の Lazy の並びは見えている先頭の項目をキーで覚えるので、ここではその振る舞いを契約として確かめる。
 *
 * 枠は 320×300。上端から list を置き、その下にボタン「先頭へ」（動きなしの `scrollTo`）と、読み足したかの文字を置く。項目の高さは 60。
 * `onStartReached` は 1 回だけ、`id` が -10〜-1 の 10 項目を前に足す。
 * 頭（`header`、高さ 40）があるときも、頭の次に見えていた項目の位置を保つ（頭は上の枠の外へ出る。SwiftUI と同じ。#761）。
 * `grid`（3 列）でも同じ（#807）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class JsonUIKeepPositionTest {
    @get:Rule
    val rule = createComposeRule()

    private val issues = mutableListOf<JsonUIIssue>()

    private fun render(anchor: String, header: Boolean = false, columns: Int? = null) {
        val head = if (header) """"header":{"type":"text","props":{"text":"頭","height":40,"width":60}},""" else ""
        val items = (0 until 20).joinToString(",") { """{"id":$it}""" }
        val older = (-10..-1).joinToString(",") { """{"id":$it}""" }
        val type = if (columns == null) "list" else "grid"
        val layout = if (columns == null) """"anchor":"$anchor",""" else """"columns":$columns,"""
        val document = JsonUIDocument.parse(
            """{"state":{"items":[$items],"older":[$older],"loaded":false},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
                {"type":"$type","id":"list","props":{"items":"${'$'}{state.items}","key":"id",$layout"width":"fill","height":"fill"},
                 "onStartReached":[{"type":"if","condition":"${'$'}{!state.loaded}","then":[
                    {"type":"setState","path":"items","value":"${'$'}{concat(state.older, state.items)}"},
                    {"type":"setState","path":"loaded","value":true}
                 ]}],
                 $head"template":{"type":"text","props":{"text":"項目 ${'$'}{item.id}","height":60,"width":60}}},
                {"type":"button","props":{"title":"先頭へ"},"onTap":[{"type":"scrollTo","target":"list","to":"top","animated":false}]},
                {"type":"text","props":{"text":"${'$'}{state.loaded ? '読んだ' : 'まだ'}"}}
            ]}}""",
        )
        rule.setContent {
            JsonUIConfiguration(issueReporter = { issues += it }) {
                Box(Modifier.size(320.dp, 300.dp)) { JsonUIView(document, Modifier.fillMaxSize()) }
            }
        }
        rule.waitForIdle()
    }

    private fun top(text: String): Float = rule.onNodeWithText(text).getUnclippedBoundsInRoot().top.value

    private fun shown(text: String): Boolean = rule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    @Test
    fun prependingWhileTheFirstItemsShowKeepsThem() {
        render("top")
        // 先頭の項目が見えて onStartReached が前に 10 項目を足したが、項目 0 は list の上端のまま。
        assertTrue(shown("読んだ"))
        assertFalse(shown("項目 -1"))
        assertEquals(0f, top("項目 0"), 1f)
        assertTrue(issues.isEmpty())
    }

    @Test
    fun prependingAfterScrollingUpInABottomAnchoredListKeepsThePosition() {
        render("bottom")
        assertFalse(shown("項目 0"))
        assertTrue(shown("まだ"))
        rule.onNodeWithText("先頭へ").performClick()
        rule.waitForIdle()
        // 先頭へ動いて onStartReached が前に足した。見ていた項目 0 は上端のまま、足した項目は上の枠の外。
        assertTrue(shown("読んだ"))
        assertTrue(shown("項目 0"))
        assertFalse(shown("項目 -1"))
        assertEquals(0f, top("項目 0"), 1f)
        assertTrue(issues.isEmpty())
    }

    @Test
    fun prependingWhileTheHeaderShowsKeepsTheItemBelowIt() {
        render("top", header = true)
        // 頭と項目 0 が見えて、前に 10 項目を足した。項目 0 は頭の下の位置（40）のまま、頭と足した項目は上へ押し出される。
        assertTrue(shown("読んだ"))
        assertEquals(40f, top("項目 0"), 1f)
        assertTrue(top("項目 -1") < 0f)
        assertFalse(shown("頭"))
        assertTrue(issues.isEmpty())
    }

    @Test
    fun prependingAfterScrollingUpToTheHeaderInABottomAnchoredListKeepsThePosition() {
        render("bottom", header = true)
        assertTrue(shown("まだ"))
        rule.onNodeWithText("先頭へ").performClick()
        rule.waitForIdle()
        // 先頭（頭）へ動いて、前に足した。見ていた項目 0 は頭の下の位置のまま。
        assertTrue(shown("読んだ"))
        assertEquals(40f, top("項目 0"), 1f)
        assertFalse(shown("頭"))
        assertTrue(issues.isEmpty())
    }

    @Test
    fun prependingAtTheTopOfAGridKeepsTheFirstItem() {
        render("top", columns = 3)
        // 頭が無いので JsonUIKeepUnderHead は呼ばれない。Compose の Lazy grid 自身がキーで保つ振る舞いと列の割り付けを固定する。
        // 3 列の grid の前に 10 項目を足した（列の数の倍数でない）。項目 0 の行は上端のまま、項目 0 は 2 列目に移り、
        // 同じ行の 1 列目に足した項目 -1 が並ぶ（SwiftUI の LazyVGrid と同じ割り付け）。
        assertTrue(shown("読んだ"))
        assertEquals(0f, top("項目 0"), 1f)
        assertEquals(top("項目 0"), top("項目 -1"), 1f)
        assertFalse(shown("項目 -2"))
        assertTrue(issues.isEmpty())
    }

    @Test
    fun prependingWhileTheGridHeaderShowsKeepsTheItemBelowIt() {
        render("top", header = true, columns = 3)
        // 頭と項目 0 の行が見えて、前に 10 項目を足した。項目 0 は頭の下の位置（40）のまま、頭は上へ押し出される（#807）。
        assertTrue(shown("読んだ"))
        assertEquals(40f, top("項目 0"), 1f)
        assertEquals(top("項目 0"), top("項目 -1"), 1f)
        assertTrue(top("項目 -2") < 40f)
        assertFalse(shown("頭"))
        assertTrue(issues.isEmpty())
    }
}
