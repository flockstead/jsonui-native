package io.github.flockstead.jsonui.example

import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.isSpecified
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.isSpecified
import io.github.flockstead.jsonui.compose.JsonUILayoutRecorder
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.JsonUIGradient
import io.github.flockstead.jsonui.core.style.JsonUISize
import io.github.flockstead.jsonui.core.style.JsonUIStyle
import io.github.flockstead.jsonui.core.style.JsonUITextStyle
import java.io.File
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * 描画の記録（#1107）。見本の画面で、部品が実際に使った大きさ・位置・塗り・角丸・枠線・余白・文字の見た目を、絵でなく
 * 文字で書き出し、前に書き出したもの（`src/test/paint/<アプリ>/<画面>.txt`）と比べる。絵の比べ（Roborazzi）と違い、どの部品の
 * 何が変わったかがそのまま差分に出て、画素のゆらぎで落ちない。
 *
 * 1 行目から順に、
 * - ノード 1 つに 1 行（場所の順）：`<場所>[<項目のキー>] <type>[ #id] @<x>,<y> <幅>x<高さ>` に、レンダラがその枠に掛けたスタイル
 *   （[JsonUILayoutRecorder.Frame.style]）と文字の見た目（[JsonUILayoutRecorder.Frame.textStyle]）のうち書いたものを足す。
 *   iOS の `PaintRecord` と同じ書き方（大きさは OS の文字の幅で違うので、比べるのは同じ OS の記録どうし）。
 * - `text "<文字>"` で始まる行：描いた文字 1 つに 1 行（窓の中の全部。部品の中の文字・バーの文字を含む）。Text に実際に渡った
 *   見た目（`TextLayoutResult` の大きさ・太さ・書体・色・揃え・行の数）を書く。Android だけ。
 *
 * 長さは dp（四捨五入）。位置と大きさ（`@x,y`・`幅x高さ`）は 1 までの違いを同じとみなす（丸めのゆらぎ）。ほかの値は文字どおりに比べる。
 *
 * 書き出すのはスクショを撮り直すとき（`recordRoborazziDebug`。PR のラベル `record-screenshots`）。違うときだけ書き換える。
 */
internal object PaintRecord {
    /** 記録を置くフォルダ（`examples/android/src/test/paint`。build.gradle.kts が渡す）。 */
    private val directory: File? get() = System.getProperty("jsonui.paintDir")?.let(::File)

    /** 撮り直しの run か（Roborazzi の record）。 */
    private val recording: Boolean get() = System.getProperty("roborazzi.test.record") == "true"

    /** 文字の記録に書く文字の長さの上限（長い文はここで切る）。 */
    private const val MAX_TEXT = 40

    /**
     * 画面 [frames]（[JsonUILayoutRecorder.frames]）と描いた文字 [texts] の記録。長さは px を [density] で dp にする。
     * [pixels] は窓 0 の絵（パネルの窓を開いて撮らなかったら null。塗りの色を絵から読まない）。
     */
    fun lines(
        frames: List<JsonUILayoutRecorder.Frame>,
        texts: List<ContrastCheck.TextPaint>,
        density: Float,
        pixels: ContrastCheck.Pixels?,
    ): List<String> {
        val nodes = frames
            .map { frame ->
                val painted = pixels?.let { drawn(frame, frames, it, density) }.orEmpty()
                (frame.location to frame.itemKeys.joinToString(",")) to listOf(node(frame, density), painted).filter { it.isNotEmpty() }.joinToString(" ")
            }
            .sortedWith(compareBy({ it.first.first }, { it.first.second }))
            .map { it.second }
        val drawn = texts
            .sortedWith(compareBy({ it.root }, { it.bounds.top }, { it.bounds.left }, { it.text }))
            .map { text(it, density) }
        return nodes + drawn
    }

    /** ノード 1 つの行。 */
    fun node(frame: JsonUILayoutRecorder.Frame, density: Float): String = buildString {
        append(frame.location)
        if (frame.itemKeys.isNotEmpty()) append(frame.itemKeys.joinToString(",", "[", "]"))
        append(' ').append(frame.type)
        frame.id?.let { append(" #").append(it) }
        append(' ').append(geometry(frame.bounds, density))
        frame.style?.let { style(it) }?.takeIf { it.isNotEmpty() }?.let { append(' ').append(it) }
        frame.textStyle?.let { textStyle(it) }?.takeIf { it.isNotEmpty() }?.let { append(" | ").append(it) }
    }

