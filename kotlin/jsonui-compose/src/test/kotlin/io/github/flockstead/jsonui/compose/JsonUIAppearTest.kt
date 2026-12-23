package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * ノードの `appear`（仕様 1.1 節「出現の動き」）のアダプタ。窓に入ったノードだけを済ませたと覚え、
 * 窓の外・スクロールに切り取られたノードは入るまで覚えない（SwiftUI の `JsonUIAppearModifier` と同じ）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIAppearTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = JsonUIDocument.parse(
        """{"body":{"type":"text","props":{"text":"せり上がる 🌱"},"appear":{"type":"slide","edge":"bottom"}}}""",
    )

    @Test
    fun aNodeInsideTheWindowIsMarkedOnce() {
        lateinit var model: JsonUIScreenModel
        rule.setContent {
            val scope = rememberCoroutineScope()
            model = remember { JsonUIScreenModel(document, JsonValue.Object(emptyMap()), scope) }
            Box(Modifier.size(100.dp).then(jsonUIAppear(document.body.appear, "inside", model)))
        }
        rule.waitUntil(2_000) { "inside" in model.appeared }
    }

    @Test
    fun aNodeBelowTheWindowIsNotMarked() {
        lateinit var model: JsonUIScreenModel
        rule.setContent {
            val scope = rememberCoroutineScope()
            model = remember { JsonUIScreenModel(document, JsonValue.Object(emptyMap()), scope) }
            Box(Modifier.offset(y = 20_000.dp).size(100.dp).then(jsonUIAppear(document.body.appear, "below", model)))
            Box(Modifier.size(100.dp).then(jsonUIAppear(document.body.appear, "inside", model)))
        }
        rule.waitUntil(2_000) { "inside" in model.appeared }
        rule.waitForIdle()
        assertFalse("below" in model.appeared)
    }

    /** スクロールに切り取られて見えない間は、窓の中でも覚えない（タブのバーの裏にいる間に動き始めない）。 */
    @Test
    fun aNodeClippedByTheScrollIsNotMarked() {
        val model = clipped(scrolledTo = 0)
        rule.waitUntil(2_000) { "inside" in model.appeared }
        rule.waitForIdle()
        assertFalse("clipped" in model.appeared)
    }

    /** 同じ並びでも、スクロールが見せている範囲に入っていれば覚える。 */
    @Test
    fun aNodeTheScrollShowsIsMarked() {
        val model = clipped(scrolledTo = 10_000)
        rule.waitUntil(2_000) { "clipped" in model.appeared }
    }

    // 高さ 200 のスクロールの、上から 300 の所に 100 の箱を置く。scrolledTo が 0 なら箱はスクロールの外（窓の中）。
    private fun clipped(scrolledTo: Int): JsonUIScreenModel {
        lateinit var model: JsonUIScreenModel
        rule.setContent {
            val scope = rememberCoroutineScope()
            model = remember { JsonUIScreenModel(document, JsonValue.Object(emptyMap()), scope) }
            Column {
                Box(Modifier.size(50.dp).then(jsonUIAppear(document.body.appear, "inside", model)))
                Column(Modifier.height(200.dp).verticalScroll(rememberScrollState(scrolledTo))) {
                    Spacer(Modifier.height(300.dp))
                    Box(Modifier.size(100.dp).then(jsonUIAppear(document.body.appear, "clipped", model)))
                }
            }
        }
        rule.waitForIdle()
        return model
    }
}
