package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.component.SduiHiddenScrollTargets
import io.github.flockstead.sdui.core.document.SduiDocument
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/layout/scroll-hidden.json` の表。Swift 側（`HiddenScrollTargetsTests`）と同じ表・同じ判定。 */
class HiddenScrollTargetsTest {
    @Test
    fun table() {
        val cases = Samples.load(File(Samples.root, "layout/scroll-hidden.json"))["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size >= 23)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val document = SduiDocument.parse(c["body"] ?: fail("$name: body"))
            val target = c["target"]?.stringValue ?: fail("$name: target")
            assertEquals(c["expect"]?.boolValue ?: fail("$name: expect"), SduiHiddenScrollTargets.contains(document.body, target), name)
        }
    }
}
