package io.github.flockstead.sdui.core.style

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.component.SduiStackAlignment

/**
 * 色（sRGB、各 0〜255）。範囲外の値は 0〜255 に丸めて持つ。
 *
 * JSON では `#RGB`・`#RGBA`・`#RRGGBB`・`#RRGGBBAA` で書く。テーマのトークンで書く形は #14 で決める
 * （そのときも、コアが解決してからこの型で渡す）。
 */
public class SduiColor(red: Int, green: Int, blue: Int, alpha: Int = 255) {
    public val red: Int = red.coerceIn(0, 255)
    public val green: Int = green.coerceIn(0, 255)
    public val blue: Int = blue.coerceIn(0, 255)

    /** 不透明度。255 で不透明。 */
    public val alpha: Int = alpha.coerceIn(0, 255)

    override fun equals(other: Any?): Boolean =
        other is SduiColor && other.red == red && other.green == green && other.blue == blue && other.alpha == alpha

    override fun hashCode(): Int = ((red * 31 + green) * 31 + blue) * 31 + alpha

    /** `#RRGGBBAA`（大文字）。共有のテスト表はこの形で比べる。 */
    override fun toString(): String =
        "#" + listOf(red, green, blue, alpha).joinToString("") { HEX[it shr 4].toString() + HEX[it and 0xF] }

    public companion object {
        private const val HEX = "0123456789ABCDEF"

        /** `#RGB`・`#RGBA`・`#RRGGBB`・`#RRGGBBAA`（大文字小文字は問わない）を読みます。読めなければ `null`。 */
        public fun parse(text: String): SduiColor? {
            if (!text.startsWith("#")) return null
            val digits = text.substring(1).map { hexValue(it) ?: return null }
            return when (digits.size) {
                3, 4 -> {
                    val v = digits.map { it * 17 }
                    SduiColor(v[0], v[1], v[2], if (digits.size == 4) v[3] else 255)
                }
                6, 8 -> {
                    val v = (digits.indices step 2).map { digits[it] * 16 + digits[it + 1] }
                    SduiColor(v[0], v[1], v[2], if (digits.size == 8) v[3] else 255)
                }
                else -> null
            }
        }

        private fun hexValue(c: Char): Int? = when (c) {
            in '0'..'9' -> c - '0'
            in 'A'..'F' -> c - 'A' + 10
            in 'a'..'f' -> c - 'a' + 10
            else -> null
        }
    }
}

/** 幅・高さ。ケースは今後増えうる（割合の指定など）ので、`when` には `else` を書いてください。 */
public sealed interface SduiSize {
    /** 固定の長さ（iOS は pt、Android は dp）。 */
    public data class Fixed(val value: Double) : SduiSize

    /** 親の幅（高さ）いっぱいに広げる。 */
    public data object Fill : SduiSize
}

/** 上下左右の余白（iOS は pt、Android は dp）。左右は書字方向に従う（`start` は日本語・英語では左）。 */
public data class SduiEdgeInsets(
    /** 上の余白。 */
    val top: Double = 0.0,
    /** 書き始め側（日本語・英語では左）の余白。 */
    val start: Double = 0.0,
    /** 下の余白。 */
    val bottom: Double = 0.0,
    /** 書き終わり側（日本語・英語では右）の余白。 */
    val end: Double = 0.0,
)

/**
 * 角ごとの角丸の半径（pt / dp。`cornerRadius`）。左右は書字方向に従う（[topStart] は書き始め側の上の角）。Swift の
 * `SduiCornerRadii` と同じ。
 */
public data class SduiCornerRadii(
    /** 書き始め側の上の角。 */
    val topStart: Double = 0.0,
    /** 書き終わり側の上の角。 */
    val topEnd: Double = 0.0,
    /** 書き始め側の下の角。 */
    val bottomStart: Double = 0.0,
    /** 書き終わり側の下の角。 */
    val bottomEnd: Double = 0.0,
) {
    /** 4 つの角が同じ半径か。 */
    public val isUniform: Boolean get() = topStart == topEnd && topStart == bottomStart && topStart == bottomEnd

    /**
     * 幅 [width]・高さ [height] の枠に収めた半径（仕様 12 節）。負・NaN・無限の角と、負・NaN の大きさは 0 とみなす。
     *
     * 書き始め側の上下の和が短い辺を超えたらその 2 つを同じ比で縮め、書き終わり側も同じに縮め（Compose の
     * `RoundedCornerShape` と同じ）、まだ上・下の辺の長さを超える組が残れば 4 つを同じ比で縮める（Skia の角丸と同じ）。
     * 4 つ同じ値なら短い辺の半分まで。Swift の `SduiCornerRadii.fitted(width:height:)` と同じ。
     */
    public fun fitted(width: Double, height: Double): SduiCornerRadii {
        fun corner(value: Double): Double = if (value.isFinite() && value >= 0) value else 0.0
        fun length(value: Double): Double = if (value >= 0) value else 0.0
        val w = length(width)
        val h = length(height)
        var ts = corner(topStart)
        var te = corner(topEnd)
        var bs = corner(bottomStart)
        var be = corner(bottomEnd)
        val shorter = minOf(w, h)
        if (ts + bs > shorter) {
            val scale = shorter / (ts + bs)
            ts *= scale
            bs *= scale
        }
        if (te + be > shorter) {
            val scale = shorter / (te + be)
            te *= scale
            be *= scale
        }
        var scale = 1.0
        if (ts + te > w) scale = minOf(scale, w / (ts + te))
        if (bs + be > w) scale = minOf(scale, w / (bs + be))
        return SduiCornerRadii(ts * scale, te * scale, bs * scale, be * scale)
    }

    public companion object {
        /** 4 つの角が同じ半径。 */
        public fun all(radius: Double): SduiCornerRadii = SduiCornerRadii(radius, radius, radius, radius)
    }
}

