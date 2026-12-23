package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIListEntry
import io.github.flockstead.jsonui.core.component.JsonUIListEntryCache
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUINode
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import io.github.flockstead.jsonui.core.style.JsonUIStyle
import io.github.flockstead.jsonui.core.style.JsonUITextStyle
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * 大きな画面のパース・評価の時間（#18）。Swift の `LargeDocumentTests` と同じ文書・同じ段。
 *
 * 時間の上限は、ひどい後退（項目ごとに文書全体を作り直すなど）だけを落とす緩い目安。使い回しは時間でなく、
 * 描き直しで同じリストが返ることで確かめる。速さの目安は環境変数 `JSONUI_BENCH` を設定して各段の時間を出して見る。
 */
class LargeDocumentTest {
    @Test
    fun largeDocumentParsesAndResolvesInTime() {
        val text = documentText()
        val timings = mutableListOf<Pair<String, Long>>()
        fun <T> measure(name: String, limitMillis: Long, body: () -> T): T {
            val start = System.nanoTime()
            val result = body()
            val elapsed = (System.nanoTime() - start) / 1_000_000
            timings += name to elapsed
            assertTrue(elapsed < limitMillis, "$name took $elapsed ms")
            return result
        }

        val document = measure("parse", 10_000) { JsonUIDocument.parse(text) }
        assertEquals(emptyList(), document.issues)
        val scope = JsonUIScope(mapOf("state" to document.state))
        val cache = JsonUIListEntryCache()
        val issues = mutableListOf<JsonUIIssue>()
        val report: JsonUIIssueReporter = { issues += it }
        var listEntries: List<JsonUIListEntry> = emptyList()
        var templateCount = 0

        // 描くときと同じ順に、visible・props を評価して、コンポーネント・スタイルを読む。
        fun walk(node: JsonUINode, location: String, scope: JsonUIScope, templates: Boolean) {
            node.visible?.evaluate(scope, report)
            val props = node.propsBinding.evaluate(scope, report).objectValue.orEmpty()
            val at = "$location.props"
            val component = JsonUIComponent.resolve(
                node.type, props, at, null,
                entrySlot = cache.slot(node.type, location, emptyList()),
                report = report,
            )
            JsonUIStyle.resolve(props, at, report = report)
            JsonUITextStyle.resolve(props, at, report = report)
            node.children.forEachIndexed { i, child -> walk(child, "$location.children.$i", scope, templates) }
            val template = node.slots["template"]
            if (component is JsonUIComponent.List && template != null) {
                listEntries = component.entries
                if (!templates) return
                for (entry in component.entries) {
                    walk(template, "$location.template", scope.adding(entry.locals), false)
                    templateCount += 1
                }
            }
        }

        measure("resolve (all list items)", 20_000) { walk(document.body, "body", scope, true) }
        assertEquals(emptyList(), issues)
        assertEquals(ITEMS, listEntries.size)
        assertEquals("k:0", listEntries.first().key)
        assertEquals(ITEMS, templateCount)
        // 描き直し: list の項目は使い回す（同じ Store の値なので参照の比較で終わる）。
        val first = listEntries
        measure("re-resolve (list reused)", 10_000) { walk(document.body, "body", scope, false) }
        assertTrue(first === listEntries)
        assertEquals(emptyList(), issues)

        if (System.getenv("JSONUI_BENCH") != null) {
            println("JsonUI large document (${text.toByteArray().size} bytes, $ROWS rows, $ITEMS items):")
            for ((name, ms) in timings) println("  $name: $ms ms")
        }
    }

    private companion object {
        /** 行のノードの数と、`state.items` の項目の数（`list` の項目の上限ちょうど）。 */
        const val ROWS = 2_000
        val ITEMS = JsonUIComponent.List.MAX_ITEMS

        /** 2000 行（`row` の中に `text` と `button`）と、10000 項目の `list` の画面。文字に日本語・絵文字・結合文字を入れる。 */
        fun documentText(): String = buildString {
            append("""{"version":1,"state":{"count":3,"items":[""")
            for (i in 0 until ITEMS) {
                if (i > 0) append(",")
                append("""{"id":$i,"name":"商品 $i が ❤️","price":${i * 10}}""")
            }
            append("""]},"body":{"type":"column","props":{"spacing":4,"padding":16},"children":[""")
            for (i in 0 until ROWS) {
                append("""{"type":"row","props":{"spacing":8,"padding":4},"children":[""")
                append("""{"type":"text","props":{"text":"行 $i: ${'$'}{state.count} 件","fontSize":14}},""")
                append("""{"type":"button","props":{"title":"＋ ${'$'}{state.count}"},"onTap":{"type":"setState","path":"count","value":"${'$'}{state.count + 1}"}}""")
                append("]},")
            }
            append("""{"type":"list","props":{"items":"${'$'}{state.items}","key":"id","spacing":8},""")
            append(""""template":{"type":"text","props":{"text":"${'$'}{item.name} ¥${'$'}{item.price}"}}}""")
            append("]}}")
        }
    }
}