    /**
     * 塗り・枠線を書いたノードの、描いた絵から読んだ色（実際に描かれた色。レンダラが色を写し違えた・角丸で切らなかった・枠線を
     * 描かなかったら変わる）。`fill=` は枠の中（縁 [EDGE_INSET] px と、中のノードの枠を除く）でいちばん多い色、`tl=` は左上の角から
     * 1 px 内の色（角丸なら外の地の色）、`edge=` は枠線を書いたとき上の辺の真ん中の線の色。絵の外にはみ出したノードは読まない。
     * iOS の `PaintRecord.drawn` と同じ。
     */
    fun drawn(frame: JsonUILayoutRecorder.Frame, frames: List<JsonUILayoutRecorder.Frame>, pixels: ContrastCheck.Pixels, density: Float): String {
        val style = frame.style ?: return ""
        if (style.background == null && style.border == null) return ""
        val b = frame.bounds
        val left = b.left.roundToInt()
        val top = b.top.roundToInt()
        val right = b.right.roundToInt()
        val bottom = b.bottom.roundToInt()
        if (left < 0 || top < 0 || right > pixels.width || bottom > pixels.height || right - left < 4 || bottom - top < 4) return ""
        val inner = frames.filter { other ->
            other !== frame && other.bounds.width > 0f && other.bounds.left >= b.left && other.bounds.top >= b.top &&
                other.bounds.right <= b.right && other.bounds.bottom <= b.bottom
        }.map { it.bounds }
        val parts = mutableListOf<String>()
        if (style.background != null) {
            val colors = mutableListOf<Int>()
            for (y in top + EDGE_INSET until bottom - EDGE_INSET) {
                for (x in left + EDGE_INSET until right - EDGE_INSET) {
                    if (inner.none { x + 0.5f in it.left..it.right && y + 0.5f in it.top..it.bottom }) colors += pixels[x, y]
                }
            }
            if (colors.size >= MIN_FILL_PX) parts += "fill=${rgb(ContrastCheck.mode(colors))}"
        }
        parts += "tl=${rgb(pixels[left + 1, top + 1])}"
        style.border?.let { border ->
            val inset = (border.width * density / 2).toInt().coerceAtLeast(0)
            parts += "edge=${rgb(pixels[(left + right) / 2, (top + inset).coerceAtMost(bottom - 1)])}"
        }
        return parts.joinToString(" ")
    }

    /** 塗りの色を読むときに外す縁（px。角丸・枠線のにじみ）。 */
    private const val EDGE_INSET = 2

    /** 塗りの色を決めるのに要るいちばん少ない画素数。 */
    private const val MIN_FILL_PX = 16

    private fun rgb(argb: Int): String = "#%06X".format(argb and 0xFFFFFF)

    /** 描いた文字 1 つの行。 */
    fun text(text: ContrastCheck.TextPaint, density: Float): String = buildString {
        append("text ").append(quote(text.text))
        if (text.root > 0) append(" window=").append(text.root)
        append(' ').append(geometry(text.bounds, density))
        val style = text.style ?: return@buildString
        append(" size=").append(unit(style.fontSize))
        style.fontWeight?.let { append(" weight=").append(it.weight) }
        style.fontStyle?.let { append(" style=").append(it) }
        style.fontFamily?.let { append(" family=").append(it) }
        if (style.brush != null) {
            append(" color=brush")
        } else if (style.color.isSpecified) {
            append(" color=").append(hex(style.color))
        }
        if (style.textAlign != TextAlign.Unspecified) append(" align=").append(style.textAlign)
        if (style.lineHeight.isSpecified) append(" lh=").append(unit(style.lineHeight))
        if (style.letterSpacing.isSpecified) append(" ls=").append(unit(style.letterSpacing))
        style.textDecoration?.let { append(" deco=").append(it) }
        append(" lines=").append(text.lineCount)
    }

