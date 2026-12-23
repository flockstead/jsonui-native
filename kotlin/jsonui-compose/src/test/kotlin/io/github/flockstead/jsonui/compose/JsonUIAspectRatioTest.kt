package io.github.flockstead.jsonui.compose

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 疑い B の確かめ: `aspectRatio` にごく小さい値（Float にすると 0 になる値を含む）・上限の値を書いた stack を、
 * 縦の scroll・横の scroll・ふつうの column の中に置いても、描くときに例外を出さないこと。
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIAspectRatioTest(private val name: String, private val ratio: String, private val container: String) {
    companion object {
        private val ratios = listOf("1e-46", "1e-30", "0.001", "1000")
        private val containers = listOf("vscroll", "hscroll", "column")

        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun cases(): List<Array<Any>> = ratios.flatMap { r -> containers.map { c -> arrayOf<Any>("$c ratio=$r", r, c) } }
    }

    @get:Rule
    val rule = createComposeRule()

    private fun document(): JsonUIDocument {
        val box = """{"type": "stack", "props": {"aspectRatio": $ratio, "background": "#FF0000"}, "children": [{"type": "text", "props": {"text": "中"}}]}"""
        val body = when (container) {
            "vscroll" -> """{"type": "scroll", "children": [$box]}"""
            "hscroll" -> """{"type": "scroll", "props": {"axis": "horizontal"}, "children": [$box]}"""
            else -> """{"type": "column", "children": [$box]}"""
        }
        return JsonUIDocument.parse("""{"body": {"type": "column", "children": [$body, {"type": "text", "props": {"text": "end"}}]}}""")
    }

    @Test
    fun drawsWithoutThrowing() {
        rule.setContent { JsonUIView(document()) }
        rule.waitForIdle()
        rule.onNodeWithText("end").assertExists()
    }
}
