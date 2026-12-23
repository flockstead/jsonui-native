package io.github.flockstead.minisvg.android

import android.graphics.Canvas
import android.graphics.DashPathEffect
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.Shader
import android.os.Build
import io.github.flockstead.minisvg.SvgDocument
import io.github.flockstead.minisvg.SvgDocument.Clip
import io.github.flockstead.minisvg.SvgDocument.FillRule
import io.github.flockstead.minisvg.SvgDocument.GradientStop
import io.github.flockstead.minisvg.SvgDocument.Group
import io.github.flockstead.minisvg.SvgDocument.LineCap
import io.github.flockstead.minisvg.SvgDocument.LineJoin
import io.github.flockstead.minisvg.SvgDocument.Matrix
import io.github.flockstead.minisvg.SvgDocument.Node
import io.github.flockstead.minisvg.SvgDocument.PathSegment
import io.github.flockstead.minisvg.SvgDocument.Shape
import kotlin.math.roundToInt

/**
 * 文書を [canvas] の (0, 0)〜([width], [height]) に描きます（[SvgDocument.viewportTransform] で合わせ、外ははみ出さないように切り抜く）。
 *
 * グラデーションの `spread` は、`reflect`・`repeat` も `pad` として描きます（iOS と同じ）。焦点のずれた放射状のグラデーションは
 * Android 12（API 31）から焦点どおりに描き、それより前は中心から描きます。Swift の `SVGDocument.draw(in:size:)` と同じ描き方。
 */
public fun SvgDocument.draw(
    canvas: Canvas,
    width: Float,
    height: Float,
) {
    if (!(width > 0f && height > 0f && width.isFinite() && height.isFinite())) return
    val save = canvas.save()
    canvas.clipRect(0f, 0f, width, height)
    canvas.concat(viewportTransform(width.toDouble(), height.toDouble()).toAndroidMatrix())
    for (node in children) SvgCanvas.draw(node, canvas)
    canvas.restoreToCount(save)
}

/** Android の行列（並びを `[a c e; b d f; 0 0 1]` に直す）。 */
internal fun Matrix.toAndroidMatrix(): android.graphics.Matrix =
    android.graphics.Matrix().apply {
        setValues(floatArrayOf(a.toFloat(), c.toFloat(), e.toFloat(), b.toFloat(), d.toFloat(), f.toFloat(), 0f, 0f, 1f))
    }

