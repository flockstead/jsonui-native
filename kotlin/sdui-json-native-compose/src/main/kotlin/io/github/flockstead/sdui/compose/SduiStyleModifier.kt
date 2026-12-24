package io.github.flockstead.sdui.compose

import android.os.Build
import androidx.compose.foundation.Indication
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.indication
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlurEffect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.addOutline
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.layout
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.constrainWidth
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.isFinite
import androidx.compose.ui.unit.isSpecified
import androidx.compose.ui.unit.sp
import io.github.flockstead.sdui.core.component.SduiAlignment
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiStackAlignment
import io.github.flockstead.sdui.core.style.SduiAspectRatioFit
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiCornerRadii
import io.github.flockstead.sdui.core.style.SduiFontFamily
import io.github.flockstead.sdui.core.style.SduiGradient
import io.github.flockstead.sdui.core.style.SduiMaterial
import io.github.flockstead.sdui.core.style.SduiSafeAreaEdges
import io.github.flockstead.sdui.core.style.SduiShadow
import io.github.flockstead.sdui.core.style.SduiSize
import io.github.flockstead.sdui.core.style.SduiStyle
import io.github.flockstead.sdui.core.style.SduiTextAlign
import io.github.flockstead.sdui.core.style.SduiTextDecoration
import io.github.flockstead.sdui.core.style.SduiTextStyle
import kotlin.math.roundToInt

/** 押したときの反応を、押す範囲とは別の所（角丸の切り抜きの内側）に描くための組。 */
internal class SduiPressIndication(val source: InteractionSource, val indication: Indication)

/** sRGB の色。 */
internal val SduiColor.compose: Color get() = Color(red, green, blue, alpha)

/**
 * 仕様 12 節の順番（外側から `opacity` → `shadow` → `border` → 角丸で切り抜き → `background` → 枠 → `padding` → 中身）で
 * スタイルを掛ける。Compose の Modifier は先に書いたものが外側になるので、外側から順に書く（SwiftUI と逆）。
 * 固定の幅・高さは [maxLength] で頭打ちにする（Compose の制約で表せない大きさで例外にしない）。
 * [alignment] は、枠が中身より大きいときの中身の置き場所（並べるものは自分の揃え。仕様 13 節）。
 * [alpha] は `opacity` に掛ける薄さ（押せないボタンの 0.4）。
 * [fill] は、塗りを枠の外へ広げる高さ（`backgroundIgnoresSafeArea` と、上のバーを隠した画面のルートの状態バーの帯。
 * 仕様 1.4 節・12 節）。グラデーションは広げた範囲全体に 1 つ掛ける（iOS の背景を安全領域まで広げたのと同じ）。
 *
 * [cappedAxis] は、残りを分け合う向きに上限（`maxWidth` / `maxHeight`）があるときのその向き。分けた長さと上限の小さい方ちょうどにする。
 *
 * [press] は押したときの OS の反応（Android の波紋）。角丸で切り抜いた内側・背景の上に描き、角丸の外へはみ出させない。
 *
 * 影は `alpha` の層の外に描き、色に不透明度を掛ける。1 未満の `alpha` の層は枠の大きさの画面外のバッファに描くので、
 * 中に置くと枠の外の影が切れる（SwiftUI の `opacity` は切らない）。
 */
