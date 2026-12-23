package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIMarkdown
import kotlin.test.Test
import kotlin.test.assertTrue
import kotlin.time.measureTime

/** markdown の解析が、上限までの敵対的な入力でも長さにほぼ比例する時間で終わること（Swift の `MarkdownTests` と同じ入力）。 */
class MarkdownTest {
    @Test
    fun adversarialInputsFinishQuickly() {
        for ((name, text) in adversarialInputs()) {
            val elapsed = measureTime { JsonUIMarkdown.parse(text, null, null) }
            assertTrue(elapsed.inWholeMilliseconds < 2_000, "$name: ${elapsed.inWholeMilliseconds} ms")
        }
    }

    private fun adversarialInputs(): List<Pair<String, String>> {
        val cap = JsonUIMarkdown.MAX_LENGTH
        val ticks = (141 downTo 1).joinToString(" ") { "`".repeat(it) }
        return listOf(
            "brackets then backtick runs" to ("[".repeat(cap - ticks.length) + ticks),
            "open brackets" to "[".repeat(cap),
            "unclosed links" to "[a](".repeat(cap / 4),
            "intraword underscores" to "a_".repeat(cap / 2),
            "unclosed stars" to "**a ".repeat(cap / 4),
            "backticks" to "`".repeat(cap),
            "angle brackets" to "<a".repeat(cap / 2),
            "list items" to "- a\n".repeat(cap / 4),
            "fences" to "```\n".repeat(cap / 4),
        ).map { (name, text) -> name to text.take(cap) }
    }
}