/** Canvas でなぞる。判断は読み手（[SvgDocument.parse]）が済ませているので、ここは木をそのまま描くだけ。 */
internal object SvgCanvas {
    fun draw(
        node: Node,
        canvas: Canvas,
    ) {
        val save = canvas.save()
        when (node) {
            is Group -> {
                canvas.concat(node.transform.toAndroidMatrix())
                node.clip?.let { clip(it, canvas) }
                withOpacity(node.opacity, canvas) { for (child in node.children) draw(child, canvas) }
            }
            is Shape -> {
                canvas.concat(node.transform.toAndroidMatrix())
                node.clip?.let { clip(it, canvas) }
                withOpacity(node.opacity, canvas) {
                    node.fill?.let { fill ->
                        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
                        applyPaint(paint, fill.paint, fill.opacity)
                        canvas.drawPath(path(node.path, fill.rule), paint)
                    }
                    node.stroke?.let { stroke ->
                        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                            style = Paint.Style.STROKE
                            strokeWidth = stroke.width.toFloat()
                            strokeCap = when (stroke.cap) {
                                LineCap.ROUND -> Paint.Cap.ROUND
                                LineCap.SQUARE -> Paint.Cap.SQUARE
                                LineCap.BUTT -> Paint.Cap.BUTT
                            }
                            strokeJoin = when (stroke.join) {
                                LineJoin.ROUND -> Paint.Join.ROUND
                                LineJoin.BEVEL -> Paint.Join.BEVEL
                                LineJoin.MITER -> Paint.Join.MITER
                            }
                            strokeMiter = stroke.miterLimit.toFloat()
                            if (stroke.dashes.isNotEmpty()) {
                                pathEffect = DashPathEffect(stroke.dashes.map { it.toFloat() }.toFloatArray(), stroke.dashOffset.toFloat())
                            }
                        }
                        applyPaint(paint, stroke.paint, stroke.opacity)
                        canvas.drawPath(path(node.path, FillRule.NON_ZERO), paint)
                    }
                }
            }
        }
        canvas.restoreToCount(save)
    }

    /** 不透明度が 1 未満なら、まとめて描いてから掛ける（重なった所が濃くならないように）。 */
    private inline fun withOpacity(
        opacity: Double,
        canvas: Canvas,
        body: () -> Unit,
    ) {
        if (opacity >= 1.0) {
            body()
            return
        }
        val layer = canvas.saveLayerAlpha(null, alpha(opacity))
        body()
        canvas.restoreToCount(layer)
    }

    private fun alpha(opacity: Double): Int = (opacity.coerceIn(0.0, 1.0) * 255.0).roundToInt()

    fun path(
        segments: List<PathSegment>,
        rule: FillRule,
    ): Path {
        val path = Path()
        for (s in segments) {
            when (s) {
                is PathSegment.MoveTo -> path.moveTo(s.x.toFloat(), s.y.toFloat())
                is PathSegment.LineTo -> path.lineTo(s.x.toFloat(), s.y.toFloat())
                is PathSegment.CubicTo ->
                    path.cubicTo(s.x1.toFloat(), s.y1.toFloat(), s.x2.toFloat(), s.y2.toFloat(), s.x.toFloat(), s.y.toFloat())
                PathSegment.Close -> path.close()
            }
        }
        path.fillType = if (rule == FillRule.EVEN_ODD) Path.FillType.EVEN_ODD else Path.FillType.WINDING
        return path
    }

    /** 切り抜きの形を合わせた（和）ものの内側だけを描くようにする。形ごとに塗りの規則が違ってもよいように、先に和を取る。 */
    private fun clip(
        clip: Clip,
        canvas: Canvas,
    ) {
        val union = Path()
        for (item in clip.paths) {
            val p = path(item.path, item.rule)
            p.transform(item.transform.toAndroidMatrix())
            // 和を取れなかったら（大きすぎる座標など）、足し合わせた形で近づける（黙って全部を切り抜かないように）。
            if (!union.op(p, Path.Op.UNION)) union.addPath(p)
        }
        canvas.clipPath(union)
    }

    private fun argb(
        color: SvgDocument.Color,
        opacity: Double,
    ): Int {
        val a = (color.alpha * opacity.coerceIn(0.0, 1.0)).roundToInt().coerceIn(0, 255)
        return (a shl 24) or (color.red shl 16) or (color.green shl 8) or color.blue
    }

    private fun applyPaint(
        paint: Paint,
        value: SvgDocument.Paint,
        opacity: Double,
    ) {
        when (value) {
            is SvgDocument.Paint.Solid -> paint.color = argb(value.color, opacity)
            // 長さ 0 の線形・半径が float で 0 になる放射状は、最後の色で塗る（SVG の決まり。Android は半径 0 で例外を投げる）。
            // float にしてあふれる座標も（シェーダを作れず例外になる）。iOS も同じに扱う。
            is SvgDocument.Paint.LinearGradient -> if (
                (value.x1 == value.x2 && value.y1 == value.y2) ||
                !floatFinite(value.x1, value.y1, value.x2, value.y2) ||
                !(value.x2.toFloat() - value.x1.toFloat()).isFinite() ||
                !(value.y2.toFloat() - value.y1.toFloat()).isFinite()
            ) {
                value.stops.lastOrNull()?.let { paint.color = argb(it.color, opacity) }
            } else {
                val shader = LinearGradient(
                    value.x1.toFloat(),
                    value.y1.toFloat(),
                    value.x2.toFloat(),
                    value.y2.toFloat(),
                    colors(value.stops),
                    offsets(value.stops),
                    Shader.TileMode.CLAMP,
                )
                shader.setLocalMatrix(value.transform.toAndroidMatrix())
                paint.shader = shader
                paint.alpha = alpha(opacity)
            }
            is SvgDocument.Paint.RadialGradient -> if (
                !(value.r.toFloat() > 0f) || !floatFinite(value.cx, value.cy, value.r, value.fx, value.fy, value.fr)
            ) {
                value.stops.lastOrNull()?.let { paint.color = argb(it.color, opacity) }
            } else {
                val focused = value.fx != value.cx || value.fy != value.cy || value.fr > 0.0
                val shader = if (focused && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    RadialGradient(
                        value.fx.toFloat(),
                        value.fy.toFloat(),
                        value.fr.toFloat(),
                        value.cx.toFloat(),
                        value.cy.toFloat(),
                        value.r.toFloat(),
                        colors(value.stops).map { android.graphics.Color.pack(it) }.toLongArray(),
                        offsets(value.stops),
                        Shader.TileMode.CLAMP,
                    )
                } else {
                    RadialGradient(
                        value.cx.toFloat(),
                        value.cy.toFloat(),
                        value.r.toFloat(),
                        colors(value.stops),
                        offsets(value.stops),
                        Shader.TileMode.CLAMP,
                    )
                }
                shader.setLocalMatrix(value.transform.toAndroidMatrix())
                paint.shader = shader
                paint.alpha = alpha(opacity)
            }
        }
    }

    private fun floatFinite(vararg values: Double): Boolean = values.all { it.toFloat().isFinite() }

    private fun colors(stops: List<GradientStop>): IntArray = stops.map { argb(it.color, 1.0) }.toIntArray()

    private fun offsets(stops: List<GradientStop>): FloatArray = stops.map { it.offset.toFloat() }.toFloatArray()
}
