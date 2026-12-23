package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `onStartReached` の無い Lazy の並びが先頭にいる間に、前へ項目が入ったら先頭に留める（仕様 14.1 節。#1555。SwiftUI と同じ）。
 * 先頭にいないときは、今までどおり見ていた項目を追う（Compose の Lazy の並びの振る舞い）。
 *
 * 枠は 320×300。上に並び、下にボタン「前に足す」（`id` 100 の項目を先頭に足す）と「奥へ」（項目 5 へ動きなしの `scrollTo`）。
 * 項目は 60×60。横の list、縦の list、3 列の grid で確かめる。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class JsonUIKeepAtStartTest {
    @get:Rule
    val rule = createComposeRule()

    private val issues = mutableListOf<JsonUIIssue>()

    private fun render(type: String, axis: String? = null) {
        val items = (0 until 20).joinToString(",") { """{"id":$it}""" }
        val layout = when {
            type == "grid" -> """"columns":3,"""
            axis != null -> """"axis":"$axis","""
            else -> ""
        }
        val size = if (axis == "horizontal") """"width":"fill","height":60""" else """"width":"fill","height":200"""
        val document = JsonUIDocument.parse(
            """{"state":{"items":[$items],"front":[{"id":100}]},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
                {"type":"$type","id":"list","props":{"items":"${'$'}{state.items}","key":"id",$layout$size},
                 "template":{"type":"text","props":{"text":"項目 ${'$'}{item.id}","height":60,"width":60}}},
                {"type":"button","props":{"title":"前に足す"},"onTap":[{"type":"setState","path":"items","value":"${'$'}{concat(state.front, state.items)}"}]},
                {"type":"button","props":{"title":"奥へ"},"onTap":[{"type":"scrollTo","target":"list","key":5,"animated":false}]}
            ]}}""",
        )
        rule.setContent {
            JsonUIConfiguration(issueReporter = { issues += it }) {
                Box(Modifier.size(320.dp, 300.dp)) { JsonUIView(document, Modifier.fillMaxSize()) }
            }
        }
        rule.waitForIdle()
    }

    private fun bounds(text: String) = rule.onNodeWithText(text).getUnclippedBoundsInRoot()

    private fun tap(title: String) {
        rule.onNodeWithText(title).performClick()
        rule.waitForIdle()
    }

    @Test
    fun prependingAtTheStartOfAHorizontalListShowsTheNewItem() {
        render("list", "horizontal")
        tap("前に足す")
        assertEquals(0f, bounds("項目 100").left.value, 1f)
        assertTrue(bounds("項目 0").left.value > 1f)
        assertTrue(issues.toString(), issues.isEmpty())
    }

    @Test
    fun prependingAtTheTopOfAVerticalListShowsTheNewItem() {
        render("list")
        tap("前に足す")
        assertEquals(0f, bounds("項目 100").top.value, 1f)
        assertTrue(issues.toString(), issues.isEmpty())
    }

    @Test
    fun prependingAtTheTopOfAGridShowsTheNewItem() {
        render("grid")
        tap("前に足す")
        assertEquals(0f, bounds("項目 100").top.value, 1f)
        assertEquals(0f, bounds("項目 100").left.value, 1f)
        assertTrue(issues.toString(), issues.isEmpty())
    }

    @Test
    fun prependingAwayFromTheStartKeepsTheSeenItem() {
        render("list", "horizontal")
        tap("奥へ")
        val before = bounds("項目 5").left.value
        tap("前に足す")
        // 先頭にいないので、見ていた項目 5 は同じ位置のまま（Compose の Lazy の並びがキーで追う）。
        assertEquals(before, bounds("項目 5").left.value, 1f)
        assertTrue(issues.toString(), issues.isEmpty())
    }
}
