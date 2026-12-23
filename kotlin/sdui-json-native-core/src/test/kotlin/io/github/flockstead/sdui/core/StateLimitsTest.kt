package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.action.SduiActionRunner
import io.github.flockstead.sdui.core.action.SduiRunOutcome
import io.github.flockstead.sdui.core.action.SduiStateLimits
import io.github.flockstead.sdui.core.document.SduiActionList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * `setState` が書いた後の `state` の上限（仕様 9 節）。上限の境界は共有の表 `schema/samples/actions/run.json` にあり、
 * ここでは表に書けない「初めからすでに上限を超えた state」を確かめる（100 万字を超える文字列を表に置かないため）。
 */
class StateLimitsTest {
    private fun run(steps: String, store: SduiStore): Pair<SduiRunOutcome, List<String>> = runBlocking {
        val parseIssues = mutableListOf<SduiIssue>()
        val list = SduiActionList.parse(JsonValue.parse(steps), "run", parseIssues)
        assertEquals(emptyList(), parseIssues)
        val issues = mutableListOf<SduiIssue>()
        val runner = SduiActionRunner(store, report = { issues += it })
        withTimeout(5_000) { runner.run(list, "run") } to issues.map { "${it.code.rawValue}@${it.location}" }
    }

    private fun state(store: SduiStore, key: String): JsonValue = store.value(JsonPath.of("state", key))

    /** すでに上限を超えた state では、大きくする書き込み（無かったキーに文字列を足すのも）は断り、大きくならない書き込みは通す（片付けられる）。 */
    @Test
    fun aStateAlreadyOverTheLimitCanOnlyShrink() {
        // 文字列の合計が 1000001（UTF-16）。❤️ は 2、あ は 1。
        val long = "❤️" + "あ".repeat(999_999)
        val store = SduiStore(JsonValue.Object(mapOf("s" to JsonValue.Str(long), "n" to JsonValue.Number(1.0))))

        assertEquals(SduiRunOutcome.FAILED to listOf("actionFailed@run.0"), run("""[{"type": "setState", "path": "ok", "value": "はい"}]""", store))
        assertEquals(JsonValue.Null, state(store, "ok"))

        val grown = run("""[{"type": "setState", "path": "n", "value": ["${'$'}{state.n}", "${'$'}{state.n}"]}]""", store)
        assertEquals(SduiRunOutcome.FAILED, grown.first)
        assertEquals(JsonValue.Number(1.0), state(store, "n"))

        // まだ無いパスへの書き込みは、途中のオブジェクトを作って値が増えるので通さない。
        val deepPath = (0 until 200).joinToString(".") { "k$it" }
        assertEquals(SduiRunOutcome.FAILED, run("""[{"type": "setState", "path": "m.$deepPath", "value": 1}]""", store).first)
        assertEquals(JsonValue.Null, state(store, "m"))

        assertEquals(SduiRunOutcome.COMPLETED, run("""[{"type": "setState", "path": "n", "value": 2}]""", store).first)
        assertEquals(JsonValue.Number(2.0), state(store, "n"))

        assertEquals(SduiRunOutcome.COMPLETED to emptyList(), run("""[{"type": "setState", "path": "s", "value": "が"}]""", store))

        assertEquals(SduiRunOutcome.COMPLETED, run("""[{"type": "setState", "path": "ok", "value": true}]""", store).first)
        assertEquals(
            JsonValue.Object(mapOf("s" to JsonValue.Str("が"), "n" to JsonValue.Number(2.0), "ok" to JsonValue.Bool(true))),
            store.value(JsonPath.of("state")),
        )
    }

    /** 上限を超えた state でも、書く値そのものが上限を超えるなら通さない（積み上げは止まる）。 */
    @Test
    fun shrinkingNeedsTheNewValueWithinTheLimit() {
        val over = JsonValue.Str("a".repeat(1_000_001))
        assertFalse(SduiStateLimits.allowsShrinking(over, over))
        assertTrue(SduiStateLimits.allowsShrinking(JsonValue.Str("a"), over))
        assertTrue(SduiStateLimits.allowsShrinking(JsonValue.parse("[1]"), JsonValue.parse("[2]")))
        assertFalse(SduiStateLimits.allowsShrinking(JsonValue.Number(1.0), null))
        assertFalse(SduiStateLimits.allowsShrinking(JsonValue.parse("[[1]]"), JsonValue.parse("[2, 3, 4]")))
    }

    /**
     * 前の値そのものが上限を超えていれば、書く値が上限に収まる限り、大きさを比べずに置き換える（formal/state の
     * `over_limit_can_grow`）。値の数が 1 つの長い文字列を、値の数が 4 つの配列に置き換えられ、state 全体の値の数は増える。
     */
    @Test
    fun anOverLimitValueIsReplacedWithoutComparingSizes() {
        val store = SduiStore(JsonValue.Object(mapOf("s" to JsonValue.Str("a".repeat(1_000_001)))))
        assertEquals(SduiRunOutcome.COMPLETED to emptyList(), run("""[{"type": "setState", "path": "s", "value": [1, 2, 3]}]""", store))
        assertEquals(JsonValue.parse("[1, 2, 3]"), state(store, "s"))
        assertTrue(SduiStateLimits.allowsShrinking(JsonValue.parse("[1, 2, 3]"), JsonValue.Str("a".repeat(1_000_001))))
    }
}
