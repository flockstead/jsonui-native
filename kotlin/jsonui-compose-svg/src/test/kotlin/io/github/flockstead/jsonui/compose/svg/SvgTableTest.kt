package io.github.flockstead.jsonui.compose.svg

import io.github.flockstead.jsonui.core.JsonValue
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Base64

/** `schema/samples/image/svg-sniff.json`・`svg-size.json`。Swift 側（`JsonUISVGTests`）と同じ表・同じ判定。 */
class SvgTableTest {
    private val root = File(requireNotNull(System.getProperty("jsonui.samplesDir")) { "jsonui.samplesDir is not set" })

    private fun cases(name: String): List<JsonValue> =
        JsonValue.parse(File(root, "image/$name").readBytes())["cases"]?.arrayValue.orEmpty()

    @Test
    fun sniff() {
        val cases = cases("svg-sniff.json")
        assertTrue(cases.size >= 20)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val bytes =
                c["text"]?.stringValue?.toByteArray(Charsets.UTF_8)
                    ?: Base64.getDecoder().decode(requireNotNull(c["base64"]?.stringValue) { name })
            assertEquals(name, c["expect"]?.boolValue, SvgSniffer.isSvg(bytes))
        }
    }

    @Test
    fun size() {
        val cases = cases("svg-size.json")
        assertTrue(cases.size >= 15)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val input = requireNotNull(c["input"]) { name }
            val actual =
                svgPixelSize(
                    width = input["width"]?.numberValue,
                    height = input["height"]?.numberValue,
                    viewBoxWidth = input["viewBoxWidth"]?.numberValue,
                    viewBoxHeight = input["viewBoxHeight"]?.numberValue,
                    density = requireNotNull(input["density"]?.numberValue) { name },
                    maxSide = requireNotNull(input["maxSide"]?.numberValue) { name }.toInt(),
                )
            assertTrue(name, c.objectValue?.containsKey("expect") == true)
            val expect = c["expect"]?.objectValue
            val expected =
                expect?.let {
                    SvgPixelSize(requireNotNull(it["width"]?.numberValue) { name }.toInt(), requireNotNull(it["height"]?.numberValue) { name }.toInt())
                }
            assertEquals(name, expected, actual)
        }
    }
}
