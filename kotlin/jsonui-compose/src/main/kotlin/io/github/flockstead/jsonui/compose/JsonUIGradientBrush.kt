package io.github.flockstead.jsonui.compose

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RadialGradientShader
import androidx.compose.ui.graphics.Shader
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.TileMode
import io.github.flockstead.jsonui.core.component.JsonUIStackAlignment
import io.github.flockstead.jsonui.core.style.JsonUIGradient
import io.github.flockstead.jsonui.core.style.JsonUIRadialGradient
import io.github.flockstead.jsonui.core.style.point

/**
 * グラデーション（仕様 12 節）を、描く範囲 [area]（px）に掛けるブラシ。線形は `from` から `to` へ、放射状は [area] と同じ縦横比の
 * 楕円（[JsonUIEllipticalGradient]）。`start` / `end` と放射状の中心の横の位置は、画面の向きで左右を決める（SwiftUI と同じ）。
 * 呼ぶ側は 2 色以上のときだけ呼ぶ（Android のグラデーションは 2 色未満で例外を投げる）。
 */
internal fun JsonUIGradient.brush(area: Rect, rightToLeft: Boolean): Brush {
    val radial = radial
    if (radial != null) {
        return JsonUIEllipticalGradient(stops.map { it.color.compose }, stops.map { it.location.toFloat() }, area, radial, rightToLeft)
    }
    fun point(at: JsonUIStackAlignment): Offset {
        val (x, y) = at.point(rightToLeft)
        return Offset(area.left + x.toFloat() * area.width, area.top + y.toFloat() * area.height)
    }
    val pairs = stops.map { it.location.toFloat() to it.color.compose }.toTypedArray()
    return Brush.linearGradient(*pairs, start = point(from), end = point(to))
}

/**
 * 放射状のグラデーション。横の半径は [area] の幅 × `radius`、縦の半径は高さ × `radius` の楕円（SwiftUI の `EllipticalGradient` と
 * 同じ形）。円のグラデーションを横の半径で作り、中心について縦に伸び縮みさせる。楕円の外は最後の色（`Clamp`）。
 * 描く大きさ（`createShader` の [Size]）ではなく [area] に掛ける（文字では描いた行の範囲だけに掛けるため）。
 */
private class JsonUIEllipticalGradient(
    private val colors: List<Color>,
    private val positions: List<Float>,
    private val area: Rect,
    private val radial: JsonUIRadialGradient,
    private val rightToLeft: Boolean,
) : ShaderBrush() {
    override fun createShader(size: Size): Shader {
        val (x, y) = radial.center(rightToLeft)
        val center = Offset(area.left + x.toFloat() * area.width, area.top + y.toFloat() * area.height)
        val rx = (radial.radius * area.width).toFloat()
        val ry = (radial.radius * area.height).toFloat()
        // 幅か高さが 0 の範囲には何も見えないが、Android の RadialGradient は半径 0 で例外を投げるので 1 px にする。
        if (!(rx > 0f) || !(ry > 0f)) return RadialGradientShader(center, 1f, colors, positions, TileMode.Clamp)
        val shader = RadialGradientShader(center, rx, colors, positions, TileMode.Clamp)
        shader.setLocalMatrix(android.graphics.Matrix().apply { setScale(1f, ry / rx, center.x, center.y) })
        return shader
    }

    override fun equals(other: Any?): Boolean = other is JsonUIEllipticalGradient &&
        colors == other.colors && positions == other.positions && area == other.area && radial == other.radial && rightToLeft == other.rightToLeft

    override fun hashCode(): Int = listOf(colors, positions, area, radial, rightToLeft).hashCode()
}
