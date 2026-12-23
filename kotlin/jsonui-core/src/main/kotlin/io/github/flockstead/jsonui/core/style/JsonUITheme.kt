package io.github.flockstead.jsonui.core.style

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue

/**
 * アプリのデザインシステムのトークン（色・余白・角丸・文字の組み合わせ）。
 *
 * JSON の `props` では `"@color/primary"`・`"@space/m"`・`"@radius/card"`・`"@typography/body"`・`"@style/button"` の形で参照し、
 * コアが値に置き換える（`docs/spec/schema-v1.md` の 15 節）。名前は正規化せず、コードポイントの並びで比べる。
 * ライト・ダークは [appearance] と [darkColors] で持つ（仕様 15.3 節）。レンダラが端末の設定から [colorScheme] で今の見た目を
 * 決め、[resolved] で色を選んだテーマで解釈する。起動後のブランドカラーの差し替えは、アプリがその時のテーマを渡し直して解釈し直す。
 * 正規等価な名前（NFC と NFD など）を 2 つ持たせないこと（Swift ではそもそも持てない）。
 * 範囲外の値（長さが 0〜10000 でない、`typography` が不正）は、テーマに無いものとして `invalidProp` を報告する。
 */
public data class JsonUITheme(
    /** `@color/<名前>`。 */
    val colors: Map<String, JsonUIColor> = emptyMap(),
    /** `@space/<名前>`（長さ。0〜10000）。 */
    val spaces: Map<String, Double> = emptyMap(),
    /** `@radius/<名前>`（長さ。0〜10000）。 */
    val radii: Map<String, Double> = emptyMap(),
    /** `@typography/<名前>`。 */
    val typography: Map<String, JsonUITypography> = emptyMap(),
    /**
     * `@style/<名前>`（名前付きのスタイル。`props.style` で重ねる `props`。仕様 15.1 節）。12 節のスタイルのキーだけを使い、
     * ほかのキーと `null` の値は使わない。
     */
    val styles: Map<String, Map<String, JsonValue>> = emptyMap(),
    /**
     * `type` ごとの既定のスタイル（`styles` の名前を前から順に重ねる。仕様 15.1 節）。`styles` に無い名前は使わない。
     * `type` のキーがあれば、その `type` の組み込みの既定（[standardStyles]）の代わりになる。空のリストなら既定のスタイルを
     * 何も重ねない（`button` を文字だけで描く）。
     */
    val defaults: Map<String, List<String>> = emptyMap(),
    /**
     * ダークのときだけ使う色（`@color/<名前>`。仕様 15.3 節）。同じ名前の [colors] の代わりになる。JSON では
     * `colors` の値に `{"light": …, "dark": …}` と書いたものの `dark`。
     */
    val darkColors: Map<String, JsonUIColor> = emptyMap(),
    /** 端末のライト・ダークに合わせるか、どちらかに固定するか（仕様 15.3 節）。 */
    val appearance: JsonUIAppearance = JsonUIAppearance.SYSTEM,
) {
    /** 端末の見た目が [system] のときに描く見た目。[appearance] が `light` / `dark` ならそれ（端末の設定によらない）。 */
    public fun colorScheme(system: JsonUIColorScheme): JsonUIColorScheme = fixedScheme ?: system

    /** [appearance] で固定した見た目。`system` なら `null`（端末のまま）。 */
    public val fixedScheme: JsonUIColorScheme?
        get() = appearance.fixedScheme

    /**
     * [scheme] の見た目の色を [colors] に入れたテーマ（[darkColors] は空）。ダークなら [darkColors] が同じ名前の
     * [colors] に勝つ。ほかの値はそのまま。
     */
    public fun resolved(scheme: JsonUIColorScheme): JsonUITheme =
        copy(colors = if (scheme == JsonUIColorScheme.DARK) colors + darkColors else colors, darkColors = emptyMap())

    internal fun lengthToken(token: JsonUIToken): Double? {
        val table = when (token.group) {
            JsonUIToken.Group.SPACE -> spaces
            JsonUIToken.Group.RADIUS -> radii
            else -> return null
        }
        return table[token.name]?.takeIf { it >= 0 && it <= JsonUIStyle.MAX_LENGTH }?.let { if (it == 0.0) 0.0 else it }
    }

    internal fun colorToken(token: JsonUIToken): JsonUIColor? =
        if (token.group == JsonUIToken.Group.COLOR) colors[token.name] else null

    /** 名前付きのスタイルの `props`。12 節のスタイルのキーと `null` でない値だけ（コードで作ったテーマにも同じ決まりを掛ける）。 */
    internal fun style(name: String): Map<String, JsonValue>? =
        styles[name]?.filter { (key, value) -> !value.isNull && key in JsonUIStyle.STYLE_KEYS }

    internal fun typographyToken(token: JsonUIToken): JsonUITypography? =
        if (token.group == JsonUIToken.Group.TYPOGRAPHY) typography[token.name]?.takeIf { it.isValid } else null

    public companion object {
        /**
         * テーマの `defaults` に `type` のキーが無いときに重ねる、組み込みの既定のスタイル（`type` → スタイルの `props`。仕様 15.2 節）。
         *
         * Android では `button` を Material の塗りのボタン（Filled Button）に似せた値で描く。iOS（Swift の実装）は標準の
         * 塗りつぶしのボタンに似せた値で、ここだけはプラットフォームで値が違う。アプリのボタンを使うときは、テーマの
         * `defaults["button"]` に自分のスタイルの名前を入れる（空のリストなら文字だけ）。標準の値をもとに一部だけ変えたスタイルを
         * 作るときに読む（例: 色だけ変えて `styles` に置き、`defaults` で指す）。値は OS の標準の見た目に合わせて変わりうる。
         */
        public val standardStyles: Map<String, Map<String, JsonValue>> = mapOf(
            "button" to mapOf(
                "background" to JsonValue.Str("#6750A4"),
                "color" to JsonValue.Str("#FFFFFF"),
                "cornerRadius" to JsonValue.Number(20.0),
                "padding" to JsonValue.Object(mapOf("horizontal" to JsonValue.Number(24.0), "vertical" to JsonValue.Number(10.0))),
                "fontSize" to JsonValue.Number(14.0),
                "fontWeight" to JsonValue.Str("medium"),
                "textAlign" to JsonValue.Str("center"),
            ),
        )

        /** `type` のノードに先に重ねるスタイルの列。テーマの `defaults` に `type` のキーが無ければ組み込みの既定（仕様 15.2 節）。 */
        internal fun defaultStyles(type: String, theme: JsonUITheme?): List<Map<String, JsonValue>> {
            val names = theme?.defaults?.get(type) ?: return listOfNotNull(standardStyles[type])
            return names.mapNotNull { theme.style(it) }
        }

        /**
         * JSON（`{appearance, colors, spaces, radii, typography, styles, defaults}`）から読みます（`colors` の値は色か `{light, dark}`）。サーバから取得したテーマを使うときのため。
         * 読めない値は [location] の下に `invalidTheme` を報告して読み飛ばす。`null` の値は報告せずに飛ばす。
         */
        public fun parse(json: JsonValue, location: String = "theme", report: JsonUIIssueReporter?): JsonUITheme {
            val root = json.objectValue ?: run {
                if (!json.isNull) report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_THEME, location, "theme must be an object"))
                return JsonUITheme()
            }
            // 報告の順（未知のキー → appearance → colors → … → defaults）を保つため、上から順に読む。
            val reader = ThemeReader(root, location, report)
            reader.reportUnknownKeys()
            val appearance = reader.appearance()
            val (colors, darkColors) = reader.colors()
            val spaces = reader.lengths("spaces")
            val radii = reader.lengths("radii")
            val typography = reader.typography()
            val styles = reader.styles()
            val defaults = reader.defaults(styles)
            return JsonUITheme(colors, spaces, radii, typography, styles, defaults, darkColors, appearance)
        }
    }
}

