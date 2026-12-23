package io.github.flockstead.minisvg

import io.github.flockstead.minisvg.SvgDocument.Clip
import io.github.flockstead.minisvg.SvgDocument.Group
import io.github.flockstead.minisvg.SvgDocument.Matrix
import io.github.flockstead.minisvg.SvgDocument.Node
import io.github.flockstead.minisvg.SvgDocument.Paint
import io.github.flockstead.minisvg.SvgDocument.PathSegment
import io.github.flockstead.minisvg.SvgDocument.Shape
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * 共有の表 `svg/tables/` を読む。Swift の `SVGTableTests` と同じ表・同じ比べ方。
 *
 * `expect` は文書を JSON に書き出したもの（[dump]）と比べる。オブジェクトは `expect` に書いたキーだけを比べ、配列は長さも
 * 比べ、数は 1e-6 までの差を同じとみなす。`issues` は「種類 何が @ 場所」の並びをそのまま比べる。
 */
class SvgTableTest {
    private val root = File(requireNotNull(System.getProperty("minisvg.tablesDir")) { "minisvg.tablesDir is not set" })

    private fun load(name: String): JsonObject = Json.parseToJsonElement(File(root, name).readText()).jsonObject

    @Test
    fun everyTableIsRead() {
        // 表を足したのに読むテストを書き忘れないように、知らない表があれば落とす。
        val names = root.listFiles()?.map { it.name }?.sorted() ?: fail("no tables in $root")
        // render.json は描き手のテスト（minisvg-android の SvgCanvasTest・Swift の SVGRenderTests）が読む。
        assertEquals(listOf("color.json", "parse.json", "render.json"), names)
    }

    /** 入力：`svg`（文字列）・`svgRepeat`（[文字列, 回数] の並びをつないだもの）・`svgBase64`（バイト列）のどれか。 */
    private fun input(
        case: JsonObject,
        name: String,
    ): ByteArray {
        case["svg"]?.let { return it.jsonPrimitive.content.encodeToByteArray() }
        case["svgBase64"]?.let { return java.util.Base64.getDecoder().decode(it.jsonPrimitive.content) }
        val parts = case["svgRepeat"]?.jsonArray ?: fail("$name: svg is missing")
        val out = StringBuilder()
        for (p in parts) {
            val pair = p.jsonArray
            val times = pair[1].jsonPrimitive.content.toInt()
            repeat(times) { out.append(pair[0].jsonPrimitive.content) }
        }
        return out.toString().encodeToByteArray()
    }

    @Test
    fun parseTable() {
        val cases = load("parse.json")["cases"]?.jsonArray ?: fail("cases")
        assertTrue(cases.size > 10, "cases")
        for (c in cases) {
            val case = c.jsonObject
            val name = case["name"]?.jsonPrimitive?.content ?: fail("name")
            val svg = input(case, name)
            val color = case["currentColor"]?.jsonPrimitive?.content?.let { SvgValues.color(it) } ?: SvgDocument.Color(0, 0, 0, 255)
            val result = SvgDocument.parse(svg, color)
            // expect と issues は必ず書く（書き忘れで素通りしないように）。
            val expect = case["expect"] ?: fail("$name: expect is missing")
            val issues = case["issues"]?.jsonArray ?: fail("$name: issues is missing")
            val doc = result.document
            if (expect is JsonNull) {
                assertEquals(null, doc, "$name: document")
            } else {
                if (doc == null) fail("$name: document is null (${result.issues})")
                match(expect, dump(doc), "$name: ")
                case["viewport"]?.jsonArray?.forEach { v ->
                    val size = v.jsonObject["size"]?.jsonArray ?: fail("$name: size")
                    val m = doc.viewportTransform(size[0].jsonPrimitive.doubleOrNull ?: 0.0, size[1].jsonPrimitive.doubleOrNull ?: 0.0)
                    match(v.jsonObject["matrix"] ?: fail("$name: matrix"), matrix(m), "$name: viewport $size ")
                }
            }
            val actual = result.issues.map { "${it.code.rawValue} ${it.detail} @ ${it.location}" }
            assertEquals(issues.map { it.jsonPrimitive.content }, actual, "$name: issues")
        }
    }

    @Test
    fun colorTable() {
        val cases = load("color.json")["cases"]?.jsonArray ?: fail("cases")
        assertTrue(cases.isNotEmpty())
        for (c in cases) {
            val o = c.jsonObject
            val text = o["text"]?.jsonPrimitive?.content ?: fail("text")
            val expect = o["expect"] ?: fail("$text: expect is missing")
            val actual = SvgValues.color(text)?.toString()
            assertEquals(if (expect is JsonNull) null else expect.jsonPrimitive.content, actual, text)
        }
    }

    @Test
    fun namedColorsHave148Entries() {
        assertEquals(148, SvgValues.NAMED.size)
    }

    // ---- 書き出し ----

    private fun num(v: Double) = JsonPrimitive(v)

    private fun str(v: String) = JsonPrimitive(v)

    private fun matrix(m: Matrix) = JsonArray(listOf(m.a, m.b, m.c, m.d, m.e, m.f).map(::num))

