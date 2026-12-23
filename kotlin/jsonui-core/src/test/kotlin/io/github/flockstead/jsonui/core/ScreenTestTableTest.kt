package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.testing.JsonUIScreenTest
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * 画面のユニットテストの実行器（`JsonUIScreenTest`、#1066）を、共有の表 `schema/samples/screen-tests/` で確かめる。
 * 失敗は手順の番号・確かめ・先で比べる（文言は比べない）。Swift 側（`ScreenTestTableTests`）と同じ表・同じ判定。
 */
class ScreenTestTableTest {
    @Test
    fun screenTestTables() = runBlocking {
        val files = Samples.files("screen-tests")
        assertTrue(files.isNotEmpty(), "screen-tests tables are missing")
        var total = 0
        val failures = mutableListOf<String>()
        for (file in files) {
            for (c in Samples.load(file)["cases"]?.arrayValue ?: fail("${file.name}: no cases")) {
                total++
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val document = JsonUIDocument.parse(c["screen"] ?: fail("$name: screen"))
                val result = withTimeout(10_000) { JsonUIScreenTest.run(document, c["test"] ?: fail("$name: test")) }
                val actual = result.failures.map { "${it.step} ${it.check.rawValue} ${it.target}" }
                val expected = c["expect"]?.get("failures")?.arrayValue.orEmpty().map {
                    "${it["step"]?.numberValue?.toInt()} ${it["check"]?.stringValue} ${it["target"]?.stringValue}"
                }
                if (actual != expected) failures += "$name: $actual (${result.failures.map { it.message }}), expected $expected"
            }
        }
        assertEquals(emptyList(), failures)
        assertTrue(total >= 10)
    }
}