internal fun Modifier.sduiStyle(
    style: SduiStyle,
    maxLength: Dp,
    alignment: Alignment = Alignment.TopStart,
    alpha: Float = 1f,
    dark: Boolean = false,
    fill: SduiFillExtension = SduiFillExtension.NONE,
    press: SduiPressIndication? = null,
    sizeMemory: SduiSizeKindMemory? = null,
    cappedAxis: SduiAxis? = null,
): Modifier {
    var m = this
    val opacity = (style.opacity?.toFloat() ?: 1f) * alpha
    val shape: Shape = style.cornerRadii?.shape ?: RectangleShape
    style.shadow?.let { m = m.sduiShadow(it, shape, opacity) }
    if (style.opacity != null || opacity < 1f) m = m.alpha(opacity)
    // 枠線は枠の内側に描く（SwiftUI の strokeBorder と同じ）。
    style.border?.let { m = m.border(it.width.dp, it.color.compose, shape) }
    // 角丸か blur を指定したときだけ切り抜く（どちらも無ければ、枠をはみ出す中身も切らない）。
    // blur は切り抜きの内側でぼかし、ぼかしを枠の外にはみ出させない（SwiftUI と同じ）。
    if (style.cornerRadii != null || style.blur != null) m = m.clip(shape)
    // 押したときの波紋は、切り抜きの内側で背景・中身の上に描く（押す範囲の clickable は外で、波紋を出さない）。
    press?.let { m = m.indication(it.source, it.indication) }
    style.material?.let {
        m = if (fill.materialExtends) {
            m.sduiFill(SolidColor(it.fill(dark)), null, shape, fill.materialTop, fill.bottom)
        } else {
            m.background(it.fill(dark), shape)
        }
    }
    style.blur?.let { m = m.sduiBlur(it) }
    if (fill.extends) {
        style.background?.let { m = m.sduiFill(SolidColor(it.compose), null, shape, fill.top, fill.bottom) }
        style.backgroundGradient?.let { m = m.sduiFill(null, it, shape, fill.top, fill.bottom) }
    } else {
        style.background?.let { m = m.background(it.compose, shape) }
        style.backgroundGradient?.let { m = m.sduiGradient(it, shape) }
    }
    // 数と数でないものの間で width / height が変わったら、背景ごと今の大きさから動かす（仕様 12 節。iOS と同じ）。
    m = m.sduiSizeKindAnimation(style, alignment, sizeMemory)
    m = m.sduiLimits(style, maxLength, cappedAxis)
    m = when (val width = style.width) {
        is SduiSize.Fixed -> m.width(minOf(width.value.dp, maxLength))
        SduiSize.Fill -> m.fillMaxWidth()
        null -> m
    }
    m = when (val height = style.height) {
        is SduiSize.Fixed -> m.height(minOf(height.value.dp, maxLength))
        SduiSize.Fill -> m.fillMaxHeight()
        null -> m
    }
    // 枠の中の置き場所（SwiftUI の frame の alignment と同じ）。
    val framed = style.width != null || style.height != null || style.minWidth != null || style.minHeight != null
    if (framed) m = m.wrapContentSize(alignment)
    style.aspectRatio?.let { m = m.sduiAspectRatio(it) }
    style.padding?.let { m = m.padding(start = it.start.dp, top = it.top.dp, end = it.end.dp, bottom = it.bottom.dp) }
    return m
}

/**
 * 幅・高さの下限と上限（仕様 12 節。SwiftUI の `SduiSizeLimits` と同じ）。親が渡す大きさより広げず、上限までの大きさを中へ渡す。
 * 数の幅・高さには、読むときに当て終わっている。
 */
private fun Modifier.sduiLimits(style: SduiStyle, maxLength: Dp, cappedAxis: SduiAxis?): Modifier {
    fun length(value: Double?): Dp = value?.let { minOf(it.dp, maxLength) } ?: Dp.Unspecified
    var m = this
    if (style.minWidth != null || style.maxWidth != null) m = m.widthIn(length(style.minWidth), length(style.maxWidth))
    if (style.minHeight != null || style.maxHeight != null) m = m.heightIn(length(style.minHeight), length(style.maxHeight))
    return when (cappedAxis) {
        SduiAxis.HORIZONTAL -> m.fillMaxWidth()
        SduiAxis.VERTICAL -> m.fillMaxHeight()
        null -> m
    }
}

