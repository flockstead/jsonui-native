package io.github.flockstead.jsonui.example

import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.isSpecified
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * 文字が地に溶けていないかの検査（#1107）。期待画像と比べずに、描いた絵の上で規則として確かめる。
 *
 * 文字ごとに、描いた文字の色（文字の配置 [TextLayoutResult] の色。実際に Text に渡った色）と見分けられない画素（濃さの比が
 * [MIN_RATIO] に満たず、色も近い（各色の差が [MAX_CHANNEL_DIFF] 以下）画素。濃さが同じでも赤と青は見分けられる）が、その文字の枠のほとんど（見分けられる画素が [MIN_VISIBLE_SHARE] 未満）を占めたら、
 * 文字が地に溶けたとする（#763：ダークで NEW の札の地が文字と同じ白になって消えた）。地の色は決めない（大きな 1 文字の
 * 丸い札のように、字の画素の方が多い枠でも誤らない。グラデーションの地でも見分けられる画素があれば通る）。
 *
 * 見る文字は、確かめる画面の JSON の文字だけ（[owned]。下のタブで裏に残したほかの画面の文字・Material のバーの文字は見ない）。
 * 見ないもの（ここでは判定できないので、部品カタログの絵に残す）：
 * - 画像・動画・地図の上に重ねた文字（テストでは画像を取得しないので、本当の地が描かれない）。
 * - 色が 1 つに決まらない文字：グラデーションの文字、範囲ごとに色を変えた文字（Markdown・値の印）。
 * - 画面の外の文字（見えている所が [MIN_AREA_PX] に満たない）。
 * - パネル（Dialog の窓）を開いた画面の文字。Robolectric ではパネルの窓だけを撮れず（撮ると下の窓の絵が返る）、下の窓の文字は
 *   パネルの幕に隠れる。パネルの見た目は部品カタログの絵に残す。
 *
 * 判定は [check] の純粋な関数（[ContrastCheckTest]）。
 */
internal object ContrastCheck {
    /** 文字の色とこれより比が小さい画素を、文字と見分けられないとみなす（WCAG の大きな文字の基準 3:1 より緩い）。 */
    const val MIN_RATIO = 1.5

    /** 文字の枠の中で、文字と見分けられる画素（地・縁）が占めるべきいちばん小さい割合。 */
    const val MIN_VISIBLE_SHARE = 0.1

    /** 文字の色と見分けられないとみなす、赤・緑・青のそれぞれの差のいちばん大きい値（0〜255）。 */
    const val MAX_CHANNEL_DIFF = 48

    /** 判定に使う、文字の枠の見えている所のいちばん小さい画素数。 */
    const val MIN_AREA_PX = 24

    /** 本当の地が描かれない部品（テストでは中身を取得しない）。この枠の中の文字は見ない。 */
    private val UNPAINTED = setOf("image", "video", "map")

    /** 1 つの文字。[color] は描いた色（1 つに決まらなければ null）。座標は [root] 番目の窓の px。 */
    data class TextPaint(
        val text: String,
        val root: Int,
        val bounds: Rect,
        val color: Color?,
        /** 実際に Text に渡った見た目（描画の記録 [PaintRecord] が読む）。 */
        val style: TextStyle? = null,
        /** 描いた行の数（描画の記録が読む）。 */
        val lineCount: Int = 0,
    )

    /** 1 つの窓の絵（ARGB の画素、行ごと）。 */
    class Pixels(val width: Int, val height: Int, private val argb: IntArray) {
        operator fun get(x: Int, y: Int): Int = argb[y * width + x]
    }

