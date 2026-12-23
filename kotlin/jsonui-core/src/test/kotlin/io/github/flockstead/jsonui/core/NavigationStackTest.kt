package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.document.JsonUIActionList
import io.github.flockstead.jsonui.core.document.JsonUINavigationStack
import io.github.flockstead.jsonui.core.document.JsonUINavigationTransition
import io.github.flockstead.jsonui.core.document.JsonUIPresentation
import io.github.flockstead.jsonui.core.document.JsonUISheet
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/navigation-stack/`。Swift 側（`NavigationStackTests`）と同じ表・同じ判定。 */
class NavigationStackTest {
    @Test
    fun stackTables() {
        val files = Samples.files("navigation-stack")
        assertTrue(files.isNotEmpty(), "navigation-stack tables are missing")
        var total = 0
        for (file in files) {
            for (c in Samples.load(file)["cases"]?.arrayValue ?: fail("${file.name}: cases are missing")) {
                val name = "${file.name}: ${c["name"]?.stringValue}"
                var stack = JsonUINavigationStack(c["root"]?.stringValue ?: fail("$name: root"), c["params"] ?: JsonValue.Null)
                check(name, stack, c["initial"] ?: fail("$name: initial"))
                for ((i, step) in (c["steps"]?.arrayValue ?: fail("$name: steps")).withIndex()) {
                    total += 1
                    val event = step["event"]?.arrayValue ?: fail("$name: event")
                    val before = stack
                    repeat(step["repeat"]?.numberValue?.toInt() ?: 1) {
                        val next = apply(stack, event)
                        assertEquals(step["changed"]?.boolValue, next != null, "$name: step $i ${event.map { it.canonicalJson }}")
                        if (next != null) stack = next
                    }
                    check("$name: step $i", stack, step)
                    // 移るときの動きと、動かす画面（transitions.json）。
                    step["motion"]?.stringValue?.let { assertEquals(it, before.transition(stack).rawValue, "$name: step $i motion") }
                    step["mover"]?.let { assertEquals(it.numberValue?.toLong(), before.movingEntry(stack)?.id, "$name: step $i mover") }
                }
            }
        }
        assertTrue(total > 50)
    }

    /** 保存した並びから作り直せる。番号は続きから振る。形の悪い並びは作らない。 */
    @Test
    fun restore() {
        val stack = JsonUINavigationStack("home").push("a")?.present("m") ?: fail("push")
        val restored = JsonUINavigationStack.restore(stack.entries) ?: fail("restore")
        assertEquals(stack, restored)
        assertEquals(3L, restored.push("b")?.entries?.last()?.id)
        assertNull(JsonUINavigationStack.restore(emptyList()))
        assertNull(JsonUINavigationStack.restore(listOf(JsonUINavigationStack.Entry(0, "m", presentation = JsonUIPresentation.Modal()))))
        val root = JsonUINavigationStack.Entry(0, "a", presentation = JsonUIPresentation.Root)
        assertNotNull(JsonUINavigationStack.restore(listOf(root)))
        assertNull(JsonUINavigationStack.restore(listOf(root, JsonUINavigationStack.Entry(0, "b", presentation = JsonUIPresentation.Push()))))
        assertNull(JsonUINavigationStack.restore(listOf(root) + List(100) { JsonUINavigationStack.Entry(it + 1L, "a", presentation = JsonUIPresentation.Push()) }))
        assertNotNull(JsonUINavigationStack.restore(listOf(root) + List(99) { JsonUINavigationStack.Entry(it + 1L, "a", presentation = JsonUIPresentation.Push()) }))
        assertNull(JsonUINavigationStack.restore(listOf(root.copy(id = Long.MAX_VALUE))))
        // root なのは最初の画面だけ。
        assertNull(JsonUINavigationStack.restore(listOf(root.copy(presentation = JsonUIPresentation.Push()))))
        assertNull(JsonUINavigationStack.restore(listOf(root, root.copy(id = 1))))
        // 範囲の外の左上のボタンは none。
        assertEquals(JsonUINavigationStack.Leading.NONE, stack.leading(-1))
        assertEquals(JsonUINavigationStack.Leading.NONE, stack.leading(3))
        assertEquals(listOf(listOf("home", "a"), listOf("m")), stack.layers.map { layer -> layer.map { it.route } })
        // シートの始まりは modal として戻す。シートの高さも戻す。
        val sheet = stack.present("s", sheet = JsonUISheet.of(listOf(JsonUISheet.Detent.LARGE))) ?: fail("sheet")
        assertEquals(sheet, JsonUINavigationStack.restore(sheet.entries))
        assertTrue(sheet.entries.last().modal)
    }

    /** シートの高さは低い順・重なりなしに並べ直す。空は既定（半分と全体）。開くのはいちばん低い高さ。 */
    @Test
    fun sheetDetents() {
        val medium = JsonUISheet.Detent.MEDIUM
        val large = JsonUISheet.Detent.LARGE
        assertEquals(listOf(medium, large), JsonUISheet.of(listOf(large, medium, large)).detents)
        assertEquals(JsonUISheet.STANDARD, JsonUISheet.of(emptyList()))
        assertEquals(listOf(medium, large), JsonUISheet.STANDARD.detents)
        assertEquals(large, JsonUISheet.of(listOf(large)).initial)
        assertEquals(medium, JsonUISheet.of(listOf(large, medium)).initial)
        assertEquals(JsonUISheet.of(listOf(medium, large)), JsonUISheet.of(listOf(large, medium)))
    }

    private fun apply(stack: JsonUINavigationStack, event: List<JsonValue>): JsonUINavigationStack? {
        val route = event.getOrNull(1)?.stringValue ?: ""
        val params = event.getOrNull(2) ?: JsonValue.Null
        return when (event[0].stringValue) {
            "push" -> stack.push(route, params)
            "present" -> stack.present(route, params)
            "reset" -> stack.reset(route, params)
            // 5 つめは sheet の高さ（文字列の配列。読めない値は表に書かない）。無ければ null（既定の高さ）。
            "navigate" -> stack.navigate(
                route,
                params,
                presentation(event.getOrNull(3)?.stringValue, detents = event.getOrNull(4)),
            )
            "back" -> if (event.size > 1) stack.back(event[1]) else stack.back()
            "dismiss" -> stack.dismiss()
            "popTo" -> stack.popTo(event[1].numberValue?.toLong() ?: fail("popTo id"))
            // [open, route, presentation, onResult]。onResult はアクション列の JSON（読めない行は表に書かない）。
            "open" -> {
                val issues = mutableListOf<JsonUIIssue>()
                val onResult = JsonUIActionList.parse(event[3], "onResult", issues)
                assertEquals(emptyList(), issues, "$event")
                // 5 つめは navigate を送った画面の id（無ければ null）。
                stack.navigate(route, JsonValue.Null, presentation(event[2].stringValue), onResult, from = event.getOrNull(4)?.numberValue?.toLong())
            }
            // [move, route, presentation, transition]。onResult なしの navigate に移り方を付ける。
            "move" -> stack.navigate(route, JsonValue.Null, presentation(event[2].stringValue, transition = event[3].stringValue ?: fail("transition")))
            "close" -> stack.close(event[1].numberValue?.toLong() ?: fail("close id"), event.getOrNull(2))
            "take" -> stack.takeResult(event[1].numberValue?.toLong() ?: fail("take id"))?.second
            // 保存からの読み戻し（結果を待つ画面の id だけを残す）。
            "restore" -> JsonUINavigationStack.restore(stack.entries, stack.awaitingResults) ?: fail("restore")
            else -> fail("unknown event ${event[0]}")
        }
    }

    /** 表の `presentation` と、シートの高さ・移り方。履歴の規則では知らない値は push（仕様 1.5 節。JSON では読む所で断る）。 */
    private fun presentation(name: String?, detents: JsonValue? = null, transition: String? = null): JsonUIPresentation {
        val sheet = detents?.arrayValue?.let { items -> JsonUISheet.of(items.mapNotNull { it.stringValue?.let(JsonUISheet.Detent::of) }) }
        val motion = transition?.let { JsonUINavigationTransition.of(it) ?: fail("transition $it") } ?: JsonUINavigationTransition.STANDARD
        return when (name) {
            "modal" -> JsonUIPresentation.Modal(motion)
            "sheet" -> JsonUIPresentation.Sheet(sheet ?: JsonUISheet.STANDARD)
            "root" -> JsonUIPresentation.Root
            else -> JsonUIPresentation.Push(motion)
        }
    }

    private fun check(name: String, stack: JsonUINavigationStack, expected: JsonValue) {
        val described = stack.entries.map { e ->
            "${e.id} ${if (e.modal) "+" else ""}${e.route}" + (if (e.params == JsonValue.Null) "" else " ${e.params.canonicalJson}") +
                (e.sheet?.let { sheet -> " sheet:" + sheet.detents.joinToString(",") { it.rawValue } } ?: "")
        }
        expected["stack"]?.arrayValue?.let { assertEquals(it.map { v -> v.stringValue }, described, "$name: stack") }
        expected["transitions"]?.arrayValue?.let { list ->
            assertEquals(list.map { it.stringValue }, stack.entries.map { it.transition.rawValue }, "$name: transitions")
        }
        expected["leading"]?.arrayValue?.let { leading ->
            assertEquals(leading.map { it.stringValue }, stack.entries.indices.map { stack.leading(it).rawValue }, "$name: leading")
        }
        if (expected is JsonValue.Object && "pending" in expected.fields) {
            val actual = stack.pendingResult?.let {
                JsonValue.Object(
                    mapOf(
                        "entry" to JsonValue.Number(it.entryId.toDouble()),
                        "result" to it.result,
                        "onResult" to JsonValue.Number(it.onResult.steps.size.toDouble()),
                    ),
                )
            } ?: JsonValue.Null
            assertEquals(expected["pending"]?.canonicalJson, actual.canonicalJson, "$name: pending")
        }
        expected["awaiting"]?.arrayValue?.let { ids ->
            assertEquals(ids.mapNotNull { it.numberValue?.toLong() }, stack.awaitingResults.sorted(), "$name: awaiting")
        }
        expected["loses"]?.arrayValue?.let { ids ->
            assertEquals(ids.mapNotNull { it.numberValue?.toLong() }, stack.entries.map { it.id }.filter(stack::losesResult), "$name: loses")
        }
        expected["count"]?.numberValue?.let { assertEquals(it.toInt(), stack.entries.size, "$name: count") }
        expected["sheetLayers"]?.arrayValue?.let { layers ->
            assertEquals(
                layers.map { layer -> layer.arrayValue.orEmpty().mapNotNull { it.numberValue?.toLong() } },
                stack.sheetLayers.map { layer -> layer.map { it.id } },
                "$name: sheetLayers",
            )
        }
        expected["top"]?.stringValue?.let { assertEquals(it, described.last(), "$name: top") }
    }
}
