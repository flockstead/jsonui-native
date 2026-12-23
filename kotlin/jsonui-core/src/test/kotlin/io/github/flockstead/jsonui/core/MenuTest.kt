package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUIMenuItem
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import kotlin.test.Test
import kotlin.test.assertEquals

/** `button`・`icon` の `menu`（仕様 13 節）の項目の文字。パースの結果は共有の表（`schema/samples/parse/documents.json`）で見る。 */
class MenuTest {
    private fun items(menu: String): List<JsonUIMenuItem> =
        JsonUIDocument.parse("""{"version":1,"body":{"type":"button","menu":$menu}}""").body.menu

    @Test
    fun titleEvaluatesTheLabelLikeEmbedding() {
        val menu = items("""[{"label":"${'$'}{state.name}を削除 🐈"},{"label":1.5},{"label":true},{"label":"が❤️"},{"label":"${'$'}{state.missing}"}]""")
        val scope = JsonUIScope(mapOf("state" to JsonValue.Object(mapOf("name" to JsonValue.Str("こもれび")))))
        val issues = mutableListOf<JsonUIIssue>()
        val titles = menu.mapIndexed { i, item -> item.title(scope, { issues += it }, "body.menu.$i") }
        assertEquals(listOf("こもれびを削除 🐈", "1.5", "true", "が❤️", ""), titles)
        assertEquals(emptyList(), issues)
    }

    @Test
    fun titleReportsArraysAndObjects() {
        val menu = items("""[{"label":[1]},{"label":"${'$'}{state.list}"}]""")
        val scope = JsonUIScope(mapOf("state" to JsonValue.Object(mapOf("list" to JsonValue.Array(listOf(JsonValue.Number(1.0)))))))
        val issues = mutableListOf<JsonUIIssue>()
        val titles = menu.mapIndexed { i, item -> item.title(scope, { issues += it }, "body.menu.$i") }
        assertEquals(listOf("", ""), titles)
        assertEquals(listOf("invalidProp@body.menu.0.label", "invalidProp@body.menu.1.label"), issues.map { it.key })
    }
}