    /** 画面に描いた文字と、窓ごとの絵（窓が 2 つ以上なら撮らない）。 */
    fun capture(rule: ComposeContentTestRule): Pair<List<TextPaint>, List<Pixels?>> {
        val roots = rule.onAllNodes(isRoot()).fetchSemanticsNodes(atLeastOneRootRequired = false)
        // パネルの窓があるときは撮らない（[owned] がどの文字も見ない）。
        val pixels = if (roots.size == 1) {
            val map = rule.onRoot().captureToImage().toPixelMap()
            listOf(Pixels(map.width, map.height, IntArray(map.width * map.height) { map[it % map.width, it / map.width].toArgbInt() }))
        } else {
            emptyList()
        }
        val rootIds = roots.map { it.id }
        val texts = rule.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.GetTextLayoutResult), useUnmergedTree = true)
            .fetchSemanticsNodes(atLeastOneRootRequired = false)
            .mapNotNull { node ->
                val results = mutableListOf<TextLayoutResult>()
                node.config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(results)
                val layout = results.firstOrNull() ?: return@mapNotNull null
                val root = rootIds.indexOf(node.top().id).takeIf { it >= 0 } ?: return@mapNotNull null
                TextPaint(layout.layoutInput.text.text, root, node.boundsInRoot, layout.singleColor(), layout.layoutInput.style, layout.lineCount)
            }
        return texts to pixels
    }

    /**
     * [texts] のうち、確かめる画面のノード [boxes]（窓 0 の px）が描いた文字。同じ文字を書いたノードの枠が文字の枠の真ん中を
     * 含むもの（下のタブの裏に残したほかの画面の文字を外す）。窓が 2 つ以上（パネルを開いた）なら、どの文字も見ない。
     */
    fun owned(texts: List<TextPaint>, boxes: List<LayoutCheck.Box>): List<TextPaint> {
        if (texts.any { it.root > 0 }) return emptyList()
        return texts.filter { text ->
            val c = text.bounds.center
            boxes.any { it.text == text.text && c.x in it.bounds.left..it.bounds.right && c.y in it.bounds.top..it.bounds.bottom }
        }
    }

    /** [texts] を [pixels] の上で確かめた結果（1 件 1 行）。[unpainted] は本当の地が描かれない枠（画像など。窓 0 の px）。 */
    fun check(texts: List<TextPaint>, pixels: List<Pixels?>, unpainted: List<Rect> = emptyList()): List<String> {
        val out = mutableListOf<String>()
        for (text in texts) {
            if (text.text.isBlank()) continue
            val color = text.color ?: continue
            val image = pixels.getOrNull(text.root) ?: continue
            if (text.root == 0 && unpainted.any { it.contains(text.bounds.center) }) continue
            val share = visibleShare(image, text.bounds, color) ?: continue
            if (share.visible < MIN_VISIBLE_SHARE) {
                val label = text.text.replace("\n", " ").take(30)
                out += "地に溶けた文字: 「$label」（文字 ${hex(share.drawn)}、地 ${hex(share.background)}、見分けられる画素 ${"%.0f".format(share.visible * 100)}%）"
            }
        }
        return out
    }

    /** 文字の枠の中の画素の分かれ方。[visible] は文字と見分けられる画素の割合、[background] はいちばん多い色、[drawn] は地に重ねた文字の色。 */
    class Share(val visible: Double, val background: Int, val drawn: Int)

    /** [bounds] の中で、[color] の文字と見分けられる画素の割合。見えている所が [MIN_AREA_PX] に満たなければ null。 */
    fun visibleShare(image: Pixels, bounds: Rect, color: Color): Share? {
        val left = max(0, bounds.left.toInt())
        val top = max(0, bounds.top.toInt())
        val right = min(image.width, bounds.right.toInt())
        val bottom = min(image.height, bounds.bottom.toInt())
        if (right <= left || bottom <= top || (right - left) * (bottom - top) < MIN_AREA_PX) return null
        val background = background(image, left, top, right, bottom)
        val drawn = color.over(background)
        var visible = 0
        for (y in top until bottom) {
            for (x in left until right) {
                if (distinguishable(image[x, y] or (0xFF shl 24), drawn)) visible++
            }
        }
        return Share(visible.toDouble() / ((right - left) * (bottom - top)), background, drawn)
    }

    /** 枠の中でいちばん多い色（[mode]。半透明の文字を重ねる地に使う）。 */
    private fun background(image: Pixels, left: Int, top: Int, right: Int, bottom: Int): Int =
        mode((top until bottom).flatMap { y -> (left until right).map { x -> image[x, y] } })

    /** [pixels] でいちばん多い色（各色を 16 段に丸めて数え、いちばん多い組の平均。不透明にして返す）。 */
    fun mode(pixels: List<Int>): Int {
        val counts = HashMap<Int, IntArray>()
        for (p in pixels) {
            val bucket = ((p ushr 20) and 0xF00) or ((p ushr 12) and 0xF0) or ((p ushr 4) and 0xF)
            val acc = counts.getOrPut(bucket) { IntArray(4) }
            acc[0]++
            acc[1] += (p ushr 16) and 0xFF
            acc[2] += (p ushr 8) and 0xFF
            acc[3] += p and 0xFF
        }
        val best = counts.values.maxBy { it[0] }
        return (0xFF shl 24) or ((best[1] / best[0]) shl 16) or ((best[2] / best[0]) shl 8) or (best[3] / best[0])
    }

    /** 2 つの不透明な色を見分けられるか（濃さの比が [MIN_RATIO] 以上か、どれかの色の差が [MAX_CHANNEL_DIFF] を超える）。 */
    fun distinguishable(a: Int, b: Int): Boolean {
        val diff = maxOf(
            kotlin.math.abs(((a ushr 16) and 0xFF) - ((b ushr 16) and 0xFF)),
            kotlin.math.abs(((a ushr 8) and 0xFF) - ((b ushr 8) and 0xFF)),
            kotlin.math.abs((a and 0xFF) - (b and 0xFF)),
        )
        return diff > MAX_CHANNEL_DIFF || ratio(a, b) >= MIN_RATIO
    }

    /** 2 つの不透明な色の濃さの比（WCAG 2。1〜21）。 */
    fun ratio(a: Int, b: Int): Double {
        val la = luminance(a)
        val lb = luminance(b)
        return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
    }

    /** 本当の地が描かれない枠（[UNPAINTED] の部品）。 */
    fun unpainted(boxes: List<LayoutCheck.Box>): List<Rect> = boxes.filter { it.type in UNPAINTED }.map { it.visible }

    private fun luminance(argb: Int): Double {
        fun channel(v: Int): Double {
            val c = v / 255.0
            return if (c <= 0.03928) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)
        }
        return 0.2126 * channel((argb ushr 16) and 0xFF) + 0.7152 * channel((argb ushr 8) and 0xFF) + 0.0722 * channel(argb and 0xFF)
    }

    /** 半透明の文字の色を地に重ねた色。 */
    private fun Color.over(background: Int): Int {
        fun mix(fg: Float, bg: Int): Int = (fg * 255 * alpha + bg * (1 - alpha)).toInt().coerceIn(0, 255)
        return (0xFF shl 24) or
            (mix(red, (background ushr 16) and 0xFF) shl 16) or
            (mix(green, (background ushr 8) and 0xFF) shl 8) or
            mix(blue, background and 0xFF)
    }

    private fun hex(argb: Int): String = "#%06X".format(argb and 0xFFFFFF)

    private fun Color.toArgbInt(): Int =
        ((alpha * 255).toInt() shl 24) or ((red * 255).toInt() shl 16) or ((green * 255).toInt() shl 8) or (blue * 255).toInt()

    private fun SemanticsNode.top(): SemanticsNode = parent?.top() ?: this

    /** 文字全体の色（グラデーションの文字・範囲ごとに違う色を付けた文字は null）。 */
    private fun TextLayoutResult.singleColor(): Color? {
        val style = layoutInput.style
        if (style.brush != null || !style.color.isSpecified) return null
        val spans = layoutInput.text.spanStyles
        if (spans.any { (it.item.color.isSpecified && it.item.color != style.color) || it.item.brush != null }) return null
        return style.color
    }
}
