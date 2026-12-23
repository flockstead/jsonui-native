package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIListEntry
import io.github.flockstead.jsonui.core.component.JsonUIListEntryCache
import io.github.flockstead.jsonui.core.component.isIdentical
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertSame
import kotlin.test.assertTrue

/** `list`・`grid`・`pager` の項目を、`items`・`key` の値が変わらない間使い回すこと（仕様 14.1 節）。Swift 側（`ListEntryCacheTests`）と同じ。 */
class ListEntryCacheTest {
    private fun entriesOf(component: JsonUIComponent): List<JsonUIListEntry> = when (component) {
        is JsonUIComponent.List -> component.entries
        is JsonUIComponent.Grid -> component.entries
        is JsonUIComponent.Pager -> component.entries
        else -> emptyList()
    }

    private fun resolve(
        props: Map<String, JsonValue>,
        cache: JsonUIListEntryCache,
        slot: String = "s",
        type: String = "list",
        location: String = "body.props",
        report: JsonUIIssueReporter? = null,
    ): List<JsonUIListEntry> = entriesOf(JsonUIComponent.resolve(type, props, location, null, cache.slot(slot), report))

    private fun s(v: String) = JsonValue.Str(v)
    private fun n(v: Double) = JsonValue.Number(v)
    private fun arr(vararg v: JsonValue) = JsonValue.Array(v.toList())
    private fun obj(vararg v: Pair<String, JsonValue>) = JsonValue.Object(v.toMap())

    /** 日本語・結合文字（か + U+3099）・絵文字のキーを含む項目。 */
    private val items = arr(obj("id" to s("が")), obj("id" to s("が")), obj("id" to s("❤️")), obj("id" to n(1.0)))

    @Test
    fun sameItemsAreReusedAndIssuesReplayed() {
        val cache = JsonUIListEntryCache()
        val issues = mutableListOf<String>()
        val report: JsonUIIssueReporter = { issues += it.key }
        fun props() = mapOf("items" to arr(obj("id" to n(1.0)), obj("id" to n(1.0)), obj("name" to s("x"))), "key" to s("id"))
        val first = resolve(props(), cache, report = report)
        assertEquals(listOf("k:1", "i:1", "i:2"), first.map { it.key })
        assertEquals(listOf("invalidProp@body.props.key", "invalidProp@body.props.key"), issues)
        // 同じ値（作り直した配列でも）なら使い回し、同じ報告を流し直す。
        val second = resolve(props(), cache, report = report)
        assertSame(first, second)
        assertEquals(4, issues.size)
        assertEquals(1, cache.count)
    }

    @Test
    fun reuseMatchesFreshResolve() {
        // 使い回した結果は、毎回作った結果と同じ（日本語・NFC と NFD・絵文字のキー）。
        val cache = JsonUIListEntryCache()
        for (type in listOf("list", "grid", "pager")) {
            val props = mapOf("items" to items, "key" to s("id"))
            val fresh = entriesOf(JsonUIComponent.resolve(type, props, "p", null, null))
            assertEquals(fresh, resolve(props, cache, slot = type, type = type, location = "p"), type)
            assertEquals(fresh, resolve(props, cache, slot = type, type = type, location = "p"), type)
            assertEquals(listOf("k:が", "k:が", "k:❤️", "k:1"), fresh.map { it.key }, type)
        }
    }

    @Test
    fun changesAreNotReused() {
        val cache = JsonUIListEntryCache()
        resolve(mapOf("items" to arr(obj("id" to n(0.0))), "key" to s("id")), cache)
        // -0 と 0 は別の値（項目の item が違う）。
        val negative = resolve(mapOf("items" to arr(obj("id" to n(-0.0))), "key" to s("id")), cache)
        assertEquals((-0.0).toRawBits(), negative.first().item["id"]?.numberValue?.toRawBits())
        // NFC と NFD は別の値。
        resolve(mapOf("items" to arr(s("が"))), cache)
        assertEquals(2, resolve(mapOf("items" to arr(s("が"))), cache).first().item.stringValue?.length)
        // 項目のキーが NFC と NFD で違うだけなら別の値（作り直すとキーが引けない）。
        resolve(mapOf("items" to arr(obj("が" to n(1.0))), "key" to s("が")), cache)
        assertEquals(listOf("i:0"), resolve(mapOf("items" to arr(obj("か\u3099" to n(1.0))), "key" to s("が")), cache).map { it.key })
        // key が変わった・無くなった。
        val item = arr(obj("id" to s("a"), "sku" to s("b")))
        resolve(mapOf("items" to item, "key" to s("id")), cache)
        assertEquals(listOf("k:b"), resolve(mapOf("items" to item, "key" to s("sku")), cache).map { it.key })
        assertEquals(listOf("i:0"), resolve(mapOf("items" to item), cache).map { it.key })
        // 報告の場所が変わったら作り直す（報告の場所が前のままにならない）。
        val issues = mutableListOf<String>()
        val report: JsonUIIssueReporter = { issues += it.key }
        resolve(mapOf("items" to s("x")), cache, location = "a.props", report = report)
        resolve(mapOf("items" to s("x")), cache, location = "b.props", report = report)
        assertEquals(listOf("invalidProp@a.props.items", "invalidProp@b.props.items"), issues)
    }

