package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.style.JsonUITheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import kotlin.math.abs

/**
 * 共有のレイアウトの表（`schema/samples/layout/frames.json`）。SwiftUI 側（`JsonUILayoutTests`）と同じ表・同じ判定。
 * 枠に描き、`id` の付いたノードの外枠を `root` の左上からの座標で比べる（密度 1 で描くので px = dp）。
 */
@RunWith(RobolectricTestRunner::class)
// Robolectric の既定の画面（320×470dp）は表の枠（320×480）より低いので、大きい画面にする。
@Config(sdk = [34], qualifiers = "w480dp-h800dp-mdpi")
class JsonUILayoutTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun framesMatchTheSharedTable() {
        val dir = System.getProperty("jsonui.samplesDir") ?: error("jsonui.samplesDir is not set")
        val table = JsonValue.parse(File(dir, "layout/frames.json").readText())
        val width = table["width"]?.numberValue ?: error("width")
        val height = table["height"]?.numberValue ?: error("height")
        // Lean の模型（formal/layout の Linear.lean）が期待値を決めた、残りを分け合う並びの表も同じ枠で描く。
        val model = JsonValue.parse(File(dir, "layout/linear-model-random.json").readText())
        assertEquals(width, model["width"]?.numberValue)
        assertEquals(height, model["height"]?.numberValue)
        val cases = table["cases"]?.arrayValue.orEmpty() + model["cases"]?.arrayValue.orEmpty()
        assertFalse(cases.isEmpty())

        // 1 つのコンポジションで行を切り替えて描く（createComposeRule は setContent を 1 回しか呼べない）。
        var current by mutableStateOf<TableRow?>(null)
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f)) {
                Box(Modifier.size(width.dp, height.dp)) {
                    current?.let { row ->
                        CompositionLocalProvider(
                            LocalJsonUIFrameRecorder provides row.recorder,
                            LocalLayoutDirection provides if (row.rtl) LayoutDirection.Rtl else LayoutDirection.Ltr,
                        ) {
                            // 行ごとに作り直す（同じ文書の行が続いても、新しい記録先に測り直す）。
                            key(row.index) {
                                JsonUIConfiguration(components = TEST_COMPONENTS, imageProvider = GREEDY_IMAGE, theme = row.theme) {
                                    JsonUIView(row.document)
                                }
                            }
                        }
                    }
                }
            }
        }

        // ずれた所を全部集めてから 1 回で落とす（1 つ目で止めると、ほかの行のずれが分からない）。
        val failures = mutableListOf<String>()
        for ((index, row) in cases.withIndex()) {
            val name = row["name"]?.stringValue ?: "?"
            val document = JsonUIDocument.parse(row["document"] ?: error(name))
            if (document.issues.isNotEmpty()) failures += "$name: issues ${document.issues}"
            val recorder = JsonUIFrameRecorder()
            // 行の `theme`（任意）はテーマとして渡し、`direction` が `rtl` なら右から左で描く。
            val theme = row["theme"]?.let { JsonUITheme.parse(it, report = null) }
            val rtl = row["direction"]?.stringValue == "rtl"
            rule.runOnIdle { current = TableRow(index, document, recorder, theme, rtl) }
            rule.waitForIdle()

            val root = recorder.frames["root"]
            if (root == null) {
                failures += "$name: root was not drawn"
                continue
            }
            for ((id, expected) in row["frames"]?.objectValue.orEmpty()) {
                val numbers = expected.arrayValue.orEmpty().mapNotNull { it.numberValue }
                val frame = recorder.frames[id]
                if (numbers.size != 4) {
                    failures += "$name: $id needs [x, y, width, height] in the table"
                    continue
                }
                if (frame == null) {
                    failures += "$name: $id was not drawn"
                    continue
                }
                val actual = listOf(frame.left - root.left, frame.top - root.top, frame.width, frame.height).map { it.toDouble() }
                // 0.5dp までのずれは、丸めの違いとみなす。
                if (!actual.zip(numbers).all { (a, e) -> abs(a - e) <= 0.5 }) failures += "$name: $id is $actual, expected $numbers"
            }
            for (id in row["absent"]?.arrayValue.orEmpty()) {
                val key = id.stringValue ?: continue
                if (recorder.frames[key] != null) failures += "$name: $key should not be drawn"
            }
        }
        assertTrue(failures.joinToString("\n", prefix = "\n"), failures.isEmpty())
    }

    /** 描いている表の 1 行。 */
    private data class TableRow(
        val index: Int,
        val document: JsonUIDocument,
        val recorder: JsonUIFrameRecorder,
        val theme: JsonUITheme?,
        val rtl: Boolean,
    )

    private companion object {
        /** props の w × h の枠に、1 つ目の子を左上に重ねる。 */
        val TEST_BOX: JsonUIComponentBuilder = { node ->
            Box {
                Spacer(Modifier.size((node.props.length("w") ?: 0.0).dp, (node.props.length("h") ?: 0.0).dp))
                node.Child(0)
            }
        }

        /** 何も描かない。 */
        val TEST_EMPTY: JsonUIComponentBuilder = {}

        /** 組み込みが優先するので使われない。 */
        val NOT_USED: JsonUIComponentBuilder = { Spacer(Modifier.size(1.dp)) }

        /** 表の説明どおりの画像ローダー: 渡された枠より大きく広がろうとする絵（SwiftUI 側の `jsonUIImageProvider` に渡すものと同じ）。 */
        val GREEDY_IMAGE: JsonUIImageProvider = { Spacer(Modifier.requiredSize(1000.dp).background(Color.Red)) }

        /** 表の説明どおりのテスト用のコンポーネント（SwiftUI 側の `JsonUILayoutTests` と同じ）。 */
        val TEST_COMPONENTS = JsonUIComponents(mapOf("testBox" to TEST_BOX, "testEmpty" to TEST_EMPTY, "stack" to NOT_USED))
    }
}