/** 枠線。 */
public data class SduiBorder(
    /** 線の太さ（pt / dp）。JSON で省略すると 1。 */
    val width: Double,
    /** 線の色。 */
    val color: SduiColor,
)

/**
 * 描く位置のずらし（仕様 12 節の `offset`。pt / dp）。並びの中の大きさ・位置は変えず、描く所・押せる所・読み上げの枠だけを
 * 動かす。Swift の `SduiOffset` と同じ。
 */
public data class SduiOffset(
    /** 横のずらし。正は書き終わり側（日本語・英語では右）。 */
    val x: Double = 0.0,
    /** 縦のずらし。正は下。 */
    val y: Double = 0.0,
) {
    public companion object {
        /** `x`・`y` の絶対値の上限（`shadow` の `x`・`y` と同じ）。 */
        public const val MAX_VALUE: Double = 1_000.0
    }
}

/** 枠の外側に落とす影（仕様 12 節の `shadow`）。数の意味は Figma のドロップシャドウ（CSS の `box-shadow`）と同じ。 */
public data class SduiShadow(
    /** 影の色。JSON で省略すると `#00000040`（25% の黒）。 */
    val color: SduiColor = DEFAULT_COLOR,
    /** ぼかし（pt / dp。0〜100）。ガウスぼかしの標準偏差はこの半分。JSON で省略すると 4。 */
    val blur: Double = 4.0,
    /** 横のずらし（pt / dp。-1000〜1000）。正で書き終わり側（日本語・英語では右）。JSON で省略すると 0。 */
    val x: Double = 0.0,
    /** 縦のずらし（pt / dp。-1000〜1000）。正で下。JSON で省略すると 4。 */
    val y: Double = 4.0,
) {
    public companion object {
        /** JSON で `color` を省略したときの色（Figma のドロップシャドウの既定と同じ）。 */
        public val DEFAULT_COLOR: SduiColor = SduiColor(0, 0, 0, 0x40)

        /** `blur` の上限。 */
        internal const val MAX_BLUR: Double = 100.0

        /** `x`・`y` の絶対値の上限。 */
        internal const val MAX_OFFSET: Double = 1_000.0
    }
}

/**
 * どのコンポーネントにも書ける見た目の指定（`props` の `padding`・`width` など）。
 *
 * 決まりは `docs/spec/schema-v1.md` の 12 節。どのプロパティも `null` は「指定なし」。
 * 読めない値は `invalidProp` を報告して、指定が無いものとして扱う。JSON の `null` は「指定なし」で、報告しない
 * （`${state.x}` が未設定のとき）。[resolve] は報告を出すので、レンダラは `props` の評価結果が変わったときだけ呼んでください。
 */
