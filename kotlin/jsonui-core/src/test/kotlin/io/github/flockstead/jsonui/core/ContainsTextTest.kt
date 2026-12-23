package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.expression.JsonUIExpression
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/** `contains(文字列, 文字列)` が長い文字列でもすぐ戻ること（#444。始点ごとに比べ直すと長さの積の時間かかった）。 */
class ContainsTextTest {
    @Test
    fun longNearMissReturnsQuickly() {
        val haystack = "a".repeat(300_000)
        val needle = "a".repeat(150_000) + "b"
        val scope = JsonUIScope(values = mapOf("state" to JsonValue.Object(mapOf("h" to JsonValue.Str(haystack), "n" to JsonValue.Str(needle)))))
        var result: JsonValue? = null
        // 時間切れを付ける（止まらない実装で、テストが待ち続けずに赤くなるように）。
        val thread = Thread { result = JsonUIExpression.parse("contains(state.h, state.n)").evaluate(scope) }
        thread.isDaemon = true
        thread.start()
        thread.join(5_000)
        assertFalse(thread.isAlive, "contains が 5 秒で戻らない")
        assertEquals(JsonValue.Bool(false), result)
    }
}