    /** スタイルのうち書いたもの（iOS の `PaintRecord.style` と同じ書き方）。 */
    fun style(style: JsonUIStyle): String = listOfNotNull(
        style.padding?.let { "pad=${num(it.top)},${num(it.end)},${num(it.bottom)},${num(it.start)}" },
        style.width?.let { "w=${size(it)}" },
        style.height?.let { "h=${size(it)}" },
        style.aspectRatio?.let { "ratio=${num(it)}" },
        style.background?.let { "bg=${hex(it)}" },
        style.backgroundGradient?.let { "bg=${gradient(it)}" },
        style.cornerRadii?.let {
            if (it.isUniform) "r=${num(it.topStart)}" else "r=${num(it.topStart)},${num(it.topEnd)},${num(it.bottomEnd)},${num(it.bottomStart)}"
        },
        style.border?.let { "border=${num(it.width)}${hex(it.color)}" },
        style.opacity?.let { "opacity=${num(it)}" },
        style.shadow?.let { "shadow=${num(it.x)},${num(it.y)},${num(it.blur)}${hex(it.color)}" },
        style.blur?.let { "blur=${num(it)}" },
        style.material?.let { "material=${it.rawValue}" },
        style.offset?.let { "offset=${num(it.x)},${num(it.y)}" },
        style.ignoresSafeArea?.let { "ignoresSafeArea=${it.rawValue}" },
        style.backgroundIgnoresSafeArea?.let { "backgroundIgnoresSafeArea=${it.rawValue}" },
    ).joinToString(" ")

    /** 文字の見た目のうち書いたもの（iOS の `PaintRecord.textStyle` と同じ書き方）。 */
    fun textStyle(style: JsonUITextStyle): String = listOfNotNull(
        style.fontSize?.let { "font=${num(it)}" },
        style.fontWeight?.let { "weight=$it" },
        style.fontFamily?.let { "family=${it.rawValue}" },
        style.italic?.takeIf { it }?.let { "italic" },
        style.colorGradient?.let { "color=${gradient(it)}" } ?: style.color?.let { "color=${hex(it)}" },
        style.textAlign?.let { "align=${it.rawValue}" },
        style.maxLines?.let { "maxLines=$it" },
        style.lineHeight?.let { "lh=${num(it)}" },
        style.letterSpacing?.let { "ls=${num(it)}" },
        style.textDecoration?.let { "deco=${it.rawValue}" },
        style.minimumScaleFactor?.let { "minScale=${num(it)}" },
    ).joinToString(" ")

    /**
     * 記録 [expected] と今の記録 [actual] の違い（1 件 1 行。同じなら空）。位置と大きさは 1 までの違いを同じとみなす。
     */
    fun differences(expected: List<String>, actual: List<String>): List<String> {
        val out = mutableListOf<String>()
        val count = maxOf(expected.size, actual.size)
        for (i in 0 until count) {
            val e = expected.getOrNull(i)
            val a = actual.getOrNull(i)
            if (e != null && a != null && same(e, a)) continue
            out += "${i + 1} 行目\n  前: ${e ?: "（無い）"}\n  今: ${a ?: "（無い）"}"
            if (out.size >= MAX_REPORTED) {
                out += "（ほかにも違いがある。前と今の行の数 ${expected.size} / ${actual.size}）"
                break
            }
        }
        return out
    }

    /** 落ちたときに出す違いの数の上限。 */
    private const val MAX_REPORTED = 20

    /** 2 行が同じか。位置（`@x,y`）と大きさ（`幅x高さ`）の数は 1 までの違いを許す。 */
    fun same(expected: String, actual: String): Boolean {
        if (expected == actual) return true
        val e = expected.split(' ')
        val a = actual.split(' ')
        if (e.size != a.size) return false
        return e.indices.all { i -> e[i] == a[i] || near(e[i], a[i]) }
    }

    private val position = Regex("""^@(-?\d+),(-?\d+)$""")
    private val extent = Regex("""^(-?\d+)x(-?\d+)$""")

    private val drawnColor = Regex("""^(fill|tl|edge)=#([0-9A-F]{6})$""")

    /** 絵から読んだ色の、同じとみなす 1 チャンネルあたりの差（画素のゆらぎ。iOS のスクショの比べと同じ 3）。 */
    private const val COLOR_TOLERANCE = 3

    /**
     * 角の色（`tl=`）の、同じとみなす差。角丸の縁のにじみの画素なので、後ろの色のわずかな違いで揺れる（iOS の動きの見本で 4 揺れた）。
     * 角丸の有無（塗りの色と外の地の色）の違いはこれよりずっと大きい。
     */
    private const val CORNER_TOLERANCE = 12

