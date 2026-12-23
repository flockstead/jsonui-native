package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.style.JsonUIAppearance
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.JsonUIColorScheme
import io.github.flockstead.jsonui.core.style.JsonUICornerRadii
import io.github.flockstead.jsonui.core.style.JsonUIGradient
import io.github.flockstead.jsonui.core.style.JsonUISize
import io.github.flockstead.jsonui.core.style.JsonUIStyle
import io.github.flockstead.jsonui.core.style.JsonUITextStyle
import io.github.flockstead.jsonui.core.style.JsonUITheme
import io.github.flockstead.jsonui.core.style.JsonUITypography
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/style/` の表。Swift 側（`StyleTests`）と同じ表・同じ判定。 */
class StyleTest {
    /** コードで作ったテーマの範囲外の値は、テーマに無いものとして報告する（表のテーマは JSON から読むので届かない）。 */
    @Test
    fun outOfRangeThemeValues() {
        val theme = JsonUITheme(
            spaces = mapOf("neg" to -1.0, "max" to 10_000.0, "big" to 10_001.0, "nan" to Double.NaN, "mz" to -0.0),
            typography = mapOf("bad" to JsonUITypography(fontWeight = 150), "zero" to JsonUITypography(fontSize = 0.0), "ok" to JsonUITypography(fontSize = 12.0)),
        )
        val issues = mutableListOf<JsonUIIssue>()
        val props = mapOf(
            "padding" to JsonValue.Str("@space/neg"), "width" to JsonValue.Str("@space/max"), "height" to JsonValue.Str("@space/big"),
            "cornerRadius" to JsonValue.Str("@space/nan"),
            "border" to JsonValue.Object(mapOf("color" to JsonValue.Str("#000"), "width" to JsonValue.Str("@space/mz"))),
        )
        val style = JsonUIStyle.resolve(props, "props", theme) { issues += it }
        assertEquals(null, style.padding)
        assertEquals(JsonUISize.Fixed(10_000.0), style.width)
        assertEquals(null, style.height)
        assertEquals(null, style.cornerRadius)
        assertEquals(0.0, style.border?.width)
        assertTrue(1.0 / (style.border?.width ?: 1.0) > 0, "-0 must be read as 0")
        for ((token, ok) in listOf("bad" to false, "zero" to false, "ok" to true)) {
            val text = JsonUITextStyle.resolve(mapOf("typography" to JsonValue.Str("@typography/$token")), "props", theme) { issues += it }
            assertEquals(if (ok) 12.0 else null, text.fontSize, token)
        }
        assertEquals(
            listOf("invalidProp@props.cornerRadius", "invalidProp@props.height", "invalidProp@props.padding", "invalidProp@props.typography", "invalidProp@props.typography"),
            issues.map { it.key }.sorted(),
        )
    }

    /** 長さの -0 は 0 として読む（表の比べ方では -0 と 0 を見分けられないので、符号を直接見る）。 */
    @Test
    fun negativeZeroDurationIsReadAsZero() {
        val style = JsonUIStyle.resolve(mapOf("animation" to JsonValue.parse("""{"duration": -0.0}""")), "props", null, null)
        assertTrue(1.0 / (style.animation?.duration ?: -1.0) > 0, "-0 must be read as 0")
        val document = JsonUIDocument.parse(JsonValue.parse("""{"body": {"type": "text", "transition": {"type": "fade", "duration": -0.0}}}"""))
        assertTrue(1.0 / (document.body.transition?.animation?.duration ?: -1.0) > 0, "-0 must be read as 0")
    }

    /** `schema/samples/theme/` の表。 */
    @Test
    fun themeTables() {
        val files = Samples.files("theme")
        assertTrue(files.isNotEmpty(), "theme tables are missing")
        var total = 0
        var expandRows = 0
        var resolveRows = 0
        for (file in files) {
            val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("${file.name}: cases are missing")
            for (c in cases) {
                total += 1
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val issues = mutableListOf<JsonUIIssue>()
                val theme = JsonUITheme.parse(c["theme"] ?: JsonValue.Null) { issues += it }
                val props = c["props"]?.objectValue
                if (props != null) {
                    // 名前付きのスタイルの行（styles.json）。表のテーマに問題があってはいけない。
                    assertEquals(emptyList(), issues.map { it.key }, "$name: the table's theme has issues")
                    expandRows += 1
                    val type = c["type"]?.stringValue ?: fail("$name: type is missing")
                    val expanded = JsonUIStyle.expand(props, type, "props", theme) { issues += it }
                    // 組み込みの既定が重なる行は、プラットフォームごとの期待値（Android の値。仕様 15.2 節）。
                    // 行の形: expect か、expectIOS と expectAndroid の組の、どちらか一方だけ。
                    val pair = c["expectIOS"] != null && c["expectAndroid"] != null
                    assertTrue((c["expect"] != null) != pair && (c["expectIOS"] != null) == (c["expectAndroid"] != null), "$name: write either expect or both expectIOS and expectAndroid")
                    val expected = c["expectAndroid"] ?: c["expect"] ?: JsonValue.Null
                    assertTrue(JsonValue.Object(expanded).strictlyEquals(expected), "$name: $expanded, expected $expected")
                    assertEquals((c["issues"]?.arrayValue ?: emptyList()).mapNotNull { it.stringValue }.sorted(), issues.map { it.key }.sorted(), name)
                    continue
                }
                val typography = theme.typography.mapValues { (_, t) ->
                    JsonValue.Object(
                        buildMap {
                            t.fontSize?.let { put("fontSize", JsonValue.Number(it)) }
                            t.fontWeight?.let { put("fontWeight", JsonValue.Number(it.toDouble())) }
                        },
                    )
                }
                val actual = JsonValue.Object(
                    mapOf(
                        "colors" to JsonValue.Object(theme.colors.mapValues { JsonValue.Str(it.value.toString()) }),
                        "spaces" to JsonValue.Object(theme.spaces.mapValues { JsonValue.Number(it.value) }),
                        "radii" to JsonValue.Object(theme.radii.mapValues { JsonValue.Number(it.value) }),
                        "typography" to JsonValue.Object(typography),
                        "styles" to JsonValue.Object(theme.styles.mapValues { JsonValue.Object(it.value) }),
                        "defaults" to JsonValue.Object(theme.defaults.mapValues { (_, names) -> JsonValue.Array(names.map { JsonValue.Str(it) }) }),
                        "darkColors" to JsonValue.Object(theme.darkColors.mapValues { JsonValue.Str(it.value.toString()) }),
                        "appearance" to JsonValue.Str(theme.appearance.rawValue),
                    ),
                )
                val expected = c["expect"] ?: JsonValue.Null
                assertTrue(actual.strictlyEquals(expected), "$name: $actual, expected $expected")
                // 端末がライト / ダークのときの描く見た目と色（仕様 15.3 節）。
                if (c["resolve"] != null) resolveRows += 1
                for ((system, want) in c["resolve"]?.objectValue ?: emptyMap()) {
                    val systemScheme = JsonUIColorScheme.entries.firstOrNull { it.rawValue == system } ?: fail("$name: $system")
                    val scheme = theme.colorScheme(systemScheme)
                    assertEquals(want["scheme"]?.stringValue, scheme.rawValue, "$name: $system")
                    val colors = theme.resolved(scheme)
                    assertEquals(emptyMap(), colors.darkColors, "$name: $system")
                    val got = JsonValue.Object(colors.colors.mapValues { JsonValue.Str(it.value.toString()) })
                    assertTrue(got.strictlyEquals(want["colors"] ?: JsonValue.Null), "$name: $system: $got")
                }
                assertEquals((c["issues"]?.arrayValue ?: emptyList()).mapNotNull { it.stringValue }.sorted(), issues.map { it.key }.sorted(), name)
            }
        }
        assertTrue(total >= 12, "only $total theme cases")
        assertTrue(expandRows >= 30, "only $expandRows named style cases")
        assertTrue(resolveRows >= 7, "only $resolveRows appearance cases with resolve")
    }

    /** 固定した見た目と、コードで作ったテーマの `darkColors` だけにある名前（ダークのときだけある。仕様 15.3 節）。 */
    @Test
    fun appearanceAndDarkOnlyColors() {
        assertEquals(null, JsonUITheme().fixedScheme)
        assertEquals(JsonUIColorScheme.LIGHT, JsonUITheme(appearance = JsonUIAppearance.LIGHT).fixedScheme)
        assertEquals(JsonUIColorScheme.DARK, JsonUITheme(appearance = JsonUIAppearance.DARK).fixedScheme)
        val red = JsonUIColor(255, 0, 0)
        val theme = JsonUITheme(darkColors = mapOf("glow" to red))
        assertEquals(null, theme.resolved(JsonUIColorScheme.LIGHT).colors["glow"])
        assertEquals(red, theme.resolved(JsonUIColorScheme.DARK).colors["glow"])
        val issues = mutableListOf<JsonUIIssue>()
        val props = mapOf("background" to JsonValue.Str("@color/glow"))
        val dark = JsonUIStyle.resolve(props, "props", theme.resolved(JsonUIColorScheme.DARK)) { issues += it }
        assertEquals(emptyList(), issues.map { it.key })
        assertEquals(red, dark.background)
        JsonUIStyle.resolve(props, "props", theme.resolved(JsonUIColorScheme.LIGHT)) { issues += it }
        assertEquals(listOf("invalidProp@props.background"), issues.map { it.key })
    }

    /** コードで作ったテーマも、スタイルのキーでないもの・null・styles に無い defaults の名前は使わない（報告しない。仕様 15.1 節）。 */
    @Test
    fun codeBuiltThemeStylesUseOnlyStyleProps() {
        val theme = JsonUITheme(
            styles = mapOf("a" to mapOf("style" to JsonValue.Str("@style/b"), "bind" to JsonValue.Str("state.x"), "color" to JsonValue.Null, "padding" to JsonValue.Number(8.0))),
            defaults = mapOf("button" to listOf("missing", "a")),
        )
        val issues = mutableListOf<JsonUIIssue>()
        val props = mapOf("style" to JsonValue.Str("@style/a"))
        assertEquals(mapOf<String, JsonValue>("padding" to JsonValue.Number(8.0)), JsonUIStyle.expand(props, "text", "props", theme) { issues += it })
        assertEquals(mapOf<String, JsonValue>("padding" to JsonValue.Number(8.0)), JsonUIStyle.expand(emptyMap(), "button", "props", theme) { issues += it })
        assertEquals(emptyList(), issues)
    }

    /**
     * `defaults.button` を書けば、使える名前が 1 つも無くても組み込みの既定の代わりになる（文字だけ。仕様 15.1・15.2 節）。
     * コードで作ったテーマは報告せず、JSON から読んだテーマはパースで `invalidTheme` を報告する。
     */
    @Test
    fun defaultsWithNoUsableNameTurnTheStandardOff() {
        val issues = mutableListOf<JsonUIIssue>()
        val props = mapOf("title" to JsonValue.Str("OK"))
        val coded = JsonUITheme(defaults = mapOf("button" to listOf("missing")))
        assertEquals(props, JsonUIStyle.expand(props, "button", "props", coded) { issues += it })
        assertEquals(emptyList(), issues.map { it.key })
        val json = JsonValue.Object(mapOf("defaults" to JsonValue.Object(mapOf("button" to JsonValue.Str("@style/missing")))))
        val parsed = JsonUITheme.parse(json) { issues += it }
        assertEquals(listOf("invalidTheme@theme.defaults.button"), issues.map { it.key })
        assertEquals(props, JsonUIStyle.expand(props, "button", "props", parsed) { issues += it })
        // 書いていなければ組み込みの既定が付く（上の 2 つが組み込みを消していることの対照）。
        assertTrue(JsonUIStyle.expand(props, "button", "props", JsonUITheme(), null).containsKey("background"))
    }

    @Test
    fun styleTables() {
        val files = Samples.files("style")
        assertTrue(files.isNotEmpty(), "style tables are missing")
        var total = 0
        for (file in files) {
            val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("${file.name}: cases are missing")
            assertTrue(cases.isNotEmpty(), "${file.name}: no cases")
            for (c in cases) {
                total += 1
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val props = c["props"]?.objectValue ?: fail("$name: props is missing")
                val theme = theme(c, name)
                val issues = mutableListOf<JsonUIIssue>()
                val style = JsonUIStyle.resolve(props, "props", theme) { issues += it }
                val text = JsonUITextStyle.resolve(props, "props", theme) { issues += it }
                val actual = describe(style, text)
                val expected = c["expect"] ?: JsonValue.Object(emptyMap())
                assertTrue(actual.strictlyEquals(expected), "$name: $actual, expected $expected")
                assertEquals(
                    c["issues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }.sorted(),
                    issues.map { "${it.code.rawValue}@${it.location}" }.sorted(),
                    name,
                )
            }
        }
        assertTrue(total > 50)
    }

    @Test
    fun colorDescription() {
        assertEquals("#000F10FF", JsonUIColor(0, 15, 16).toString())
        assertEquals(JsonUIColor(0, 255, 17), JsonUIColor.parse("#0f1"))
        // 範囲外は 0〜255 に丸める（toString が落ちない）。
        assertEquals("#FF0000FF", JsonUIColor(300, -1, 0).toString())
        assertEquals(JsonUIColor(255, 0, 0), JsonUIColor(300, -1, 0))
    }

    /** 解釈の結果を、表の expect と同じ形の JSON にする（指定されたものだけ）。 */
    private fun describe(style: JsonUIStyle, text: JsonUITextStyle): JsonValue {
        val out = mutableMapOf<String, JsonValue>()
        fun num(n: Number) = JsonValue.Number(n.toDouble())
        fun size(s: JsonUISize): JsonValue = when (s) {
            is JsonUISize.Fixed -> num(s.value)
            JsonUISize.Fill -> JsonValue.Str("fill")
        }
        style.padding?.let { p ->
            out["padding"] = JsonValue.Object(mapOf("top" to num(p.top), "start" to num(p.start), "bottom" to num(p.bottom), "end" to num(p.end)))
        }
        style.width?.let { out["width"] = size(it) }
        style.height?.let { out["height"] = size(it) }
        style.aspectRatio?.let { out["aspectRatio"] = num(it) }
        style.background?.let { out["background"] = JsonValue.Str(it.toString()) }
        // 数で書いたときは数、角ごとのオブジェクトで書いたときはオブジェクト（どちらか一方だけが値を持つ）。
        val radius = style.cornerRadius
        val corners = style.corners
        if (corners != null) {
            out["cornerRadius"] = if (radius != null) {
                JsonValue.Str("both cornerRadius and corners")
            } else {
                JsonValue.Object(
                    mapOf(
                        "topStart" to num(corners.topStart),
                        "topEnd" to num(corners.topEnd),
                        "bottomStart" to num(corners.bottomStart),
                        "bottomEnd" to num(corners.bottomEnd),
                    ),
                )
            }
        } else if (radius != null) {
            out["cornerRadius"] = num(radius)
        }
        style.offset?.let { out["offset"] = JsonValue.Object(mapOf("x" to num(it.x), "y" to num(it.y))) }
        style.border?.let { out["border"] = JsonValue.Object(mapOf("width" to num(it.width), "color" to JsonValue.Str(it.color.toString()))) }
        style.backgroundGradient?.let { out["background"] = gradientJson(it) }
        style.shadow?.let {
            out["shadow"] = JsonValue.Object(
                mapOf("color" to JsonValue.Str(it.color.toString()), "blur" to num(it.blur), "x" to num(it.x), "y" to num(it.y)),
            )
        }
        style.animation?.let { out["animation"] = JsonValue.Object(mapOf("duration" to num(it.duration), "curve" to JsonValue.Str(it.curve.rawValue))) }
        style.opacity?.let { out["opacity"] = num(it) }
        style.blur?.let { out["blur"] = num(it) }
        style.material?.let { out["material"] = JsonValue.Str(it.rawValue) }
        style.ignoresSafeArea?.let { out["ignoresSafeArea"] = JsonValue.Str(it.rawValue) }
        style.backgroundIgnoresSafeArea?.let {
            out["backgroundIgnoresSafeArea"] = JsonValue.Str(it.rawValue)
            // 塗りを実際に広げる辺（ignoresSafeArea・角丸などで変わる）。
            out["extendedBackgroundEdges"] = style.extendedBackgroundEdges?.let { e -> JsonValue.Str(e.rawValue) } ?: JsonValue.Null
        }
        text.fontSize?.let { out["fontSize"] = num(it) }
        text.fontWeight?.let { out["fontWeight"] = num(it) }
        text.color?.let { out["color"] = JsonValue.Str(it.toString()) }
        text.colorGradient?.let { g ->
            // グラデーションの文字の color は最初の色（違えば表と合わないキーを足して落とす）。
            if (text.color != g.stops.firstOrNull()?.color) out["colorIsNotFirstStop"] = JsonValue.Bool(true)
            out["color"] = gradientJson(g)
        }
        text.textAlign?.let { out["textAlign"] = JsonValue.Str(it.rawValue) }
        text.maxLines?.let { out["maxLines"] = num(it) }
        text.minimumScaleFactor?.let { out["minimumScaleFactor"] = num(it) }
        text.fontFamily?.let { out["fontFamily"] = JsonValue.Str(it.rawValue) }
        text.italic?.let { out["italic"] = JsonValue.Bool(it) }
        text.lineHeight?.let { out["lineHeight"] = num(it) }
        text.letterSpacing?.let { out["letterSpacing"] = num(it) }
        text.textDecoration?.let { out["textDecoration"] = JsonValue.Str(it.rawValue) }
        return JsonValue.Object(out)
    }

    /** グラデーションを表の形に。線形は `{linear: {stops, from, to}}`、放射状は `{radial: {stops, center: [x, y], radius}}`。 */
    private fun gradientJson(g: JsonUIGradient): JsonValue {
        fun num(n: Number) = JsonValue.Number(n.toDouble())
        val stops = g.stops.map { JsonValue.Object(mapOf("color" to JsonValue.Str(it.color.toString()), "location" to num(it.location))) }
        val r = g.radial
        val fields = if (r != null) {
            "radial" to JsonValue.Object(
                mapOf("stops" to JsonValue.Array(stops), "center" to JsonValue.Array(listOf(num(r.x), num(r.y))), "radius" to num(r.radius)),
            )
        } else {
            "linear" to JsonValue.Object(mapOf("stops" to JsonValue.Array(stops), "from" to JsonValue.Str(g.from.rawValue), "to" to JsonValue.Str(g.to.rawValue)))
        }
        return JsonValue.Object(mapOf(fields))
    }

    internal companion object {
        /** 表の `theme`（あれば）をテーマとして読む。表のテーマに問題があってはいけない。 */
        fun theme(c: JsonValue, name: String): JsonUITheme? {
            val json = c["theme"] ?: return null
            val issues = mutableListOf<JsonUIIssue>()
            val theme = JsonUITheme.parse(json) { issues += it }
            assertEquals(emptyList(), issues.map { it.key }, "$name: the table's theme has issues")
            return theme
        }
    }

    /** 共有の表 `schema/samples/corners/fit.json`（角ごとの半径を枠に収める）。Swift の `CornerFitTableTests` と同じ。 */
    @Test
    fun cornerFitTable() {
        val file = Samples.files("corners").first { it.name == "fit.json" }
        val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("cases")
        assertTrue(cases.isNotEmpty(), "cases")

        // 数か、"Infinity" / "NaN" と書いた数。
        fun number(value: JsonValue?): Double = when (value) {
            is JsonValue.Number -> value.value
            JsonValue.Str("Infinity") -> Double.POSITIVE_INFINITY
            JsonValue.Str("NaN") -> Double.NaN
            else -> fail("not a number: $value")
        }
        fun radii(value: JsonValue?): JsonUICornerRadii = JsonUICornerRadii(
            topStart = number(value?.get("topStart")),
            topEnd = number(value?.get("topEnd")),
            bottomStart = number(value?.get("bottomStart")),
            bottomEnd = number(value?.get("bottomEnd")),
        )
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val actual = radii(c["corners"]).fitted(number(c["width"]), number(c["height"]))
            val expect = radii(c["expect"])
            assertEquals(expect.topStart, actual.topStart, 1e-9, name)
            assertEquals(expect.topEnd, actual.topEnd, 1e-9, name)
            assertEquals(expect.bottomStart, actual.bottomStart, 1e-9, name)
            assertEquals(expect.bottomEnd, actual.bottomEnd, 1e-9, name)
        }
    }
}
