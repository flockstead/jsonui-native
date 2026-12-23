package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.Density
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 縦の `scroll` の中でも、間か自分に高さの数（`height`・`aspectRatio`）があれば、中の縦の `scroll`・`list` は上限のある枠の中で
 * 自分でスクロールする（仕様 13 節）。Compose は測る制約に上限があればスクロールする。iOS の同じ確かめは `NestedScrollTests`
 * （前の iOS は中の `scroll` が中身の高さまで伸び、`list` は項目を全部並べていた）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp-mdpi")
class JsonUINestedScrollTest {
    @get:Rule
    val rule = createComposeRule()

    /** 縦の `scroll` の中に [inner] を置いて描き（1 テストで 1 回）、ノードの配置を返す（密度 1 なので px = dp）。 */
    private fun layout(inner: String): List<JsonUILayoutRecorder.Frame> = render(
        """
        {"type": "scroll", "props": {"width": "fill", "height": "fill"}, "children": [
          {"type": "column", "props": {"width": "fill", "spacing": 16}, "children": [
            {"type": "text", "props": {"text": "上"}},
            $inner,
            {"type": "text", "props": {"text": "下"}}
          ]}
        ]}
        """,
    )

    /** [body] を画面のルートにして描き、ノードの配置を返す。 */
    private fun render(body: String): List<JsonUILayoutRecorder.Frame> {
        val document = JsonUIDocument.parse("""{"version": 1, "body": $body}""")
        val recorder = JsonUILayoutRecorder()
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f), LocalJsonUILayoutRecorder provides recorder) {
                JsonUIView(document)
            }
        }
        rule.waitForIdle()
        return recorder.frames
    }

    private val tallChildren = (0 until 8).joinToString(",") {
        """{"type": "column", "id": "c$it", "props": {"width": "fill", "height": 100, "background": "#EEEEEE"}}"""
    }

    private fun list(height: String): String {
        val items = (0 until 40).joinToString(",") { """{"id": "i$it"}""" }
        return """
            {"type": "list", "props": {"items": [$items], "key": "${'$'}{item.id}", "width": "fill"$height},
             "template": {"type": "column", "props": {"width": "fill", "height": 60, "background": "#DDDDDD"}}}
        """
    }

    @Test
    fun aScrollInsideAFixedHeightColumnScrolls() {
        val frames = layout(
            """
            {"type": "column", "props": {"width": "fill", "height": 240}, "children": [
              {"type": "scroll", "id": "inner", "props": {"width": "fill", "height": "fill"}, "children": [$tallChildren]}
            ]}
            """,
        )
        val inner = frames.first { it.id == "inner" }
        assertEquals(240f, inner.bounds.height, 1f)
    }

    @Test
    fun aScrollWithAFixedHeightScrolls() {
        val frames = layout("""{"type": "scroll", "id": "inner", "props": {"width": "fill", "height": 200}, "children": [$tallChildren]}""")
        val inner = frames.first { it.id == "inner" }
        assertEquals(200f, inner.bounds.height, 1f)
        val second = frames.first { it.id == "c1" }
        assertEquals(100f, second.bounds.top - inner.bounds.top, 1f)
    }

    @Test
    fun aListWithAFixedHeightIsLazy() {
        val items = layout(list(""", "height": 200""")).filter { it.location.endsWith(".template") }
        assertTrue("高さ 200 の list が項目を全部並べた（${items.size}）", items.size in 1 until 40)
    }

    /** 自分でスクロールする縦の `list` の行の中の縦の `scroll` は、スクロールせずに中身の高さで並べる（iOS も同じ。#1471）。 */
    @Test
    fun aScrollInsideAListRowLaysOutFlat() {
        val frames = render(
            """
            {"type": "list", "props": {"items": [{"id": "a"}], "key": "${'$'}{item.id}", "width": "fill", "height": "fill"},
             "template": {"type": "scroll", "id": "inner", "children": [$tallChildren]}}
            """,
        )
        assertEquals(800f, frames.first { it.id == "inner" }.bounds.height, 1f)
    }

    @Test
    fun aListWithoutAHeightLaysOutEveryItem() {
        val items = layout(list("")).filter { it.location.endsWith(".template") }
        assertEquals(40, items.size)
    }
}