    private fun dump(doc: SvgDocument): JsonElement = JsonObject(
        mapOf(
            "width" to num(doc.width),
            "height" to num(doc.height),
            "viewBox" to (doc.viewBox?.let { JsonArray(listOf(it.x, it.y, it.width, it.height).map(::num)) } ?: JsonNull),
            "preserveAspectRatio" to str(doc.preserveAspectRatio.align.rawValue + if (doc.preserveAspectRatio.slice) " slice" else " meet"),
            "children" to JsonArray(doc.children.map(::node)),
        ),
    )

    private fun path(segments: List<PathSegment>): JsonElement = JsonArray(
        segments.flatMap { s ->
            when (s) {
                is PathSegment.MoveTo -> listOf(str("M"), num(s.x), num(s.y))
                is PathSegment.LineTo -> listOf(str("L"), num(s.x), num(s.y))
                is PathSegment.CubicTo -> listOf(str("C"), num(s.x1), num(s.y1), num(s.x2), num(s.y2), num(s.x), num(s.y))
                PathSegment.Close -> listOf(str("Z"))
            }
        },
    )

    private fun clip(c: Clip?): JsonElement = c?.let {
        JsonArray(
            it.paths.map { p ->
                JsonObject(mapOf("path" to path(p.path), "transform" to matrix(p.transform), "rule" to str(p.rule.rawValue)))
            },
        )
    } ?: JsonNull

    private fun paint(p: Paint): JsonElement = when (p) {
        is Paint.Solid -> str(p.color.toString())
        is Paint.LinearGradient -> JsonObject(
            mapOf(
                "linear" to JsonArray(listOf(p.x1, p.y1, p.x2, p.y2).map(::num)),
                "stops" to JsonArray(p.stops.map { JsonArray(listOf(num(it.offset), str(it.color.toString()))) }),
                "spread" to str(p.spread.rawValue),
                "transform" to matrix(p.transform),
            ),
        )
        is Paint.RadialGradient -> JsonObject(
            mapOf(
                "radial" to JsonArray(listOf(p.cx, p.cy, p.r, p.fx, p.fy, p.fr).map(::num)),
                "stops" to JsonArray(p.stops.map { JsonArray(listOf(num(it.offset), str(it.color.toString()))) }),
                "spread" to str(p.spread.rawValue),
                "transform" to matrix(p.transform),
            ),
        )
    }

    private fun node(n: Node): JsonElement = when (n) {
        is Group -> JsonObject(
            mapOf(
                "group" to JsonObject(
                    mapOf(
                        "transform" to matrix(n.transform),
                        "opacity" to num(n.opacity),
                        "clip" to clip(n.clip),
                        "children" to JsonArray(n.children.map(::node)),
                    ),
                ),
            ),
        )
        is Shape -> JsonObject(
            mapOf(
                "path" to path(n.path),
                "transform" to matrix(n.transform),
                "fill" to (
                    n.fill?.let {
                        JsonObject(mapOf("paint" to paint(it.paint), "opacity" to num(it.opacity), "rule" to str(it.rule.rawValue)))
                    } ?: JsonNull
                    ),
                "stroke" to (
                    n.stroke?.let {
                        JsonObject(
                            mapOf(
                                "paint" to paint(it.paint),
                                "opacity" to num(it.opacity),
                                "width" to num(it.width),
                                "cap" to str(it.cap.rawValue),
                                "join" to str(it.join.rawValue),
                                "miterLimit" to num(it.miterLimit),
                                "dashes" to JsonArray(it.dashes.map(::num)),
                                "dashOffset" to num(it.dashOffset),
                            ),
                        )
                    } ?: JsonNull
                    ),
                "opacity" to num(n.opacity),
                "clip" to clip(n.clip),
            ),
        )
    }

    // ---- 比べ方 ----

    private fun match(
        expect: JsonElement,
        actual: JsonElement,
        at: String,
    ) {
        when (expect) {
            is JsonObject -> {
                if (actual !is JsonObject) fail("$at: expected an object, got $actual")
                for ((key, value) in expect) {
                    val a = actual[key] ?: fail("$at$key: missing in $actual")
                    match(value, a, "$at$key.")
                }
            }
            is JsonArray -> {
                if (actual !is JsonArray) fail("$at: expected an array, got $actual")
                assertEquals(expect.size, actual.size, "$at: length ($actual)")
                for (i in expect.indices) match(expect[i], actual[i], "$at$i.")
            }
            is JsonNull -> assertEquals(JsonNull, actual, at)
            is JsonPrimitive -> {
                val e = expect.doubleOrNull.takeIf { !expect.isString && expect.booleanOrNull == null }
                if (e != null) {
                    val a = (actual as? JsonPrimitive)?.doubleOrNull ?: fail("$at: expected $e, got $actual")
                    // NaN も違うとみなす（`abs(e - a) > 1e-6` だと NaN が素通りする）。
                    if (!(abs(e - a) <= 1e-6)) fail("$at: expected $e, got $a")
                } else {
                    assertEquals(expect, actual, at)
                }
            }
        }
    }
}