    @Test
    fun slotsAreBounded() {
        val cache = JsonUIListEntryCache()
        val cap = JsonUIListEntryCache.MAX_SLOTS
        val props = mapOf("items" to arr(n(1.0), n(2.0)))
        for (i in 0 until cap - 1) resolve(props, cache, slot = "s$i")
        assertEquals(cap - 1, cache.count)
        resolve(props, cache, slot = "s${cap - 1}")
        assertEquals(cap, cache.count)
        // 覚えている場所を描き直しても増えない。
        resolve(props, cache, slot = "s0")
        assertEquals(cap, cache.count)
        // cap + 1 個目で、覚えたものを捨てる。
        resolve(props, cache, slot = "s$cap")
        assertEquals(1, cache.count)
    }

    @Test
    fun totalEntriesAreBounded() {
        val cache = JsonUIListEntryCache()
        val max = JsonUIComponent.List.MAX_ITEMS
        val full = mapOf("items" to JsonValue.Array(List(max) { n(it.toDouble()) }))
        val one = mapOf("items" to arr(n(1.0)))
        // cap - 1: 最大の list 9 個と、1 つ少ない list。
        for (i in 0 until 9) resolve(full, cache, slot = "f$i")
        resolve(mapOf("items" to JsonValue.Array(List(max - 1) { n(it.toDouble()) })), cache, slot = "less")
        assertEquals(JsonUIListEntryCache.MAX_ENTRIES - 1, cache.totalEntries)
        // cap ちょうどは覚えたまま。
        resolve(one, cache, slot = "a")
        assertEquals(JsonUIListEntryCache.MAX_ENTRIES, cache.totalEntries)
        assertEquals(11, cache.count)
        // 同じ場所を別の値で描き直しても、前の分を引いて数える。
        resolve(mapOf("items" to arr(n(2.0))), cache, slot = "a")
        assertEquals(JsonUIListEntryCache.MAX_ENTRIES, cache.totalEntries)
        // cap + 1 で、覚えたものを捨てる（今の分だけが残る）。
        resolve(one, cache, slot = "b")
        assertEquals(1, cache.count)
        assertEquals(1, cache.totalEntries)
        // 捨てた後も、作り直した正しい結果を返す。
        assertEquals(List(max) { "i:$it" }, resolve(full, cache, slot = "f0").map { it.key })
    }

    @Test
    fun truncatedItemsAreReplayedExactly() {
        val cache = JsonUIListEntryCache()
        val max = JsonUIComponent.List.MAX_ITEMS
        val items = JsonValue.Array(List(max + 1) { n(it.toDouble()) })
        // 初めは報告先が無くても、報告は覚えておき、後で報告先が付いたら流し直す。
        val first = resolve(mapOf("items" to items), cache)
        assertEquals(max, first.size)
        val issues = mutableListOf<JsonUIIssue>()
        val second = resolve(mapOf("items" to items), cache) { issues += it }
        assertSame(first, second)
        val fresh = mutableListOf<JsonUIIssue>()
        JsonUIComponent.resolve("list", mapOf("items" to items), "body.props", null) { fresh += it }
        assertEquals(fresh, issues)
        assertEquals(listOf("invalidProp@body.props.items"), issues.map { it.key })
    }

    @Test
    fun slotsAreOnlyForListTypes() {
        val cache = JsonUIListEntryCache()
        for (type in listOf("list", "grid", "pager")) assertTrue(cache.slot(type, "p", listOf("k:が")) != null, type)
        for (type in listOf("text", "column", "List", "list ")) assertEquals(null, cache.slot(type, "p", emptyList()), type)
    }

    @Test
    fun emptyAndMissingItems() {
        val cache = JsonUIListEntryCache()
        assertEquals(emptyList(), resolve(emptyMap(), cache))
        assertEquals(emptyList(), resolve(mapOf("items" to arr()), cache))
        assertEquals(emptyList(), resolve(mapOf("items" to JsonValue.Null), cache))
        assertEquals(1, cache.count)
    }

    @Test
    fun identicalComparison() {
        assertTrue(arr(n(1.0), s("が")).isIdentical(arr(n(1.0), s("が"))))
        assertFalse(n(0.0).isIdentical(n(-0.0)))
        assertFalse(s("が").isIdentical(s("が")))
        assertFalse(obj("a" to n(1.0)).isIdentical(obj("a" to n(1.0), "b" to n(2.0))))
        assertFalse(obj("a" to n(1.0)).isIdentical(obj("b" to n(1.0))))
        assertFalse(JsonValue.Bool(true).isIdentical(n(1.0)))
        assertFalse(obj("が" to n(1.0)).isIdentical(obj("か\u3099" to n(1.0))))
        assertTrue(JsonValue.Null.isIdentical(JsonValue.Null))
        assertTrue(arr().isIdentical(arr()))
    }
}
