package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.expression.JsonUIBinding
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * 部品の展開の上限（仕様 1.6 節）は、展開の回数（1000）と作るノードの数（10000）を数えるが、ノード 1 つの `props` の大きさは
 * 数えない。中身のノードの `props` が大きい部品を上限の内側で何度も使っても、パースは文書の大きさに見合う時間で終える
 * （`LargeDocumentTest` の約 1.1 MB の画面と同じ 10 秒の緩い目安。Swift の `ComponentAmplificationTests` と同じ文書）。
 */
class ComponentAmplificationTest {
    @Test
    fun largePropsInAComponentDoNotMultiplyParseTime() {
        val text = documentText()
        val bytes = text.toByteArray().size
        assertTrue(bytes < 50_000)
        val start = System.nanoTime()
        val document = JsonUIDocument.parse(text)
        val elapsed = (System.nanoTime() - start) / 1_000_000
        assertEquals(emptyList(), document.issues)
        assertEquals(9, document.body.children.size)
        assertEquals("text", document.body.children.first().children.first().children.first().type)
        assertTrue(elapsed < 10_000, "parse of $bytes bytes took $elapsed ms")
    }

    /**
     * `c0` の中身は `text` 1 つで、`props.text` に `${state.a}` を 4000 個並べる（約 40 KB）。`c1` は `c0` を、`c2` は `c1` を
     * 10 個ずつ並べ、`body` は `c2` を 9 個並べる（展開は 999 回、そのうち `c0` が 900 回。どの上限の内側）。
     */
    private fun documentText(): String {
        val text = "\${state.a}".repeat(4000)
        fun uses(name: String, count: Int) = List(count) { """{"type":"@component/$name"}""" }.joinToString(",", "[", "]")
        return """{"state":{"a":"が"},"components":{""" +
            """"c0":{"body":{"type":"text","props":{"text":"$text"}}},""" +
            """"c1":{"body":{"type":"column","children":${uses("c0", 10)}}},""" +
            """"c2":{"body":{"type":"column","children":${uses("c1", 10)}}}""" +
            """},"body":{"type":"column","children":${uses("c2", 9)}}}"""
    }

    /**
     * 同じ部品を 2 回使っても、2 回目の中身の式の場所は 2 回目の使う所（仕様 1.6 節「展開したノードの場所は使う所の場所」）。
     * 長い文字列の構文解析を使い回しても、場所はノードごとに付ける。
     */
    @Test
    fun secondUseOfAComponentKeepsItsOwnLocation() {
        val text = "\${state.a}".repeat(100)
        val json = JsonValue.parse(
            (
                """{"components":{"c":{"body":{"type":"text","props":{"text":"$text"}}}},""" +
                    """"body":{"type":"column","children":[{"type":"@component/c"},{"type":"@component/c"}]}}"""
                ).toByteArray(),
        )
        val document = JsonUIDocument.parse(json)
        fun location(node: JsonUINode?): String? {
            val props = node?.propsBinding as? JsonUIBinding.Object ?: return null
            return (props.fields["text"] as? JsonUIBinding.Template)?.location
        }
        assertEquals("body.children.0.props.text", location(document.body.children.firstOrNull()))
        assertEquals("body.children.1.props.text", location(document.body.children.lastOrNull()))
    }
}