/** テーマの JSON のまとまり（`colors`・`spaces` など）を 1 つずつ読む。読めない値は [location] の下に `invalidTheme` を報告する。 */
private class ThemeReader(
    private val root: Map<String, JsonValue>,
    private val location: String,
    private val report: JsonUIIssueReporter?,
) {
    private val lengthReader = PropReader(emptyMap(), location, report)

    /** まとまり [name] の `null` でない項目（名前の順）。無い・`null` なら空、オブジェクトでなければ報告して空。 */
    private fun group(name: String): List<Pair<String, JsonValue>> {
        val value = root[name]
        if (value == null || value.isNull) return emptyList()
        val fields = value.objectValue ?: run {
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_THEME, "$location.$name", "expected an object"))
            return emptyList()
        }
        return fields.keys.sorted().map { it to fields.getValue(it) }.filter { !it.second.isNull }
    }

    private fun invalid(at: String, expected: String) {
        report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_THEME, "$location.$at", "expected $expected"))
    }

    fun reportUnknownKeys() {
        for (key in root.keys.sorted()) {
            if (key !in KEYS) report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_THEME, "$location.$key", "unknown theme key"))
        }
    }

    /** `appearance`。無い・`null`・読めないなら `SYSTEM`（読めなければ報告する）。 */
    fun appearance(): JsonUIAppearance {
        val value = root["appearance"]
        if (value == null || value.isNull) return JsonUIAppearance.SYSTEM
        JsonUIAppearance.entries.firstOrNull { it.rawValue == value.stringValue }?.let { return it }
        invalid("appearance", "system, light or dark")
        return JsonUIAppearance.SYSTEM
    }

    /** `colors`。色ならライトに、`{light, dark}` ならライトとダークに入れる。 */
    fun colors(): Pair<Map<String, JsonUIColor>, Map<String, JsonUIColor>> {
        val light = linkedMapOf<String, JsonUIColor>()
        val dark = linkedMapOf<String, JsonUIColor>()
        for ((name, value) in group("colors")) {
            val plain = value.stringValue?.let(JsonUIColor::parse)
            val pair = colorPair(value)
            when {
                plain != null -> light[name] = plain
                pair != null -> {
                    light[name] = pair.first
                    dark[name] = pair.second
                }
                else -> invalid("colors.$name", "${PropReader.COLOR} or {light, dark}")
            }
        }
        return light to dark
    }

    /** 長さのまとまり（`spaces`・`radii`）。 */
    fun lengths(name: String): Map<String, Double> {
        val lengths = linkedMapOf<String, Double>()
        for ((key, value) in group(name)) {
            lengthReader.plainLength(value)?.let { lengths[key] = it } ?: invalid("$name.$key", PropReader.LENGTH)
        }
        return lengths
    }

    fun typography(): Map<String, JsonUITypography> {
        val typography = linkedMapOf<String, JsonUITypography>()
        for ((name, value) in group("typography")) {
            val fields = value.objectValue
            if (fields == null) {
                invalid("typography.$name", "{fontSize, fontWeight}")
            } else {
                typography[name] = JsonUITypography.read(fields, "$location.typography.$name", report)
            }
        }
        return typography
    }

    /** `styles`。12 節のスタイルのキーだけを残し、ほかのキーは報告して捨てる（`null` の値は報告せずに捨てる）。 */
    fun styles(): Map<String, Map<String, JsonValue>> {
        val styles = linkedMapOf<String, Map<String, JsonValue>>()
        for ((name, value) in group("styles")) {
            val fields = value.objectValue
            if (fields == null) {
                invalid("styles.$name", "an object of style props")
                continue
            }
            val props = linkedMapOf<String, JsonValue>()
            for (key in fields.keys.sorted()) {
                val item = fields.getValue(key)
                if (item.isNull) continue
                if (key !in JsonUIStyle.STYLE_KEYS) {
                    report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_THEME, "$location.styles.$name.$key", "only style props (section 12) can be in a style"))
                    continue
                }
                props[key] = item
            }
            styles[name] = props
        }
        return styles
    }

    /** `defaults`。[styles] に定義された `@style/` のトークンだけを名前として残す。 */
    fun defaults(styles: Map<String, Map<String, JsonValue>>): Map<String, List<String>> {
        val defaults = linkedMapOf<String, List<String>>()
        for ((type, value) in group("defaults")) {
            val at = "defaults.$type"
            val items = when (value) {
                is JsonValue.Str -> listOf(value to at)
                is JsonValue.Array -> value.items.mapIndexed { i, item -> item to "$at.$i" }
                else -> {
                    invalid(at, "a @style/ token or an array of them")
                    continue
                }
            }
            val names = items.mapNotNull { (item, itemAt) ->
                val token = JsonUIToken.parse(item)
                if (token != null && token.group == JsonUIToken.Group.STYLE && token.name in styles) {
                    token.name
                } else {
                    invalid(itemAt, "a @style/ token defined in styles")
                    null
                }
            }
            // 文字列・配列を書いたら、名前が 1 つも使えなくても組み込みの既定の代わりにする（報告は上で出している）。
            defaults[type] = names
        }
        return defaults
    }

    private companion object {
        val KEYS = setOf("appearance", "colors", "spaces", "radii", "typography", "styles", "defaults")

        /** `{"light": 色, "dark": 色}`（ちょうどこの 2 つのキーで、どちらも色）。それ以外は `null`。 */
        fun colorPair(value: JsonValue): Pair<JsonUIColor, JsonUIColor>? {
            val fields = value.objectValue?.takeIf { it.size == 2 } ?: return null
            val light = fields["light"]?.stringValue?.let(JsonUIColor::parse) ?: return null
            val dark = fields["dark"]?.stringValue?.let(JsonUIColor::parse) ?: return null
            return light to dark
        }
    }
}

