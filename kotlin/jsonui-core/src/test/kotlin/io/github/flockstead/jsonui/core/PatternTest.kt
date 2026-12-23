package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.expression.JsonUIExpression
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import kotlin.test.Test
import kotlin.test.assertEquals

/** `matches` の、共有の表に書けないもの（JSON では運べない、対になっていないサロゲート）。 */
class PatternTest {
    private fun eval(source: String, text: String): JsonValue {
        val scope = JsonUIScope(mapOf("state" to JsonValue.Object(mapOf("t" to JsonValue.Str(text)))))
        return JsonUIExpression.parse(source).evaluate(scope)
    }

    @Test
    fun loneSurrogateCountsAsReplacementCharacter() {
        // Swift の String と同じく、対になっていないサロゲートは U+FFFD の 1 文字として見る。
        assertEquals(JsonValue.Bool(true), eval("matches(state.t, '\\\\u{FFFD}')", "\uD800"))
        assertEquals(JsonValue.Bool(true), eval("matches(state.t, 'a.b')", "a\uDC00b"))
        assertEquals(JsonValue.Bool(false), eval("matches(state.t, '..')", "\uD800"))
        // 対になったサロゲートは 1 コードポイント。
        assertEquals(JsonValue.Bool(true), eval("matches(state.t, '.')", "😀"))
    }
}