/**
 * `aspectRatio` の枠（仕様 12 節）。大きさはコアの [SduiAspectRatioFit] で決める（SwiftUI と同じ）。foundation の `aspectRatio` は
 * 比を Float にして 0 になると落ち、比で決まる長さが制約で表せない大きさでも測ろうとして落ちるので使わない。
 * 長さの上限は 10000 dp と、px で [MAX_CONSTRAINT_PX] の小さい方。決めた大きさは親の制約に収める。
 */
internal fun Modifier.sduiAspectRatio(ratio: Double): Modifier = layout { measurable, constraints ->
    val limit = minOf(SduiAspectRatioFit.LIMIT.dp.toPx().toDouble(), MAX_CONSTRAINT_PX.toDouble())
    val size = SduiAspectRatioFit.size(
        ratio,
        if (constraints.hasBoundedWidth) constraints.maxWidth.toDouble() else null,
        if (constraints.hasBoundedHeight) constraints.maxHeight.toDouble() else null,
        limit,
    )
    val width = constraints.constrainWidth(size.width.roundToInt().coerceAtMost(MAX_CONSTRAINT_PX))
    val height = constraints.constrainHeight(size.height.roundToInt().coerceAtMost(MAX_CONSTRAINT_PX))
    val placeable = measurable.measure(Constraints.fixed(width, height))
    layout(width, height) { placeable.place(0, 0) }
}

/**
 * 背景と中身をぼかす（仕様 12 節の `blur`）。ぼかしの標準偏差は `blur` の半分で、半径への換算は影と同じ（Skia の換算）。
 * 端は透明として混ぜる（`TileMode.Decal`。SwiftUI の `opaque: false` と同じ）。描画のぼかしは Android 12（API 31）から。
 * それより前はぼかさない（仕様 8 節の既知の差）。
 */
