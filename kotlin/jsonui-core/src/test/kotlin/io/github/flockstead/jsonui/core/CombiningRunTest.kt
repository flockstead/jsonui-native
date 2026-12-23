package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIComponent
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail
import kotlin.time.measureTime

/**
 * 結合文字の長い並び（並べ替えが要る順）を持つ入力でも、長さにほぼ比例する時間で終わること（Swift の `CombiningRunTests` と同じ入力。#544）。
 *
 * パースは結合文字が 30 より多く続くキーを断る（仕様 7 節）。時間の上限は `MarkdownTest` と同じ緩い目安（2 秒）。
 */
class CombiningRunTest {
    /** 「a」の後ろに U+0301（結合クラス 230）と U+0316（220）を交互に、合わせて [count] 個。 */
    private fun combiningRun(count: Int): String = "a" + "̖́".repeat(count / 2)

    /** キーが 1 つだけの、約 512KB の JSON は、すぐに断る。 */
    @Test
    fun parseKeyWithLongCombiningRunFailsQuickly() {
        val bytes = "{\"${combiningRun(262_144)}\":1}".toByteArray(Charsets.UTF_8)
        var failed = false
        val elapsed = measureTime { failed = runCatching { JsonValue.parse(bytes) }.isFailure }
        assertTrue(failed)
        assertTrue(elapsed.inWholeMilliseconds < 2_000, "${elapsed.inWholeMilliseconds} ms")
    }

    /** キーでない文字列の値は断らない（約 512KB の値も読む）。 */
    @Test
    fun parseValueWithLongCombiningRunIsAccepted() {
        val run = combiningRun(262_144)
        val value = JsonValue.parse("{\"k\":\"$run\"}".toByteArray(Charsets.UTF_8))
        assertEquals(run, value.objectValue?.get("k")?.stringValue)
    }

    /** 項目が上限（1 万）の `list` の `key` に、結合文字の並び（約 4KB）。項目ごとにキーを引く。 */
    @Test
    fun listKeyWithLongCombiningRunResolvesQuickly() {
        val count = JsonUIComponent.List.MAX_ITEMS
        val props = mapOf(
            "items" to JsonValue.Array(List(count) { JsonValue.Object(mapOf("id" to JsonValue.Number(it.toDouble()))) }),
            "key" to JsonValue.Str(combiningRun(2048)),
        )
        val issues = mutableListOf<JsonUIIssue>()
        var component: JsonUIComponent? = null
        val elapsed = measureTime { component = JsonUIComponent.resolve("list", props, "props", null) { issues += it } }
        val list = component as? JsonUIComponent.List ?: fail("not a list")
        assertEquals(count, list.entries.size)
        // どの項目にもそのキーは無い。
        assertEquals(listOf("invalidProp@props.key"), issues.map { it.key })
        assertTrue(elapsed.inWholeMilliseconds < 2_000, "${elapsed.inWholeMilliseconds} ms")
    }
}