public data class SduiStyle(
    /** 内側の余白。[width] / [height] はこの余白を含む大きさ。 */
    val padding: SduiEdgeInsets? = null,
    /** 幅。`null` なら中身の大きさ。 */
    val width: SduiSize? = null,
    /** 高さ。`null` なら中身の大きさ。 */
    val height: SduiSize? = null,
    /** 幅 ÷ 高さ。 */
    val aspectRatio: Double? = null,
    /** 背景の色。[backgroundGradient] と同時には値を持たない。 */
    val background: SduiColor? = null,
    /** 角丸の半径（pt / dp）。背景と中身をこの角丸で切り抜く。JSON の `cornerRadius` に数を書いたときの値（角ごとのオブジェクトを書いたときは `null` で、半径は [corners] にある）。 */
    val cornerRadius: Double? = null,
    /** 枠線。 */
    val border: SduiBorder? = null,
    /** 不透明度（0〜1）。 */
    val opacity: Double? = null,
    /** 枠の外側に落とす影。 */
    val shadow: SduiShadow? = null,
    /** 背景のグラデーション（`background` にオブジェクトを書いたとき）。 */
    val backgroundGradient: SduiGradient? = null,
    /** 背景と中身を枠の中でぼかす量（0〜100。ぼかしの標準偏差はこの半分）。 */
    val blur: Double? = null,
    /** 背景の下に敷くすりガラス（後ろを透かしてぼかす）。 */
    val material: SduiMaterial? = null,
    /** スタイルの値が変わったときの動き（無ければすぐ切り替える）。 */
    val animation: SduiAnimation? = null,
    /** 安全領域を無視して、状態バー・バーの下まで広げる辺。 */
    val ignoresSafeArea: SduiSafeAreaEdges? = null,
    /** 塗り（`background`・`material`）だけを、安全領域を無視して状態バー・バーの下まで広げる辺。中身と枠は動かさない。 */
    val backgroundIgnoresSafeArea: SduiSafeAreaEdges? = null,
    /** 角ごとの角丸の半径。JSON の `cornerRadius` にオブジェクトを書いたときの値（書かない角は 0）。数を書いたときは `null`。両方に値があればこちらを使う。 */
    val corners: SduiCornerRadii? = null,
    /** 描く位置のずらし（`offset`）。 */
    val offset: SduiOffset? = null,
    /** 幅の下限（余白を含む）。[width] が数のときは、読むときに幅へ当て終わっているので `null`（[maxWidth]・高さも同じ）。 */
    val minWidth: Double? = null,
    /** 幅の上限（余白を含む）。[minWidth] より小さくはならない（下限が勝つ）。 */
    val maxWidth: Double? = null,
    /** 高さの下限（余白を含む）。 */
    val minHeight: Double? = null,
    /** 高さの上限（余白を含む）。[minHeight] より小さくはならない（下限が勝つ）。 */
    val maxHeight: Double? = null,
    /** 利用者の文字の大きさの設定に、どこまで従うか。このノードと子孫の文字に効く。`null` なら外側のノードの指定のまま。 */
    val textScaling: SduiTextScaling? = null,
) {
    /** 描く角丸（[corners]、無ければ [cornerRadius] を 4 つの角に）。`null` なら角丸なし（切り抜かない）。 */
    public val cornerRadii: SduiCornerRadii?
        get() = corners ?: cornerRadius?.let { SduiCornerRadii.all(it) }

    /**
     * 塗り（`background`・`material`）を安全領域の外まで広げる辺（仕様 12 節の `backgroundIgnoresSafeArea`）。Swift の
     * `extendedBackgroundEdges` と同じ。
     *
     * - `ignoresSafeArea` で枠ごと広げた辺は、もう広がっているので含めない。
     * - 角丸・`blur`・`opacity` を書いたノードは、塗りを枠で切る・枠の層に描くので広げない（`null`）。
     */
    val extendedBackgroundEdges: SduiSafeAreaEdges?
        get() {
            val edges = backgroundIgnoresSafeArea ?: return null
            if (cornerRadii != null || blur != null || opacity != null) return null
            val node = ignoresSafeArea
            return SduiSafeAreaEdges.of(
                top = edges.includesTop && node?.includesTop != true,
                bottom = edges.includesBottom && node?.includesBottom != true,
            )
        }

    public companion object {
        /** 名前付きのスタイルを参照する `props` のキー（仕様 15.1 節。読み方は [expand]）。 */
        internal const val STYLE_KEY: String = "style"

        /** 名前付きのスタイルに書けるキー（12 節のスタイル）。 */
        internal val STYLE_KEYS: Set<String> = setOf(
            "padding", "width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "aspectRatio", "background", "cornerRadius", "border", "opacity", "shadow", "offset", "blur", "material", "ignoresSafeArea", "backgroundIgnoresSafeArea", "animation",
            "typography", "fontSize", "fontWeight", "color", "textAlign", "maxLines", "minimumScaleFactor", "textOverflow", "textScaling",
            "fontFamily", "italic", "lineHeight", "letterSpacing", "textDecoration",
        )

        /** `props.style` の配列で使う名前の数の上限。超えた分は報告して読み飛ばす。 */
        public const val MAX_STYLE_REFERENCES: Int = 32

        /**
         * 名前付きのスタイル（仕様 15.1 節）を、評価済みの [props] の下に重ねて返します。
         *
         * 重ねる順は、テーマの `defaults` の [type] の既定（キーが無ければ組み込みの既定 [SduiTheme.standardStyles]）→ `props.style`（`@style/<名前>` かその配列。前から順）→ ノードの
         * `props`（後ろが勝つ）。ノードの値が `null` のキーはスタイルの値を使う。重ねるのはキーごと。
         * `props.style` が `@style/` の形（文字列か、`@style/` の文字列と `null` だけの配列）でなければ、名前付きのスタイルの
         * 参照ではないので、そのまま残して報告しない（カスタムコンポーネントの `style` を壊さない）。参照なら取り除き、
         * テーマに無い名前は `invalidProp`（`<location>.style`、配列なら `<location>.style.<番号>`）を報告して読み飛ばす。
         */
        public fun expand(
            props: Map<String, JsonValue>,
            type: String,
            location: String,
            theme: SduiTheme?,
            report: SduiIssueReporter?,
        ): Map<String, JsonValue> = expandStyles(props, type, location, theme, report)

        /** 長さ（`padding`・`width`・`cornerRadius` など）の上限。 */
        internal const val MAX_LENGTH: Double = 10_000.0

        /** `aspectRatio` の上限。 */
        internal const val MAX_ASPECT_RATIO: Double = 1_000.0

        /**
         * 評価済みの `props` から読みます。[location] は `props` の場所（`body.children.0.props`）。
         * `@color/…`・`@space/…`・`@radius/…` のトークンは [theme] で値に置き換える（無ければ `invalidProp`）。
         */
        public fun resolve(props: Map<String, JsonValue>, location: String, theme: SduiTheme? = null, report: SduiIssueReporter?): SduiStyle {
            val reader = PropReader(props, location, report, theme)
            val background = reader.background("background")
            // 数（トークン）は cornerRadius に、角ごとのオブジェクトは corners に入れる（どちらか一方だけ）。
            val corners = reader.corners("cornerRadius")
            val uniform = reader.isUniformLength("cornerRadius")
            val width = SizeLimits.of(reader.size("width"), reader.length("minWidth"), reader.length("maxWidth"))
            val height = SizeLimits.of(reader.size("height"), reader.length("minHeight"), reader.length("maxHeight"))
            return SduiStyle(
                padding = reader.padding("padding"),
                width = width.size,
                height = height.size,
                aspectRatio = reader.number("aspectRatio", "a number greater than 0 and up to 1000") { it > 0 && it <= MAX_ASPECT_RATIO },
                background = background.first,
                cornerRadius = corners?.takeIf { uniform }?.topStart,
                border = reader.border("border"),
                opacity = reader.number("opacity", "a number from 0 to 1") { it >= 0 && it <= 1 },
                shadow = reader.shadow("shadow"),
                animation = reader.animation("animation"),
                backgroundGradient = background.second,
                blur = reader.number("blur", "a number from 0 to 100") { it >= 0 && it <= SduiShadow.MAX_BLUR },
                material = reader.read("material", "ultraThin, thin, regular or thick") { v ->
                    SduiMaterial.entries.firstOrNull { it.rawValue == v.stringValue }
                },
                ignoresSafeArea = reader.read("ignoresSafeArea", "top, bottom or all") { v ->
                    SduiSafeAreaEdges.entries.firstOrNull { it.rawValue == v.stringValue }
                },
                backgroundIgnoresSafeArea = reader.read("backgroundIgnoresSafeArea", "top, bottom or all") { v ->
                    SduiSafeAreaEdges.entries.firstOrNull { it.rawValue == v.stringValue }
                },
                corners = corners?.takeUnless { uniform },
                offset = reader.offset("offset"),
                minWidth = width.min,
                maxWidth = width.max,
                minHeight = height.min,
                maxHeight = height.max,
                textScaling = reader.read(SduiTextScaling.KEY, "system, fixed or a number from 1 to 10") { SduiTextScaling.parse(it) },
            )
        }
    }
}