    private fun near(e: String, a: String): Boolean {
        drawnColor.matchEntire(e)?.let { me ->
            val ma = drawnColor.matchEntire(a) ?: return false
            if (me.groupValues[1] != ma.groupValues[1]) return false
            val x = me.groupValues[2].toInt(16)
            val y = ma.groupValues[2].toInt(16)
            val tolerance = if (me.groupValues[1] == "tl") CORNER_TOLERANCE else COLOR_TOLERANCE
            return listOf(16, 8, 0).all { shift -> abs((x shr shift and 0xFF) - (y shr shift and 0xFF)) <= tolerance }
        }
        for (pattern in listOf(position, extent)) {
            val me = pattern.matchEntire(e) ?: continue
            val ma = pattern.matchEntire(a) ?: return false
            return (1..2).all { abs(me.groupValues[it].toInt() - ma.groupValues[it].toInt()) <= 1 }
        }
        return false
    }

    /**
     * `<アプリ>/<名前>` の記録と比べ、違いを返す（撮り直しの run なら、違うときだけ書き換えて空を返す）。記録のフォルダが無い
     * （Gradle の外で回した）なら何も見ない。
     */
    fun verify(name: String, actual: List<String>): List<String> {
        val directory = directory ?: return emptyList()
        val file = File(directory, "$name.txt")
        val expected = if (file.isFile) file.readLines().filter { it.isNotEmpty() } else null
        if (recording) {
            if (expected == null || differences(expected, actual).isNotEmpty()) {
                file.parentFile.mkdirs()
                file.writeText(actual.joinToString("\n", postfix = "\n"))
            } else {
                // 今回の run で確かめたものとして残す（撮り直しのワークフローが、触らなかった記録＝消した画面の記録を消す）。
                file.setLastModified(System.currentTimeMillis())
            }
            return emptyList()
        }
        expected ?: return listOf("描画の記録 ${file.path} が無い（PR にラベル record-screenshots を付けて書き出す）")
        return differences(expected, actual)
    }

    private fun geometry(bounds: Rect, density: Float): String {
        fun dp(px: Float): Int = (px / density).roundToInt()
        return "@${dp(bounds.left)},${dp(bounds.top)} ${dp(bounds.width)}x${dp(bounds.height)}"
    }

    private fun size(size: JsonUISize): String = when (size) {
        is JsonUISize.Fixed -> num(size.value)
        JsonUISize.Fill -> "fill"
    }

    private fun gradient(gradient: JsonUIGradient): String =
        (if (gradient.radial != null) "radial(" else "linear(") + gradient.stops.joinToString(">") { hex(it.color) } + ")"

    /** 数（整数なら小数点なし、ほかは小数 2 桁まで）。 */
    fun num(value: Double): String {
        if (value == value.roundToInt().toDouble()) return value.roundToInt().toString()
        return "%.2f".format(java.util.Locale.ROOT, value).trimEnd('0').trimEnd('.')
    }

    private fun unit(value: TextUnit): String = if (value.isSpecified) num(value.value.toDouble()) else "-"

    fun hex(color: JsonUIColor): String =
        "#%02X%02X%02X".format(color.red, color.green, color.blue) + if (color.alpha == 255) "" else "%02X".format(color.alpha)

    private fun hex(color: Color): String = hex(
        JsonUIColor(
            (color.red * 255).roundToInt(),
            (color.green * 255).roundToInt(),
            (color.blue * 255).roundToInt(),
            (color.alpha * 255).roundToInt(),
        ),
    )

    /**
     * 記録に書く文字（[MAX_TEXT] 個のコードポイントで切る。絵文字のサロゲートの片割れを残さない）。`\`・`"` と制御文字は逃がす
     * （行を割らない）。
     */
    fun quote(text: String): String {
        val points = text.codePointCount(0, text.length)
        val cut = if (points > MAX_TEXT) text.substring(0, text.offsetByCodePoints(0, MAX_TEXT)) + "…" else text
        val escaped = buildString {
            for (c in cut) {
                when {
                    c == '\\' -> append("\\\\")
                    c == '"' -> append("\\\"")
                    c == '\n' -> append("\\n")
                    c.code < 0x20 || c.code == 0x7F -> append("\\u%04X".format(c.code))
                    else -> append(c)
                }
            }
        }
        return "\"" + escaped + "\""
    }
}
