package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.expression.JsonUIExpression
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import io.github.flockstead.jsonui.core.expression.JsonUIStrings
import kotlin.test.Test
import kotlin.test.assertEquals

/** `t` の、共有の表に書けないもの（Kotlin だけで起きる、アプリの引き方の例外）。 */
class StringsTest {
    @Test
    fun throwingLookupBecomesNullAndIsReported() {
        val strings = JsonUIStrings { key -> if (key == "ok") "OK" else throw IllegalStateException("not found: $key") }
        val scope = JsonUIScope(strings = strings)
        val issues = mutableListOf<JsonUIIssue>()
        val bad = JsonUIExpression.parse("t('cart.title') ?? 'カート'").evaluate(scope, { issues += it }, "e")
        assertEquals(JsonValue.Str("カート"), bad)
        assertEquals(listOf("functionFailed@e"), issues.map { it.key })
        assertEquals(JsonValue.Str("OK"), JsonUIExpression.parse("t('ok')").evaluate(scope))
    }

    @Test
    fun lookupSeesTheCurrentLanguage() {
        // 16 節: 言語を切り替えるときは、今の言語を引く関数として渡す（作り直さなくても新しい文言になる）。
        var language = "ja"
        val strings = JsonUIStrings { key -> if (key == "hello") (if (language == "ja") "こんにちは" else "Hello") else null }
        val expression = JsonUIExpression.parse("t('hello')")
        val scope = JsonUIScope(strings = strings)
        assertEquals(JsonValue.Str("こんにちは"), expression.evaluate(scope))
        language = "en"
        assertEquals(JsonValue.Str("Hello"), expression.evaluate(scope))
    }
}