/** 1 つの向きの大きさと、その下限・上限。下限が上限より大きければ下限が勝つ。数の大きさには当て終えて、下限・上限を外す（仕様 12 節）。 */
private class SizeLimits(val size: SduiSize?, val min: Double?, val max: Double?) {
    companion object {
        fun of(size: SduiSize?, min: Double?, max: Double?): SizeLimits {
            val upper = if (min != null && max != null) maxOf(min, max) else max
            if (size !is SduiSize.Fixed) return SizeLimits(size, min, upper)
            val length = size.value.coerceAtMost(upper ?: size.value).coerceAtLeast(min ?: 0.0)
            return SizeLimits(SduiSize.Fixed(length), null, null)
        }
    }
}

/** 文字の揃え。左右は書字方向に従う。 */
public enum class SduiTextAlign(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 書き始め側（日本語・英語では左）。 */
    START("start"),

    /** 中央。 */
    CENTER("center"),

    /** 書き終わり側（日本語・英語では右）。 */
    END("end"),
}

/**
 * 文字の見た目の指定（`props` の `fontSize`・`color` など）。`text` など文字を出すコンポーネントが読む。
 *
 * どのプロパティも `null` は「指定なし」（プラットフォームの既定）。読み方は [SduiStyle] と同じ。
 */
