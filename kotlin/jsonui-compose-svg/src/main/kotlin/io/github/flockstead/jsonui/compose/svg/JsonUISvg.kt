package io.github.flockstead.jsonui.compose.svg

import android.graphics.Bitmap
import android.graphics.Canvas
import android.util.Log
import io.github.flockstead.minisvg.SvgDocument
import io.github.flockstead.minisvg.android.draw
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * SVG の画像を描く（#679）。ライブラリは画像を取得しないので、アプリの画像ローダー（`imageProvider`）が取得したバイト列を渡す。
 *
 * ```kotlin
 * val bitmap = if (JsonUISvg.isSvg(bytes)) {
 *     JsonUISvg.decode(bytes, density = LocalDensity.current.density)
 * } else {
 *     BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
 * }
 * ```
 *
 * 読むのも描くのも同じリポジトリの MiniSVG（`svg/`。外部のライブラリに依存しない）。SVG の中の外部の参照（`<image href="https://…">`・
 * 外部の CSS・フォント）は取りに行かない（その部分は描かない）。iOS の `JsonUISVG` と同じ見分け方・同じ大きさの決め方・同じ描き方。
 */
public object JsonUISvg {
    /**
     * 中身が SVG か（拡張子・Content-Type は見ない）。先頭の 1024 バイトを UTF-8 として読み、BOM・空白・XML 宣言・コメント・DOCTYPE の
     * 後が `<svg` で始まるかを見る（決まりは `schema/samples/image/svg-sniff.json`）。gzip した SVG（svgz）は `false`。
     */
    public fun isSvg(bytes: ByteArray): Boolean = SvgSniffer.isSvg(bytes)

    /**
     * SVG を [Bitmap] に描く。読めなければ `null`（理由はログに残す）。
     *
     * 大きさは、SVG の `width`・`height`（無ければ `viewBox` で補い、どちらも無ければブラウザと同じ 300×150）を CSS の px とみなして
     * [density] 倍にする。長い辺が [maxSide] を超えるなら、縦横比を保って [maxSide] に縮める。`width`・`height` に 0 以下を書いた SVG・
     * 幅か高さが 0 の `viewBox` は `null`（決まりは `schema/samples/image/svg-size.json`）。
     *
     * @param density 1 px あたりの画素の数（Compose の `LocalDensity.current.density`）。0 以下は 1 とみなす。
     * @param maxSide 描く画像の長い辺の上限（画素）。1〜16384 に収める。
     */
    public fun decode(
        bytes: ByteArray,
        density: Float = 1f,
        maxSide: Int = 1024,
    ): Bitmap? {
        val result = SvgDocument.parse(bytes)
        for (issue in result.issues) Log.i(TAG, "SVG: ${issue.code.rawValue} ${issue.detail} @ ${issue.location}")
        val doc = result.document ?: run {
            Log.w(TAG, "cannot read SVG")
            return null
        }
        val size =
            svgPixelSize(
                width = doc.width,
                height = doc.height,
                viewBoxWidth = null,
                viewBoxHeight = null,
                density = density.toDouble(),
                maxSide = maxSide,
            ) ?: run {
                Log.w(TAG, "cannot decide SVG size")
                return null
            }
        return try {
            val bitmap = Bitmap.createBitmap(size.width, size.height, Bitmap.Config.ARGB_8888)
            doc.draw(Canvas(bitmap), size.width.toFloat(), size.height.toFloat())
            bitmap
        } catch (e: OutOfMemoryError) {
            Log.w(TAG, "cannot render SVG (${size.width}x${size.height})", e)
            null
        }
    }

    private const val TAG = "JsonUI"
}

/** 描く画像の大きさ（画素）。 */
internal data class SvgPixelSize(
    val width: Int,
    val height: Int,
)

/** 描く画像の長い辺の上限の上限（画素）。アプリが大きすぎる maxSide を渡しても、ここで頭打ちにする。 */
internal const val SVG_MAX_SIDE_CAP = 16384

/**
 * SVG を描く大きさ（画素）を決める。`width`・`height` が無ければ `viewBox` で補い、片方だけなら `viewBox` の縦横比で補う。
 * 決まらない・書いた値が 0 以下か有限でないなら `null`。長い辺が [maxSide] を超えるなら縦横比を保って縮める。各辺は 1 以上。
 */
internal fun svgPixelSize(
    width: Double?,
    height: Double?,
    viewBoxWidth: Double?,
    viewBoxHeight: Double?,
    density: Double,
    maxSide: Int,
): SvgPixelSize? {
    val limit = maxSide.coerceIn(1, SVG_MAX_SIDE_CAP).toDouble()
    val scale = if (density > 0.0 && density.isFinite()) density else 1.0
    if (listOf(width, height, viewBoxWidth, viewBoxHeight).any { it != null && !(it > 0.0 && it.isFinite()) }) return null
    val w = width
    val h = height
    val vw = viewBoxWidth
    val vh = viewBoxHeight
    val (cssW, cssH) =
        when {
            w != null && h != null -> w to h
            w != null && vw != null && vh != null -> w to w * vh / vw
            h != null && vw != null && vh != null -> h * vw / vh to h
            vw != null && vh != null -> vw to vh
            else -> return null
        }
    var pw = cssW * scale
    var ph = cssH * scale
    val long = max(pw, ph)
    if (!long.isFinite()) return null
    if (long > limit) {
        pw = pw * limit / long
        ph = ph * limit / long
    }
    return SvgPixelSize(max(pw.roundToInt(), 1), max(ph.roundToInt(), 1))
}
