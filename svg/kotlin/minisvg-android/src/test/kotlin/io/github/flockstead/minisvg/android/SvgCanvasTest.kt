package io.github.flockstead.minisvg.android

import android.graphics.Bitmap
import android.graphics.Canvas
import io.github.flockstead.minisvg.SvgDocument
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import kotlin.math.abs

/** 共有の表 `svg/tables/render.json` を Canvas で描いて画素を比べる。Swift の `SVGRenderTests` と同じ表・同じ比べ方。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SvgCanvasTest {
    private val root = File(System.getProperty("minisvg.tablesDir") ?: "../../tables")

    @Test
    fun renderTable() {
        val table = Json.parseToJsonElement(File(root, "render.json").readText()).jsonObject
        val cases = table["cases"]?.jsonArray ?: throw AssertionError("cases")
        assertTrue(cases.size > 5)
        // 落ちた行をまとめて出す（最初の 1 つで止めない）。
        val failures = ArrayList<String>()
        for (c in cases) {
            val case = c.jsonObject
            val name = case["name"]?.jsonPrimitive?.content ?: throw AssertionError("name")
            val svg = case["svg"]?.jsonPrimitive?.content ?: throw AssertionError("$name: svg")
            val size = case["size"]?.jsonArray ?: throw AssertionError("$name: size")
            val width = size[0].jsonPrimitive.int
            val height = size[1].jsonPrimitive.int
            val result = SvgDocument.parse(svg.encodeToByteArray())
            val doc = result.document ?: throw AssertionError("$name: ${result.issues}")
            assertEquals(name, emptyList<SvgDocument.Issue>(), result.issues)
            // drawSize があれば、画像（size）のうちその大きさだけに描く（はみ出さないかを見る）。
            val drawSize = case["drawSize"]?.jsonArray ?: size
            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            doc.draw(Canvas(bitmap), drawSize[0].jsonPrimitive.int.toFloat(), drawSize[1].jsonPrimitive.int.toFloat())
            for (p in case["pixels"]?.jsonArray ?: throw AssertionError("$name: pixels")) {
                val px = p.jsonArray
                val x = px[0].jsonPrimitive.int
                val y = px[1].jsonPrimitive.int
                val expect = px[2].jsonPrimitive.content
                val tolerance = if (px.size > 3) px[3].jsonPrimitive.int else 4
                val argb = bitmap.getPixel(x, y)
                val actual = listOf((argb shr 16) and 0xFF, (argb shr 8) and 0xFF, argb and 0xFF, (argb ushr 24) and 0xFF)
                if (!close(actual, expect, tolerance)) failures.add("$name: ($x, $y) expected $expect, got ${hex(actual)}")
            }
        }
        assertTrue(failures.joinToString("\n"), failures.isEmpty())
    }

    private fun close(
        actual: List<Int>,
        expect: String,
        tolerance: Int,
    ): Boolean {
        val e = (0 until 4).map { expect.substring(1 + it * 2, 3 + it * 2).toInt(16) }
        // アルファが 0 の画素は色を比べない。
        if (e[3] == 0) return actual[3] <= tolerance
        return actual.zip(e).all { (a, b) -> abs(a - b) <= tolerance }
    }

    private fun hex(c: List<Int>) = "#" + c.joinToString("") { "%02X".format(it) }
}