private fun Modifier.sduiBlur(blur: Double): Modifier {
    if (blur <= 0 || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return this
    return graphicsLayer {
        val sigma = (blur / 2).dp.toPx()
        val radius = ((sigma - 0.5f) / 0.57735f).coerceAtLeast(0f)
        if (radius > 0f) renderEffect = BlurEffect(radius, radius, TileMode.Decal)
    }
}

/**
 * すりガラスの塗り（仕様 12 節の `material`）。Android は後ろをぼかせないので、明るい・暗いの表示に合わせた半透明の塗りで
 * 近づける（仕様 8 節の既知の差）。
 */
private fun SduiMaterial.fill(dark: Boolean): Color {
    val alpha = when (this) {
        SduiMaterial.ULTRA_THIN -> 0.35f
        SduiMaterial.THIN -> 0.55f
        SduiMaterial.REGULAR -> 0.72f
        SduiMaterial.THICK -> 0.85f
    }
    return if (dark) Color(28, 28, 30).copy(alpha = alpha) else Color.White.copy(alpha = alpha)
}

/**
 * 枠の外側に落とす影（仕様 12 節）。CSS の `box-shadow` と同じく、角丸の枠の形の影を枠の外側にだけ描く（SwiftUI と同じ形）。
 *
 * ぼかしの標準偏差は `blur` の半分（Figma・CSS と同じ）。Android の `setShadowLayer` の半径 r は標準偏差 0.57735r + 0.5 に
 * 当たる（Skia の換算）ので、そこから半径を決める。図形のぼかしの影は、ハードウェアの描画では Android 9（API 28）から描ける。
 * それより前は描かない（仕様 8 節の既知の差）。
 */
private fun Modifier.sduiShadow(shadow: SduiShadow, shape: Shape, opacity: Float): Modifier {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return this
    return drawWithCache {
        // 枠と同じ形（角丸は RoundedCornerShape が枠に収まるように縮めた形）。
        val frame = Path().apply { addOutline(shape.createOutline(size, layoutDirection, this@drawWithCache)) }
        // x の正は書き終わり側（仕様 12 節）。右から左の画面では左へずらす。
        val dx = shadow.x.dp.toPx() * if (layoutDirection == LayoutDirection.Rtl) -1 else 1
        val dy = shadow.y.dp.toPx()
        val sigma = (shadow.blur / 2).dp.toPx()
        // 標準偏差 0.5px 以下は半径で表せないので、ぼかさずに描く（仕様 8 節の「画素の単位では一致しない」の範囲）。
        val layerRadius = ((sigma - 0.5f) / 0.57735f).coerceAtLeast(0f)
        val base = shadow.color.compose
        val color = base.copy(alpha = base.alpha * opacity).toArgb()
        val paint = Paint().asFrameworkPaint().apply {
            isAntiAlias = true
            this.color = color
            // 半径 0 は影の層を消す決まりなので、ぼかしがあるときだけ掛ける。
            if (layerRadius > 0f) setShadowLayer(layerRadius, dx, dy, color)
        }
        // ぼかしがあるときは枠と同じ所に図形を描き、影だけをずらして落とす（図形はくり抜いた内側にあって見えない）。
        // ぼかしが無いときは、ずらした図形を影の色で描く。
        val figure = if (layerRadius > 0f) frame else Path().apply { addPath(frame, Offset(dx, dy)) }
        onDrawBehind {
            clipPath(frame, ClipOp.Difference) {
                drawIntoCanvas { canvas -> canvas.nativeCanvas.drawPath(figure.asAndroidPath(), paint) }
            }
        }
    }
}

/**
 * 角丸の形。4 つ同じなら RoundedCornerShape（前と同じ形・同じ画素）、角ごとなら [SduiCornersShape]。負・NaN の半径は 0
 * （RoundedCornerShape は負の角で例外を投げる。Swift と同じく 0 にする）。
 */
private val SduiCornerRadii.shape: Shape
    get() = if (isUniform) RoundedCornerShape((if (topStart >= 0) topStart else 0.0).dp) else SduiCornersShape(this)

/**
 * 角ごとの角丸の形（仕様 12 節）。左右は書字方向に従う。枠に収まらないときの縮め方はコアの [SduiCornerRadii.fitted]
 * （Swift の `SduiCornerShape` と同じ）。
 */
private data class SduiCornersShape(val radii: SduiCornerRadii) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val px = with(density) {
            SduiCornerRadii(
                topStart = radii.topStart.dp.toPx().toDouble(),
                topEnd = radii.topEnd.dp.toPx().toDouble(),
                bottomStart = radii.bottomStart.dp.toPx().toDouble(),
                bottomEnd = radii.bottomEnd.dp.toPx().toDouble(),
            )
        }
        val r = px.fitted(size.width.toDouble(), size.height.toDouble())
        val rtl = layoutDirection == LayoutDirection.Rtl
        val topLeft = (if (rtl) r.topEnd else r.topStart).toFloat()
        val topRight = (if (rtl) r.topStart else r.topEnd).toFloat()
        val bottomRight = (if (rtl) r.bottomStart else r.bottomEnd).toFloat()
        val bottomLeft = (if (rtl) r.bottomEnd else r.bottomStart).toFloat()
        return Outline.Rounded(
            RoundRect(
                left = 0f,
                top = 0f,
                right = size.width,
                bottom = size.height,
                topLeftCornerRadius = CornerRadius(topLeft),
                topRightCornerRadius = CornerRadius(topRight),
                bottomRightCornerRadius = CornerRadius(bottomRight),
                bottomLeftCornerRadius = CornerRadius(bottomLeft),
            ),
        )
    }
}

/**
 * 塗りを枠の外へ広げる高さ（仕様 12 節の `backgroundIgnoresSafeArea` と、1.4 節の状態バーの帯）。
 *
 * [top]・[bottom] は色・グラデーションを広げる高さ、[materialTop] はすりガラスを上へ広げる高さ（帯はすりガラスを塗らない）。
 */
internal class SduiFillExtension(val top: Dp, val bottom: Dp, val materialTop: Dp) {
    /** 色・グラデーションを広げるか。 */
    val extends: Boolean get() = top > 0.dp || bottom > 0.dp

