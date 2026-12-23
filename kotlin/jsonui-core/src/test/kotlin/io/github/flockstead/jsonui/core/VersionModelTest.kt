package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.document.JsonUIAppDocument
import io.github.flockstead.jsonui.core.document.JsonUIComponentLibrary
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * `schema/samples/version/model-random.json`（Lean の模型 formal/version が決めた version の読み方）。
 * 画面ドキュメント・アプリの骨格・部品の束の version に versionText をそのまま埋め込んで読む。Swift の `VersionModelTests` と同じ。
 */
class VersionModelTest {
    @Test
    fun versionTable() {
        val cases = Samples.load(File(Samples.root, "version/model-random.json"))["cases"]?.arrayValue ?: fail("cases")
        assertTrue(cases.size >= 100)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val version = c["versionText"]?.stringValue?.let { "\"version\":$it," } ?: ""
            val (actual, issues) = when (c["kind"]?.stringValue) {
                "screen" -> JsonUIDocument.parse("{$version\"body\":{\"type\":\"text\"}}").let { it.version to it.issues }
                "app" -> JsonUIAppDocument.parse("{$version\"tabs\":[{\"id\":\"t0\",\"label\":\"x\",\"route\":\"r0\"}]}")
                    .let { it.version to it.issues }
                "library" -> JsonUIComponentLibrary.parse("{$version\"components\":{}}").let { it.version to it.issues }
                else -> fail("$name: kind")
            }
            assertEquals(c["expected"]?.numberValue?.toInt(), actual, name)
            assertEquals(c["issues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }, issues.map { it.key }, name)
        }
    }
}
