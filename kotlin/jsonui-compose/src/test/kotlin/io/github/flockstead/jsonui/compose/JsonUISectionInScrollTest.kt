package io.github.flockstead.jsonui.compose

import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 縦の `scroll` の中の縦の `list`（自分ではスクロールしない）に `section` と `sectionHeader` を書いたときも、かたまりごとに
 * 見出しを行の前に描く（貼り付けない。仕様 14.1 節）。iOS の同じ確かめは `PlainSectionTests`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUISectionInScrollTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun sectionHeadersAreDrawnBeforeTheirRowsInsideAScroll() {
        val document = JsonUIDocument.parse(
            """
            {"version": 1,
             "state": {"rows": [{"id": "1", "day": "月曜", "name": "りんご"}, {"id": "2", "day": "月曜", "name": "みかん"},
                                {"id": "3", "day": "火曜", "name": "ぶどう"}]},
             "body": {"type": "scroll", "children": [
               {"type": "text", "props": {"text": "上の文"}},
               {"type": "list", "props": {"items": "${'$'}{state.rows}", "key": "id", "section": "day"},
                "sectionHeader": {"type": "text", "props": {"text": "見出し ${'$'}{item.day}"}},
                "template": {"type": "text", "props": {"text": "${'$'}{item.name}"}}}
             ]}}
            """,
        )
        rule.setContent { JsonUIView(document) }
        rule.waitForIdle()
        val labels = listOf("見出し 月曜", "りんご", "みかん", "見出し 火曜", "ぶどう")
        val tops = labels.map { rule.onNodeWithText(it).getUnclippedBoundsInRoot().top.value }
        assertEquals("見出しと行の順が違う: ${labels.zip(tops)}", tops.sorted(), tops)
    }
}