    /** すりガラスを広げるか。 */
    val materialExtends: Boolean get() = materialTop > 0.dp || bottom > 0.dp

    companion object {
        val NONE: SduiFillExtension = SduiFillExtension(0.dp, 0.dp, 0.dp)

        /**
         * [edges]（コアの `extendedBackgroundEdges`）の辺を [safeArea] の分だけ、上はさらに状態バーの帯 [band] まで広げる。
         * 安全領域の値が決まっていない・負なら広げない。
         */
        fun of(edges: SduiSafeAreaEdges?, safeArea: SduiSafeArea, band: Dp): SduiFillExtension {
            val top = if (edges == SduiSafeAreaEdges.TOP || edges == SduiSafeAreaEdges.ALL) safeArea.top.orZero() else 0.dp
            val bottom = if (edges == SduiSafeAreaEdges.BOTTOM || edges == SduiSafeAreaEdges.ALL) safeArea.bottom.orZero() else 0.dp
            if (top <= 0.dp && bottom <= 0.dp && band.orZero() <= 0.dp) return NONE
            return SduiFillExtension(maxOf(top, band.orZero()), bottom, top)
        }

        private fun Dp.orZero(): Dp = if (isSpecified && isFinite && this > 0.dp) this else 0.dp
    }
}

/**
 * 背景を、枠の上へ [extendTop]・下へ [extendBottom] だけ広げた範囲に塗る（[color] か [gradient]）。親に返す大きさは変えず、
 * 枠の外に描く（安全領域は `SduiView` が空けた余白か、重ねたバーの下で、押せる範囲は枠のまま）。
 */
private fun Modifier.sduiFill(color: Brush?, gradient: SduiGradient?, shape: Shape, extendTop: Dp, extendBottom: Dp = 0.dp): Modifier {
    if (gradient != null && gradient.stops.size < 2) return this
    return drawWithCache {
        val above = extendTop.toPx()
        val below = extendBottom.toPx()
        val area = Size(size.width, size.height + above + below)
        val brush = color ?: gradient?.brush(Rect(Offset.Zero, area), layoutDirection == LayoutDirection.Rtl)
        val outline = shape.createOutline(area, layoutDirection, this)
        onDrawBehind {
            if (brush != null) translate(top = -above) { drawOutline(outline, brush) }
        }
    }
}

/**
 * 背景のグラデーション（仕様 12 節。線形・放射状）。[shape] の内側を塗る。`start` / `end` は画面の向きで左右を決める（SwiftUI と同じ）。
 */
private fun Modifier.sduiGradient(gradient: SduiGradient, shape: Shape): Modifier {
    // コアの読み方では 2 色以上だが、アプリが組んだ値でも落とさない（Android の LinearGradient は 2 色未満で例外を投げる）。
    if (gradient.stops.size < 2) return this
    return drawWithCache {
        val brush = gradient.brush(Rect(Offset.Zero, size), layoutDirection == LayoutDirection.Rtl)
        val outline = shape.createOutline(size, layoutDirection, this)
        onDrawBehind { drawOutline(outline, brush) }
    }
}

/**
 * 固定の `width`・`height` を、親が渡せる大きさより大きくても縮めない（仕様 13 節の「はみ出し」）。
 *
 * Compose は親の制約より大きな大きさを親に返せないので、親には制約に収めた大きさを返し、中身（スタイル全体）を固定の大きさで
 * 測って [overflow]（親の `column`・`row`・`stack` の揃え。SwiftUI の `frame` の `alignment` に当たる）の位置に置く。
 * SwiftUI の側は、並べるものを渡された大きさに収め（`SduiContainerFrame`）、中身を同じ揃えで置くので、同じ位置になる。
 * 一番外（背景・枠線・`opacity` より外）に掛け、背景もはみ出した大きさで描く。
 *
 * [animatesSize]（`animation` があり、数と数でないものの間で大きさを動かすことがある枠。[sduiSizeKindAnimation]）なら、
 * 固定の大きさに決め打ちせず、親の制約と固定の大きさを両方含む幅で測る（動いている途中の大きさを中から返せるように）。
 * 動き終わると中の `width` / `height` が固定の大きさにするので、止まっているときの大きさは同じ。
 */
