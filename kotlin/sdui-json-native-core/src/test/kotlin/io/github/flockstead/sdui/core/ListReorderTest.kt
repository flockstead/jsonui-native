package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiListReorder
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** 共有の表 `schema/samples/lists/reorder.json`（行を指で並べ替える操作の判定）。Swift の `ListReorderTests` と同じ。 */
class ListReorderTest {
    @Test
    fun reorderTable() {
        val rows = assertNotNull(Samples.load(File(Samples.root, "lists/reorder.json"))["rows"]?.arrayValue)
        assertTrue(rows.isNotEmpty())
        for (row in rows) {
            val name = row["name"]?.stringValue.orEmpty()
            fun number(key: String): Double = row[key]?.numberValue ?: fail("$name: $key")
            when (row["kind"]?.stringValue) {
                "parse" -> {
                    val issues = mutableListOf<SduiIssue>()
                    val list = SduiComponent.resolve("list", row["props"]?.objectValue.orEmpty(), "props") { issues += it } as SduiComponent.List
                    val actual = list.reorder?.let {
                        JsonValue.Object(
                            mapOf(
                                "bind" to JsonValue.Str(it.bind.toString()),
                                "up" to JsonValue.Str(it.moveUpLabel),
                                "down" to JsonValue.Str(it.moveDownLabel),
                            ),
                        )
                    } ?: JsonValue.Null
                    assertEquals(row["expect"] ?: JsonValue.Null, actual, name)
                    assertEquals(row["issues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }, issues.map { "${it.code.rawValue}@${it.location}" }, name)
                }
                "target" -> {
                    val frames = row["rows"]?.arrayValue.orEmpty().map { r ->
                        val (i, a, b) = r.arrayValue.orEmpty().mapNotNull { it.numberValue }
                        SduiListReorder.Row(i.toInt(), a, b)
                    }
                    assertEquals(number("expect").toInt(), SduiListReorder.target(number("index").toInt(), number("start"), number("end"), frames), name)
                }
                "speed" -> assertEquals(number("expect"), SduiListReorder.edgeSpeed(number("position"), number("picked"), number("start"), number("end")), 1e-9, name)
                "moved" -> {
                    val current = row["current"] ?: JsonValue.Null
                    val items = row["items"]?.arrayValue.orEmpty()
                    val actual = SduiListReorder.moved(current, items, number("from").toInt(), number("to").toInt())
                    assertEquals(row["expect"]?.get("value") ?: JsonValue.Null, actual ?: JsonValue.Null, name)
                    assertEquals(row["expect"]?.get("mismatched")?.boolValue, SduiListReorder.mismatched(current, items), name)
                }
                else -> fail("unknown kind: $name")
            }
        }
    }

    /** 数でない枠・位置では動かさない（JSON の表に書けない値）。 */
    @Test
    fun numbersThatAreNotFinite() {
        val rows = listOf(SduiListReorder.Row(1, Double.NaN, Double.NaN))
        assertEquals(0, SduiListReorder.target(0, 0.0, 100.0, rows))
        assertEquals(0.0, SduiListReorder.edgeSpeed(Double.NaN, 50.0, 0.0, 100.0))
        assertEquals(0.0, SduiListReorder.edgeSpeed(0.0, 50.0, 0.0, Double.POSITIVE_INFINITY))
    }
}