public data class SduiTextStyle(
    /** 文字の大きさ（pt / sp）。 */
    val fontSize: Double? = null,
    /** 文字の太さ。100〜900（100 刻み）。400 が標準、700 が太字。 */
    val fontWeight: Int? = null,
    /** 文字の色。[colorGradient] があればその最初の色（グラデーションで塗れない部品が使う）。 */
    val color: SduiColor? = null,
    /** 揃え。 */
    val textAlign: SduiTextAlign? = null,
    /** 1 以上。指定が無ければ行数を制限しない。 */
    val maxLines: Int? = null,
    /** 書体。指定が無ければプラットフォームの標準。 */
    val fontFamily: SduiFontFamily? = null,
    /** 斜体にするか。 */
    val italic: Boolean? = null,
    /** 行の高さ（pt / sp。行の上端から次の行の上端まで）。文字の大きさと同じく、利用者の設定に従って拡大する。 */
    val lineHeight: Double? = null,
    /** 文字の間隔（pt / sp）。負で詰める。 */
    val letterSpacing: Double? = null,
    /** 文字の線。 */
    val textDecoration: SduiTextDecoration? = null,
    /** 文字を塗るグラデーション（`color` にオブジェクトを書いたとき）。`text`（`spans` を含む）・`button`・`markdown` が、描いた文字の範囲全体に掛ける。 */
    val colorGradient: SduiGradient? = null,
    /** [maxLines] の行に入りきらないとき、字の大きさをこの割合まで縮める（0 より大きく 1 以下）。[maxLines] が無ければ使わない。 */
    val minimumScaleFactor: Double? = null,
    /** 入りきらない文字の切り方。指定が無ければ [SduiTextOverflow.ELLIPSIS]。描くときは [clipsOverflow] を見る。 */
    val textOverflow: SduiTextOverflow? = null,
) {
    /** 入りきらない文字を `…` なしで切るか。縮める指定（[minimumScaleFactor]）が効いているときは、縮めた後の末尾を `…` にする（仕様 12 節）。 */
    public val clipsOverflow: Boolean
        get() = textOverflow == SduiTextOverflow.CLIP && (maxLines == null || (minimumScaleFactor ?: 1.0) >= 1)

    public companion object {
        internal const val MAX_FONT_SIZE: Double = 1_000.0
        internal const val MAX_LINES_LIMIT: Int = 1_000
        internal val weightNames: Map<String, Int> = mapOf(
            "ultraLight" to 100, "thin" to 200, "light" to 300, "regular" to 400, "medium" to 500,
            "semibold" to 600, "bold" to 700, "heavy" to 800, "black" to 900,
        )

        /**
         * 評価済みの `props` から読みます。[location] は `props` の場所。
         * `typography`（`@typography/…`）は [theme] から `fontSize`・`fontWeight` を決め、`props` に書いたものがそれに勝つ。
         */
        public fun resolve(props: Map<String, JsonValue>, location: String, theme: SduiTheme? = null, report: SduiIssueReporter?): SduiTextStyle {
            val reader = PropReader(props, location, report, theme)
            val typography = reader.read("typography", "a @typography/ token defined in the theme") { v ->
                SduiToken.parse(v)?.let { theme?.typographyToken(it) }
            }
            val (color, gradient) = reader.colorOrGradient("color", "color")
            val style = SduiTextStyle(
                fontSize = fontSize(reader) ?: typography?.fontSize,
                fontWeight = fontWeight(reader) ?: typography?.fontWeight,
                color = color ?: gradient?.stops?.firstOrNull()?.color,
                colorGradient = gradient,
                textAlign = reader.read("textAlign", "start, center or end") { v -> SduiTextAlign.entries.firstOrNull { it.rawValue == v.stringValue } },
                maxLines = reader.read("maxLines", "an integer from 1 to 1000") { value ->
                    value.numberValue?.takeIf { it >= 1 && it <= MAX_LINES_LIMIT && it == kotlin.math.truncate(it) }?.toInt()
                },
                minimumScaleFactor = reader.number("minimumScaleFactor", "a number greater than 0 and up to 1") { it > 0 && it <= 1 },
                textOverflow = reader.read("textOverflow", "ellipsis or clip") { v -> SduiTextOverflow.entries.firstOrNull { it.rawValue == v.stringValue } },
            )
            return readFontDetails(style, reader)
        }

        internal fun fontSize(reader: PropReader): Double? =
            reader.number("fontSize", "a number greater than 0 and up to 1000") { it > 0 && it <= MAX_FONT_SIZE }

        internal fun fontWeight(reader: PropReader): Int? = reader.read("fontWeight", "a weight name or 100 to 900 by 100") { value ->
            when (value) {
                is JsonValue.Str -> weightNames[value.value]
                is JsonValue.Number -> value.value.takeIf { it >= 100 && it <= 900 && it % 100 == 0.0 }?.toInt()
                else -> null
            }
        }
    }
}