internal fun Modifier.sduiOverflow(style: SduiStyle, maxLength: Dp, overflow: Alignment, animatesSize: Boolean = false): Modifier {
    val width = (style.width as? SduiSize.Fixed)?.let { minOf(it.value.dp, maxLength) }
    val height = (style.height as? SduiSize.Fixed)?.let { minOf(it.value.dp, maxLength) }
    if (width == null && height == null) return this
    return layout { measurable, constraints ->
        // 親より小さい固定の大きさは、今までどおり親の最小に合わせて広げる（width() と同じ）。大きいものは縮めない。
        // 上限は px でも抑える（Dp から px への丸めで上限を越えると、縦横とも大きいときに Constraints が例外を投げる）。
        val w = width?.roundToPx()?.let { maxOf(it, constraints.minWidth).coerceAtMost(MAX_CONSTRAINT_PX) }
        val h = height?.roundToPx()?.let { maxOf(it, constraints.minHeight).coerceAtMost(MAX_CONSTRAINT_PX) }
        val placeable = measurable.measure(
            if (animatesSize) {
                Constraints(
                    minWidth = constraints.minWidth,
                    maxWidth = w?.let { maxOf(it, constraints.maxWidth) } ?: constraints.maxWidth,
                    minHeight = constraints.minHeight,
                    maxHeight = h?.let { maxOf(it, constraints.maxHeight) } ?: constraints.maxHeight,
                )
            } else {
                Constraints(
                    minWidth = w ?: constraints.minWidth,
                    maxWidth = w ?: constraints.maxWidth,
                    minHeight = h ?: constraints.minHeight,
                    maxHeight = h ?: constraints.maxHeight,
                )
            },
        )
        val reportedWidth = constraints.constrainWidth(placeable.width)
        val reportedHeight = constraints.constrainHeight(placeable.height)
        layout(reportedWidth, reportedHeight) {
            // 収まるときは位置 0。はみ出すときは揃えで負の位置になる（center なら両側に半分ずつ）。右から左の向きも align が扱う。
            val offset = overflow.align(
                IntSize(placeable.width, placeable.height),
                IntSize(reportedWidth, reportedHeight),
                layoutDirection,
            )
            placeable.place(offset)
        }
    }
}

/** 指定なしの文字の大きさ（仕様 13 節。SwiftUI の本文と同じ 17）。端末の文字の大きさの設定に従う（sp）。 */
internal const val DEFAULT_FONT_SIZE: Double = 17.0

/**
 * 文字の見た目。色の指定が無ければ [defaultColor]、大きさの指定が無ければ [DEFAULT_FONT_SIZE]。
 * 行どうしの揃えは画面の向き [layoutDirection] で決める（[lineAlign]）。`@font/<名前>` は [fonts] から引く（無ければ標準の書体）。
 * 行の高さは、1 行目の上と最後の行の下に足さない（SwiftUI の行の間隔と同じ形）。
 */
