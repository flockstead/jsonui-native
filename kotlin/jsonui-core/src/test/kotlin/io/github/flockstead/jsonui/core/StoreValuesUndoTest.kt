package io.github.flockstead.jsonui.core

import kotlinx.coroutines.async
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.yield
import kotlin.test.Test
import kotlin.test.assertNull

/**
 * [JsonUIStore.values] の約束「今の値を最初に流し、その後は値が変わったときだけ流します」（#458）。
 * 購読者が次の値を受け取る前に値を変えて元に戻しても、購読者が持っている値は流さない（Swift の `StoreValuesUndoTests` と同じ約束）。
 */
class StoreValuesUndoTest {
    private fun undone(initial: JsonValue, other: JsonValue): List<JsonValue>? = runBlocking {
        val path = JsonPath.of("state", "a")
        val store = JsonUIStore(JsonValue.Object(mapOf("a" to initial)))
        val collected = async { store.values(path).take(2).toList() }
        yield() // 購読者が今の値を受け取る。
        store.set(other, path)
        store.set(initial, path)
        withTimeoutOrNull(500) { collected.await() }.also { collected.cancel() }
    }

    /** 変えて元に戻した値は、流れない。 */
    @Test
    fun aChangeUndoneBeforeTheSubscriberRunsIsNotDelivered() {
        assertNull(undone(JsonValue.Number(1.0), JsonValue.Number(2.0)), "values delivered the value the subscriber already has")
    }

    /** 日本語・結合文字・絵文字の文字列でも同じ（比べ方は式の `==`）。 */
    @Test
    fun anUndoneChangeOfATextIsNotDelivered() {
        assertNull(undone(JsonValue.Str("が❤️👨‍👩‍👧"), JsonValue.Str("が")), "values delivered the value the subscriber already has")
    }
}
