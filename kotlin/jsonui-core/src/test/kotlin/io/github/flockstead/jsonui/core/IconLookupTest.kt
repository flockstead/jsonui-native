package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.source
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/icons/lookup.json`。Swift 側（`IconLookupTests`）と同じ表・同じ判定。 */
class IconLookupTest {
    @Test
    fun lookupTable() {
        val file = Samples.files("icons").firstOrNull { it.name == "lookup.json" } ?: fail("lookup.json is missing")
        val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("cases are missing")
        assertTrue(cases.size > 5)
        for (c in cases) {
            val name = c["name"]?.stringValue
            fun names(key: String) = c[key]?.arrayValue.orEmpty().mapNotNull { it.stringValue }.toSet()
            val app = names("app")
            val builtIn = names("builtIn")
            // Kotlin の String の == はコードポイント（UTF-16）の並びで比べ、正規化しない。
            val actual = JsonUIComponent.Icon(c["icon"]?.stringValue).source(hasApp = { it in app }, hasBuiltIn = { it in builtIn })
            assertEquals(c["expect"]?.stringValue, actual.rawValue, name)
        }
    }
}