/** テーマの見た目の決め方（JSON の `appearance`。仕様 15.3 節）。 */
public enum class JsonUIAppearance(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 端末のライト・ダークに合わせる（既定）。 */
    SYSTEM("system"),

    /** 端末の設定によらず、いつもライトで描く。 */
    LIGHT("light"),

    /** 端末の設定によらず、いつもダークで描く。 */
    DARK("dark"),
    ;

    /** 固定した見た目。[SYSTEM] なら `null`（端末のまま）。 */
    public val fixedScheme: JsonUIColorScheme?
        get() = when (this) {
            SYSTEM -> null
            LIGHT -> JsonUIColorScheme.LIGHT
            DARK -> JsonUIColorScheme.DARK
        }
}

/** 描く見た目（ライトかダーク）。 */
public enum class JsonUIColorScheme(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** ライト。 */
    LIGHT("light"),

    /** ダーク。 */
    DARK("dark"),
}

/** 文字の組み合わせ（`@typography/<名前>`）。`props` で `fontSize`・`fontWeight` を書けば、そちらが勝つ。 */
public data class JsonUITypography(
    /** 文字の大きさ（0 より大きく 1000 まで）。 */
    val fontSize: Double? = null,
    /** 文字の太さ（100〜900、100 刻み）。 */
    val fontWeight: Int? = null,
) {
    internal val isValid: Boolean
        get() = (fontSize?.let { it > 0 && it <= JsonUITextStyle.MAX_FONT_SIZE } ?: true) &&
            (fontWeight?.let { it in 100..900 && it % 100 == 0 } ?: true)

    internal companion object {
        private val KEYS = setOf("fontSize", "fontWeight")

        fun read(fields: Map<String, JsonValue>, location: String, report: JsonUIIssueReporter?): JsonUITypography {
            val reader = PropReader(fields, location, report, theme = null, code = JsonUIIssue.Code.INVALID_THEME)
            for (key in fields.keys.sorted()) {
                if (key !in KEYS) report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_THEME, "$location.$key", "unknown typography key"))
            }
            return JsonUITypography(JsonUITextStyle.fontSize(reader), JsonUITextStyle.fontWeight(reader))
        }
    }
}

/** `props` に書くトークンの参照（`@<種類>/<名前>`）。 */
internal data class JsonUIToken(val group: Group, val name: String) {
    enum class Group(val rawValue: String) { COLOR("color"), SPACE("space"), RADIUS("radius"), TYPOGRAPHY("typography"), STYLE("style") }

    companion object {
        /** `@<種類>/<名前>` を読む。種類が知らないもの・名前が空なら `null`。トークンの形でない文字列も `null`。 */
        fun parse(value: JsonValue): JsonUIToken? {
            val text = value.stringValue ?: return null
            if (!text.startsWith("@")) return null
            val slash = text.indexOf('/')
            if (slash < 0) return null
            val group = Group.entries.firstOrNull { it.rawValue == text.substring(1, slash) } ?: return null
            val name = text.substring(slash + 1)
            if (name.isEmpty()) return null
            return JsonUIToken(group, name)
        }
    }
}