internal fun SduiTextStyle.compose(
    defaultColor: Color,
    layoutDirection: LayoutDirection,
    fonts: Map<String, FontFamily> = emptyMap(),
): TextStyle = TextStyle(
    color = color?.compose ?: defaultColor,
    fontSize = (fontSize ?: DEFAULT_FONT_SIZE).sp,
    fontWeight = fontWeight?.let { FontWeight(it) },
    fontStyle = italic?.let { if (it) FontStyle.Italic else FontStyle.Normal },
    fontFamily = when (val family = fontFamily) {
        SduiFontFamily.Serif -> FontFamily.Serif
        SduiFontFamily.Monospace -> FontFamily.Monospace
        // Android には標準の丸ゴシックが無い（仕様 8 節）。
        SduiFontFamily.System, SduiFontFamily.Rounded -> FontFamily.Default
        is SduiFontFamily.Custom -> fonts[family.name] ?: FontFamily.Default
        null -> null
    },
    letterSpacing = letterSpacing?.sp ?: TextUnit.Unspecified,
    lineHeight = lineHeight?.sp ?: TextUnit.Unspecified,
    // 書体の本来の行の高さより小さい値は詰めない（Mode.Minimum。SwiftUI が行の間隔を負にできないのに合わせる。仕様 12 節）。
    lineHeightStyle = lineHeight?.let {
        LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.Both, LineHeightStyle.Mode.Minimum)
    },
    textDecoration = when (textDecoration) {
        SduiTextDecoration.UNDERLINE -> TextDecoration.Underline
        SduiTextDecoration.STRIKETHROUGH -> TextDecoration.LineThrough
        SduiTextDecoration.NONE -> TextDecoration.None
        null -> null
    },
    textAlign = textAlign.lineAlign(layoutDirection),
)

/**
 * 行どうしの揃え（仕様 12 節）。`start` / `end` は画面の向きで決める（SwiftUI の `.leading` と同じ）。
 * Compose の `TextAlign.Start` は段落の中身の向きで決まり、左から右の画面に右から左の段落を置くと、行だけが右に
 * 揃ってしまう。そこで左右を決めた `Left` / `Right` にする。段落の中の文字の並び（双方向のアルゴリズム）は
 * 変えない。
 */
internal fun SduiTextAlign?.lineAlign(layoutDirection: LayoutDirection): TextAlign {
    val rightToLeft = layoutDirection == LayoutDirection.Rtl
    return when (this) {
        SduiTextAlign.START, null -> if (rightToLeft) TextAlign.Right else TextAlign.Left
        SduiTextAlign.CENTER -> TextAlign.Center
        SduiTextAlign.END -> if (rightToLeft) TextAlign.Left else TextAlign.Right
    }
}

/** 広い枠の中の、文字のかたまりの置き場所（仕様 12 節。横は行どうしの揃えと同じ向き、縦は上）。 */
internal val SduiTextAlign?.frameAlignment: Alignment
    get() = when (this) {
        SduiTextAlign.START, null -> Alignment.TopStart
        SduiTextAlign.CENTER -> Alignment.TopCenter
        SduiTextAlign.END -> Alignment.TopEnd
    }

/** `column` の子の横の揃え。 */
internal val SduiAlignment.horizontal: Alignment.Horizontal
    get() = when (this) {
        SduiAlignment.START -> Alignment.Start
        SduiAlignment.CENTER -> Alignment.CenterHorizontally
        SduiAlignment.END -> Alignment.End
    }

/** `row` の子の縦の揃え。 */
internal val SduiAlignment.vertical: Alignment.Vertical
    get() = when (this) {
        SduiAlignment.START -> Alignment.Top
        SduiAlignment.CENTER -> Alignment.CenterVertically
        SduiAlignment.END -> Alignment.Bottom
    }

/** `stack` の子の置き場所。 */
internal val SduiStackAlignment.alignment: Alignment
    get() = when (this) {
        SduiStackAlignment.TOP_START -> Alignment.TopStart
        SduiStackAlignment.TOP -> Alignment.TopCenter
        SduiStackAlignment.TOP_END -> Alignment.TopEnd
        SduiStackAlignment.START -> Alignment.CenterStart
        SduiStackAlignment.CENTER -> Alignment.Center
        SduiStackAlignment.END -> Alignment.CenterEnd
        SduiStackAlignment.BOTTOM_START -> Alignment.BottomStart
        SduiStackAlignment.BOTTOM -> Alignment.BottomCenter
        SduiStackAlignment.BOTTOM_END -> Alignment.BottomEnd
    }

/** 子と子の間隔（`column` は縦、`row` は横）。 */
internal fun spacing(value: Double): Arrangement.HorizontalOrVertical = Arrangement.spacedBy(value.dp)