/** `props` の値を読み、読めなければ `invalidProp` を報告する。キーは正規化せず、コードポイントの並びで比べる。 */
internal class PropReader(
    val props: Map<String, JsonValue>,
    private val location: String,
    private val report: SduiIssueReporter?,
    /** トークン（`@color/…` など）を値に置き換えるテーマ。無ければトークンはすべて読めない。 */
    private val theme: SduiTheme? = null,
    /** 読めないときに報告する種類（テーマそのものを読むときは `invalidTheme`）。 */
    private val code: SduiIssue.Code = SduiIssue.Code.INVALID_PROP,
    /** `items`・`key` から作った項目を使い回す場所（`list`・`grid`・`pager`）。無ければ毎回作る。 */
    val entrySlot: io.github.flockstead.sdui.core.component.SduiListEntryCache.Slot? = null,
) {
    /** 入れ子のオブジェクト（`text` の `spans` の要素など）を、同じテーマ・報告先で読む読み手。[at] はそのオブジェクトの場所。 */
    fun nested(fields: Map<String, JsonValue>, at: String): PropReader = PropReader(fields, at, report, theme, code)

    /** 報告先だけを差し替えた読み手（項目を作るときの報告を集めるため）。[entrySlot] は渡さない（渡すと使い回しの中で使い回しを引く）。 */
    fun withReport(report: SduiIssueReporter?): PropReader = PropReader(props, location, report, theme, code)

    /** 報告の場所の頭（`props` の場所）。 */
    val propsLocation: String get() = location

    /** 今の報告先。 */
    val reporter: SduiIssueReporter? get() = report

    /** `null` と、キーが無いものは `null`（報告しない）。読めなければ報告して `null`。 */
    fun <T : Any> read(key: String, expected: String, parse: (JsonValue) -> T?): T? =
        read(props[key], "$location.$key", expected, parse)

    private fun <T : Any> read(value: JsonValue?, at: String, expected: String, parse: (JsonValue) -> T?): T? {
        if (value == null || value.isNull) return null
        parse(value)?.let { return it }
        // 値そのものは載せない（長さの数え方が両実装で違い、文面が揃わないため）。
        report?.invoke(SduiIssue(code, at, "expected $expected"))
        return null
    }

    /** 場所を指定して読む（入れ子のオブジェクトの値）。`null` と無いものは `null`、読めなければ報告して `null`。 */
    fun <T : Any> readAt(value: JsonValue?, at: String, expected: String, parse: (JsonValue) -> T?): T? =
        read(value, at, expected, parse)

    /** [at] に、この読み手の種類（`invalidProp` など）で報告する。 */
    fun reportIssue(at: String, message: String) {
        report?.invoke(SduiIssue(code, at, message))
    }

    /** 知らないキーを [at] の下に報告する（UTF-16 の順）。 */
    fun reportUnknownKeysAt(fields: Map<String, JsonValue>, at: String, known: Set<String>, message: String): Unit =
        reportUnknownKeys(fields, at, known, message)

    /** `<location>.<key>` に `invalidProp` を報告する。 */
    fun reportAt(key: String, message: String) {
        report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, "$location.$key", message))
    }

    fun number(key: String, expected: String, valid: (Double) -> Boolean): Double? =
        read(key, expected) { v -> v.numberValue?.takeIf(valid)?.let(::unsigned) }

    fun length(key: String): Double? = read(key, LENGTH_OR_TOKEN, ::length)

    fun size(key: String): SduiSize? = read(key, "$LENGTH_OR_TOKEN or \"fill\"") { value ->
        if (value.stringValue == "fill") SduiSize.Fill else length(value)?.let { SduiSize.Fixed(it) }
    }

    fun color(key: String): SduiColor? = read(key, COLOR_OR_TOKEN, ::color)

    /** 色の文字列か、テーマにある `@color/…`（配列の中の色など、キーの外の値を読むとき）。読めなければ `null`（報告しない）。 */
    fun colorValue(value: JsonValue): SduiColor? = color(value)

    /** 色の文字列か、テーマにある `@color/…`。 */
    private fun color(value: JsonValue): SduiColor? {
        SduiToken.parse(value)?.let { return theme?.colorToken(it) }
        return value.stringValue?.let(SduiColor::parse)
    }

    fun padding(key: String): SduiEdgeInsets? = read(key, "a length or {top, bottom, start, end, horizontal, vertical}") { value ->
        length(value)?.let { return@read SduiEdgeInsets(it, it, it, it) }
        val fields = value.objectValue ?: return@read null
        reportUnknownKeys(fields, "$location.$key", PADDING_KEYS, "unknown padding key")
        fun side(name: String): Double? = read(fields[name], "$location.$key.$name", LENGTH_OR_TOKEN, ::length)
        val top = side("top")
        val bottom = side("bottom")
        val start = side("start")
        val end = side("end")
        val horizontal = side("horizontal")
        val vertical = side("vertical")
        SduiEdgeInsets(
            top = top ?: vertical ?: 0.0,
            start = start ?: horizontal ?: 0.0,
            bottom = bottom ?: vertical ?: 0.0,
            end = end ?: horizontal ?: 0.0,
        )
    }

    /** 角丸（`cornerRadius`）。長さ（トークンも）なら 4 つの角に同じ値、オブジェクトなら角ごと（書かない角は 0。読めない角はその角に報告して 0）。 */
    fun corners(key: String): SduiCornerRadii? = read(key, "a length or {topStart, topEnd, bottomStart, bottomEnd}") { value ->
        length(value)?.let { return@read SduiCornerRadii.all(it) }
        val fields = value.objectValue ?: return@read null
        reportUnknownKeys(fields, "$location.$key", CORNER_KEYS, "unknown cornerRadius key")
        fun corner(name: String): Double = read(fields[name], "$location.$key.$name", LENGTH_OR_TOKEN, ::length) ?: 0.0
        SduiCornerRadii(
            topStart = corner("topStart"),
            topEnd = corner("topEnd"),
            bottomStart = corner("bottomStart"),
            bottomEnd = corner("bottomEnd"),
        )
    }

    /** [key] の値が、長さ（トークンも）として読めるか（報告はしない）。 */
    fun isUniformLength(key: String): Boolean = props[key]?.let(::length) != null

    fun border(key: String): SduiBorder? {
        val at = "$location.$key"
        val value = props[key]
        if (value == null || value.isNull) return null
        val fields = value.objectValue ?: run {
            report?.invoke(SduiIssue(code, at, "expected {width, color}"))
            return null
        }
        reportUnknownKeys(fields, at, BORDER_KEYS, "unknown border key")
        val width = read(fields["width"], "$at.width", LENGTH_OR_TOKEN, ::length) ?: 1.0
        val rawColor = fields["color"]
        val color = read(rawColor, "$at.color", COLOR_OR_TOKEN, ::color)
        if (color == null) {
            // 色の書き誤りは .color で報告済み。色が無い（null も含む）ときだけ border に報告する。
            if (rawColor == null || rawColor.isNull) {
                report?.invoke(SduiIssue(code, at, "border needs a color"))
            }
            return null
        }
        return SduiBorder(width, color)
    }

    /** `{color, blur, x, y}`。どのキーも省略でき、省略・`null`・読めない値（報告する）は既定値（[SduiShadow]）。 */
    fun shadow(key: String): SduiShadow? {
        val at = "$location.$key"
        val value = props[key]
        if (value == null || value.isNull) return null
        val fields = value.objectValue ?: run {
            report?.invoke(SduiIssue(code, at, "expected {color, blur, x, y}"))
            return null
        }
        reportUnknownKeys(fields, at, SHADOW_KEYS, "unknown shadow key")
        fun number(name: String, expected: String, valid: (Double) -> Boolean): Double? =
            read(fields[name], "$at.$name", expected) { v -> v.numberValue?.takeIf(valid)?.let(::unsigned) }
        val color = read(fields["color"], "$at.color", COLOR_OR_TOKEN, ::color)
        val blur = number("blur", "a number from 0 to 100") { it >= 0 && it <= SduiShadow.MAX_BLUR }
        val offset = "a number from -1000 to 1000"
        val x = number("x", offset) { kotlin.math.abs(it) <= SduiShadow.MAX_OFFSET }
        val y = number("y", offset) { kotlin.math.abs(it) <= SduiShadow.MAX_OFFSET }
        val standard = SduiShadow()
        return SduiShadow(color ?: standard.color, blur ?: standard.blur, x ?: standard.x, y ?: standard.y)
    }

    /** 描く位置のずらし（`offset`）。オブジェクトでなければ報告して `null`。書かない・`null` の軸は 0、読めない軸は報告して 0。 */
    fun offset(key: String): SduiOffset? {
        val at = "$location.$key"
        val value = props[key]
        if (value == null || value.isNull) return null
        val fields = value.objectValue ?: run {
            report?.invoke(SduiIssue(code, at, "expected {x, y}"))
            return null
        }
        reportUnknownKeys(fields, at, OFFSET_KEYS, "unknown offset key")
        fun axis(name: String): Double = read(fields[name], "$at.$name", "a number from -1000 to 1000") { v ->
            v.numberValue?.takeIf { kotlin.math.abs(it) <= SduiOffset.MAX_VALUE }?.let(::unsigned)
        } ?: 0.0
        return SduiOffset(axis("x"), axis("y"))
    }

    /** `background`。色の文字列・`@color/…` なら色、オブジェクトならグラデーション（仕様 12 節）。どちらか一方だけが値を持つ。 */
    fun background(key: String): Pair<SduiColor?, SduiGradient?> = colorOrGradient(key, "background")

    /**
     * 色の文字列・`@color/…` なら色、オブジェクトならグラデーション（`background` と同じ形。文字の `color`）。
     * どちらか一方だけが値を持つ。[kind] は知らないキーの報告の言葉。
     */
    fun colorOrGradient(key: String, kind: String): Pair<SduiColor?, SduiGradient?> {
        val value = props[key]
        if (value == null || value.isNull) return null to null
        val fields = value.objectValue ?: return color(key) to null
        return null to gradient(fields, "$location.$key", kind)
    }

    private fun gradient(fields: Map<String, JsonValue>, outer: String, kind: String): SduiGradient? {
        reportUnknownKeys(fields, outer, setOf("linear", "radial"), "unknown $kind key")
        val linear = fields["linear"]?.takeUnless { it.isNull }
        val radial = fields["radial"]?.takeUnless { it.isNull }
        // 両方あれば線形を使い、放射状を報告する。
        if (linear != null && radial != null) report?.invoke(SduiIssue(code, "$outer.radial", "write only one of linear and radial"))
        if (linear == null && radial != null) return radialGradient(radial, "$outer.radial")
        if (linear == null) {
            report?.invoke(SduiIssue(code, outer, "expected a color, {linear} or {radial}"))
            return null
        }
        val at = "$outer.linear"
        val inner = linear.objectValue ?: run {
            report?.invoke(SduiIssue(code, at, "expected {colors, stops, from, to}"))
            return null
        }
        reportUnknownKeys(inner, at, setOf("colors", "stops", "from", "to"), "unknown gradient key")
        val colors = gradientColors(inner["colors"], "$at.colors")
        fun point(name: String): SduiStackAlignment? = read(inner[name], "$at.$name", POINT) { v ->
            v.stringValue?.let { s -> SduiStackAlignment.entries.firstOrNull { it.rawValue == s } }
        }
        // 片方だけ書いたときは、もう片方をその反対の点にする（`from: "bottom"` だけなら下 → 上）。
        val writtenFrom = point("from")
        val writtenTo = point("to")
        var from = writtenFrom ?: writtenTo?.opposite ?: SduiStackAlignment.TOP
        var to = writtenTo ?: writtenFrom?.opposite ?: SduiStackAlignment.BOTTOM
        if (from == to) {
            report?.invoke(SduiIssue(code, "$at.to", "from and to must differ"))
            from = SduiStackAlignment.TOP
            to = SduiStackAlignment.BOTTOM
        }
        if (colors == null) return null
        val locations = gradientStops(inner["stops"], colors.size, "$at.stops")
            ?: colors.indices.map { it.toDouble() / (colors.size - 1) }
        return SduiGradient(colors.zip(locations) { c, l -> SduiGradientStop(c, l) }, from, to)
    }

    /**
     * 放射状のグラデーション。色・位置の読み方は線形と同じ。`center` は 9 点の名前か `{x, y}`（0〜1）、`radius` は 0 より大きく
     * 10 以下。読めない `center`・`radius` は報告して既定（`center`・0.5）。
     */
    private fun radialGradient(value: JsonValue, at: String): SduiGradient? {
        val fields = value.objectValue ?: run {
            report?.invoke(SduiIssue(code, at, "expected {colors, stops, center, radius}"))
            return null
        }
        reportUnknownKeys(fields, at, setOf("colors", "stops", "center", "radius"), "unknown gradient key")
        val colors = gradientColors(fields["colors"], "$at.colors")
        val (x, y) = radialCenter(fields["center"], "$at.center")
        val radius = read(fields["radius"], "$at.radius", "a number greater than 0 and at most 10") { v ->
            v.numberValue?.takeIf { it > 0 && it <= SduiRadialGradient.MAX_RADIUS }
        } ?: SduiRadialGradient.DEFAULT_RADIUS
        if (colors == null) return null
        val locations = gradientStops(fields["stops"], colors.size, "$at.stops")
            ?: colors.indices.map { it.toDouble() / (colors.size - 1) }
        return SduiGradient(colors.zip(locations) { c, l -> SduiGradientStop(c, l) }, radial = SduiRadialGradient(x, y, radius))
    }

    /** 放射状の中心。9 点の名前か `{x, y}`（どちらも 0〜1。省いた方は 0.5）。読めなければ報告して真ん中。 */
    private fun radialCenter(value: JsonValue?, at: String): Pair<Double, Double> {
        if (value == null || value.isNull) return 0.5 to 0.5
        value.stringValue?.let { name ->
            SduiStackAlignment.entries.firstOrNull { it.rawValue == name }?.let { return it.point(rightToLeft = false) }
            report?.invoke(SduiIssue(code, at, "expected one of topStart, top, topEnd, start, center, end, bottomStart, bottom, bottomEnd or {x, y}"))
            return 0.5 to 0.5
        }
        val fields = value.objectValue ?: run {
            report?.invoke(SduiIssue(code, at, "expected a point name or {x, y}"))
            return 0.5 to 0.5
        }
        reportUnknownKeys(fields, at, setOf("x", "y"), "unknown center key")
        fun fraction(key: String): Double = read(fields[key], "$at.$key", "a number from 0 to 1") { v ->
            v.numberValue?.takeIf { it >= 0 && it <= 1 }?.let(::unsigned)
        } ?: 0.5
        return fraction("x") to fraction("y")
    }

    /** 2〜16 個の色。読めない色が 1 つでもあれば、その場所に報告してグラデーションを描かない。 */
    private fun gradientColors(value: JsonValue?, at: String): List<SduiColor>? {
        val items = value?.arrayValue
        if (items == null || items.size < 2 || items.size > SduiGradient.MAX_COLORS) {
            report?.invoke(SduiIssue(code, at, "expected 2 to ${SduiGradient.MAX_COLORS} colors"))
            return null
        }
        val colors = items.mapIndexedNotNull { i, item ->
            (if (item.isNull) null else color(item)) ?: run {
                report?.invoke(SduiIssue(code, "$at.$i", "expected $COLOR_OR_TOKEN"))
                null
            }
        }
        return if (colors.size == items.size) colors else null
    }

    /** 色と同じ数の 0〜1 の数で、小さい順（同じ値は可）。省略・`null` は等間隔。読めなければ報告して等間隔。 */
    private fun gradientStops(value: JsonValue?, count: Int, at: String): List<Double>? =
        read(value, at, "$count numbers from 0 to 1 in ascending order") { v ->
            val items = v.arrayValue?.takeIf { it.size == count } ?: return@read null
            val out = mutableListOf<Double>()
            for (item in items) {
                val n = item.numberValue ?: return@read null
                // 肯定形で確かめる（NaN はどの比べも偽なので、否定形だと通ってしまう。Swift と同じ）。
                if (!(n >= 0 && n <= 1 && n >= (out.lastOrNull() ?: 0.0))) return@read null
                out.add(unsigned(n))
            }
            out
        }

    /** 知らないキーを報告する（UTF-16 の順）。 */
    private fun reportUnknownKeys(fields: Map<String, JsonValue>, at: String, known: Set<String>, message: String) {
        for (name in fields.keys.sorted()) {
            if (name !in known) report?.invoke(SduiIssue(code, "$at.$name", message))
        }
    }

    /** [lengthOrToken] と同じ（`length` の名前で渡す所のため）。 */
    private fun length(value: JsonValue): Double? = lengthOrToken(value)

    /** 長さの数値か、テーマにある `@space/…`・`@radius/…`（キーの外の値を読むとき）。読めなければ `null`（報告しない）。 */
    fun lengthOrToken(value: JsonValue): Double? =
        plainLength(value) ?: SduiToken.parse(value)?.let { theme?.lengthToken(it) }

    /** 長さの数値（トークンは読まない）。 */
    fun plainLength(value: JsonValue): Double? =
        value.numberValue?.takeIf { it >= 0 && it <= SduiStyle.MAX_LENGTH }?.let(::unsigned)

    /** -0 を 0 にそろえる（data class の等価判定は -0 と 0 を区別するため）。 */
    private fun unsigned(n: Double): Double = if (n == 0.0) 0.0 else n

    companion object {
        const val LENGTH = "a length from 0 to 10000"
        const val COLOR = "#RGB, #RGBA, #RRGGBB or #RRGGBBAA"
        const val LENGTH_OR_TOKEN = "a length from 0 to 10000 or a @space/ or @radius/ token defined in the theme"
        const val COLOR_OR_TOKEN = "#RGB, #RGBA, #RRGGBB, #RRGGBBAA or a @color/ token defined in the theme"
        val PADDING_KEYS = setOf("top", "bottom", "start", "end", "horizontal", "vertical")
        val CORNER_KEYS = setOf("topStart", "topEnd", "bottomStart", "bottomEnd")
        val BORDER_KEYS = setOf("width", "color")
        val SHADOW_KEYS = setOf("color", "blur", "x", "y")
        val OFFSET_KEYS = setOf("x", "y")
        const val POINT = "one of topStart, top, topEnd, start, center, end, bottomStart, bottom, bottomEnd"
    }
}
