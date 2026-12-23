package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.action.SduiScrollRequest
import io.github.flockstead.sdui.core.component.SduiListEntry
import io.github.flockstead.sdui.core.document.SduiDocument
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/layout/scroll-to.json` の表（`scrollTo` の `key` が指す先）。Swift 側（`ScrollToTests`）と同じ表・同じ判定。 */
class ScrollToTest {
    @Test
    fun scrollToTable() {
        val cases = Samples.load(File(Samples.root, "layout/scroll-to.json"))["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val key = c["key"]?.stringValue ?: fail("$name: key is missing")
            val expect = c["expect"] ?: fail("$name: expect is missing")
            val document = c["document"]
            if (document != null) {
                val parsed = SduiDocument.parse(document)
                assertEquals(emptyList(), parsed.issues.map { it.key }, name)
                assertEquals(expect["child"]?.numberValue?.toInt(), SduiScrollRequest.childIndex(key, parsed.body.children), name)
            } else {
                val entries = (c["entries"]?.arrayValue ?: fail("$name: entries are missing")).mapIndexed { i, k ->
                    SduiListEntry(i, JsonValue.Null, k.stringValue ?: fail("$name: entries must be strings"))
                }
                assertEquals(expect["entry"]?.numberValue?.toInt(), SduiScrollRequest.entryIndex(key, entries), name)
            }
        }
    }
}
