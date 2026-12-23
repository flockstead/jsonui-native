package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.expression.JsonUIBinding
import io.github.flockstead.jsonui.core.expression.JsonUIExpression
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * 上限の内側の深い値（510 段）を、スタックの小さいスレッド（512 KB。Swift の #469 と同じ条件）で組み立て・評価・比べ・
 * 書き出しても落ちない。Kotlin は再帰の 1 段が小さく、手放しは GC なので、いまは再帰のままで足りることを確かめておく。
 */
class DeepValueStackTest {
    private fun deepArray(leaf: JsonValue, depth: Int = 510): JsonValue =
        (0 until depth).fold(leaf) { value, _ -> JsonValue.Array(listOf(value)) }

    private fun deepObject(leaf: JsonValue, depth: Int = 510): JsonValue =
        (0 until depth).fold(leaf) { value, _ -> JsonValue.Object(mapOf("a" to value)) }

    /** `body` を 512 KB のスタックのスレッドで走らせ、結果を返す（時間切れは 60 秒）。 */
    private fun <T> onSmallStack(body: () -> T): T {
        var result: Result<T>? = null
        val done = CountDownLatch(1)
        val thread = Thread(null, {
            result = runCatching(body)
            done.countDown()
        }, "small-stack", 512L * 1024)
        thread.start()
        if (!done.await(60, TimeUnit.SECONDS)) fail("512 KB のスレッドで 60 秒たっても終わらない")
        thread.join(60_000)
        return result?.getOrThrow() ?: fail("結果が無い")
    }

    @Test
    fun deepBindingCompilesAndEvaluatesOnSmallStack() {
        for (make in listOf(::deepArray, ::deepObject)) {
            val scope = JsonUIScope(mapOf("x" to JsonValue.Number(1.0)))
            val expected = make(JsonValue.Number(1.0), 510)
            val same = onSmallStack {
                JsonUIBinding.compile(make(JsonValue.Str("\${x}"), 510), "props").evaluate(scope).strictlyEquals(expected)
            }
            assertTrue(same)
        }
    }

    @Test
    fun deepValuesCompareOnSmallStack() {
        for (make in listOf(::deepArray, ::deepObject)) {
            val a = make(JsonValue.Str("深い"), 510)
            val b = make(JsonValue.Str("深い"), 510)
            val c = make(JsonValue.Str("浅い"), 510)
            assertTrue(onSmallStack { a.strictlyEquals(b) && a == b && a.hashCode() == b.hashCode() })
            assertFalse(onSmallStack { a.strictlyEquals(c) })
        }
        val scope = JsonUIScope(
            mapOf(
                "a" to deepArray(JsonValue.Number(1.0)),
                "b" to deepArray(JsonValue.Number(1.0)),
                "list" to JsonValue.Array(listOf(deepArray(JsonValue.Number(1.0)))),
            ),
        )
        val expression = JsonUIExpression.parse("a == b && contains(list, b)")
        assertEquals(JsonValue.Bool(true), onSmallStack { expression.evaluate(scope) })
    }

    @Test
    fun deepValueWritesCanonicalJsonOnSmallStack() {
        val text = onSmallStack { deepObject(JsonValue.Number(1.0)).canonicalJson }
        assertEquals("{\"a\":".repeat(510) + "1" + "}".repeat(510), text)
    }
}
