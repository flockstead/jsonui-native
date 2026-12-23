package io.github.flockstead.jsonui.example

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.serialization.JsonUIAppCapabilities
import kotlinx.serialization.serializer
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Test
import java.io.File

/**
 * 見本のアプリの能力宣言（`examples/shared/capabilities.json`。公開前の検査 `check-screens --capabilities` が読む）の `custom` が、
 * アプリの型 [DemoAction] と同じこと（#1069）。型に足して宣言を直し忘れると、ここで落ちる。
 */
class CapabilitiesContractTest {
    @Test
    fun declarationMatchesDemoAction() {
        val path = System.getProperty("jsonui.capabilities")
        if (path == null) {
            fail("jsonui.capabilities が無い（build.gradle.kts が渡す）")
            return
        }
        val declared = JsonValue.parse(File(path).readText())
        assertEquals(emptyList<String>(), JsonUIAppCapabilities.differences(declared, actions = serializer<DemoAction>()))
    }
}
