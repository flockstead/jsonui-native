package io.github.flockstead.jsonui.example

import androidx.compose.ui.geometry.Rect
import io.github.flockstead.jsonui.compose.JsonUILayoutRecorder
import kotlin.math.max
import kotlin.math.min

/**
 * 塗った印が地に溶けていないかの検査（#1107）。期待画像と比べずに、描いた絵の上で規則として確かめる。
 *
 * 見るのは、中に何も置かない塗りの箱（[BOXES] の部品で、`props.background` を 1 色で塗り、中に記録したノードの無いもの。色の丸・点・下線など）。
 * 箱の中の画素（塗りと縁）のうち、箱のすぐ外の輪（[RING_GAP]〜[RING_GAP] + [RING_WIDTH] px 外）でいちばん多い色と見分けられる
 * 画素（[ContrastCheck.distinguishable]）が [ContrastCheck.MIN_VISIBLE_SHARE] に満たなければ、印が地に溶けたとする
 * （#763：ダークで黒・紺の色の丸の縁を `@color/shopLine`（#333333）で描いていて、地 #121212 に溶けて丸が見えなかった）。
 *
 * 見ないもの：中に字や部品を描く部品（文字・ボタン・入力欄など。塗りを地に薄く重ねて、中身で見せるのがふつう。文字は [ContrastCheck] が見る）、半透明の塗り（選んでいないときに透明にする下線など）、中にノードを置いた箱（カード・帯。地の上に薄く重ねる
 * のがふつう）、画像・動画・地図の上の箱、見えている所が [ContrastCheck.MIN_AREA_PX] に満たない箱。パネルを開いた画面は
 * 撮らない（[ContrastCheck.capture]）。
 *
 * 判定は [check] の純粋な関数（[FillCheckTest]）。
 */
internal object FillCheck {
    /** 輪を箱からどれだけ離すか（px。縁のぼかしを外す）。 */
    const val RING_GAP = 2

    /** 輪の太さ（px）。 */
    const val RING_WIDTH = 3

    /** 輪の地の色を決めるのに要るいちばん少ない画素数。 */
    private const val MIN_RING_PX = 8

    /** 中に自分では何も描かない箱の部品。 */
    private val BOXES = setOf("column", "row", "stack")

    /** 1 つの塗った箱。[visible] は窓 0 の px の見えている所。 */
    data class Fill(val label: String, val visible: Rect)

    /** [frames]（[JsonUILayoutRecorder.frames]）の、中に何も置かない 1 色の不透明な塗りの箱（[unpainted] の上のものを外す）。 */
    fun fills(frames: List<JsonUILayoutRecorder.Frame>, unpainted: List<Rect>): List<Fill> =
        frames.filter { frame ->
            val color = frame.background ?: return@filter false
            frame.type in BOXES &&
                color.alpha == 255 &&
                frame.visibleBounds.width > 0f && frame.visibleBounds.height > 0f &&
                frames.none { other -> other !== frame && frame.bounds.encloses(other.bounds) } &&
                unpainted.none { it.contains(frame.visibleBounds.center) }
        }.map { Fill("${it.type} ${it.id?.let { id -> "#$id" } ?: it.location}", it.visibleBounds) }

    /** [fills] を窓 0 の絵 [image] の上で確かめた結果（1 件 1 行）。絵が無ければ何も見ない。 */
    fun check(fills: List<Fill>, image: ContrastCheck.Pixels?): List<String> {
        image ?: return emptyList()
        return fills.mapNotNull { fill ->
            val share = visibleShare(image, fill.visible) ?: return@mapNotNull null
            if (share.visible >= ContrastCheck.MIN_VISIBLE_SHARE) return@mapNotNull null
            "地に溶けた塗り: ${fill.label}（地 ${hex(share.background)}、見分けられる画素 ${"%.0f".format(share.visible * 100)}%）"
        }
    }

    /** [bounds] の中で、外の輪の色と見分けられる画素の割合。箱か輪が小さすぎれば null。 */
    fun visibleShare(image: ContrastCheck.Pixels, bounds: Rect): ContrastCheck.Share? {
        val left = max(0, bounds.left.toInt())
        val top = max(0, bounds.top.toInt())
        val right = min(image.width, kotlin.math.ceil(bounds.right).toInt())
        val bottom = min(image.height, kotlin.math.ceil(bounds.bottom).toInt())
        if (right <= left || bottom <= top || (right - left) * (bottom - top) < ContrastCheck.MIN_AREA_PX) return null
        val ring = mutableListOf<Int>()
        val outer = RING_GAP + RING_WIDTH
        for (y in top - outer until bottom + outer) {
            for (x in left - outer until right + outer) {
                if (x !in 0 until image.width || y !in 0 until image.height) continue
                val inside = x in left - RING_GAP until right + RING_GAP && y in top - RING_GAP until bottom + RING_GAP
                if (!inside) ring += image[x, y]
            }
        }
        if (ring.size < MIN_RING_PX) return null
        val background = ContrastCheck.mode(ring)
        var visible = 0
        for (y in top until bottom) {
            for (x in left until right) {
                if (ContrastCheck.distinguishable(image[x, y] or (0xFF shl 24), background)) visible++
            }
        }
        return ContrastCheck.Share(visible.toDouble() / ((right - left) * (bottom - top)), background, background)
    }

    /** [other] が（端を含めて）この枠の中にあるか。 */
    private fun Rect.encloses(other: Rect): Boolean =
        other.left >= left && other.top >= top && other.right <= right && other.bottom <= bottom

    private fun hex(argb: Int): String = "#%06X".format(argb and 0xFFFFFF)
}
