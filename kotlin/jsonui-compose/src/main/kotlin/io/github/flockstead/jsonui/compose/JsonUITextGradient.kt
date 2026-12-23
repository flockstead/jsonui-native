package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import io.github.flockstead.jsonui.core.style.JsonUIGradient

/**
 * 文字の色のグラデーション（仕様 12 節）。描いた行の範囲（いちばん左の行の左端からいちばん右の行の右端まで、上から下まで）に
 * 1 つ掛ける。SwiftUI の `Text` の大きさ（広い枠の中で寄せた文字のかたまり）と同じ範囲にするため、段落の幅（広い枠では枠いっぱい）
 * ではなく、測った行から範囲を決める。測る前（最初の 1 回）は最初の色の 1 色で描く。
 */
@Stable
internal class JsonUITextGradient(private val gradient: JsonUIGradient, private val rightToLeft: Boolean) {
    private var box by mutableStateOf<Rect?>(null)

    /** 測った範囲に掛けたブラシ。まだ測っていない・範囲が空なら `null`（呼ぶ側は 1 色で描く）。 */
    val brush: Brush?
        get() = box?.let { b -> gradient.brush(b, rightToLeft) }

    /** `BasicText` の `onTextLayout` に渡す。行の範囲が変わったときだけ描き直す（同じ範囲なら状態は変わらない）。 */
    fun onTextLayout(layout: TextLayoutResult) {
        var left = Float.POSITIVE_INFINITY
        var right = Float.NEGATIVE_INFINITY
        for (line in 0 until layout.lineCount) {
            left = minOf(left, layout.getLineLeft(line))
            right = maxOf(right, layout.getLineRight(line))
        }
        val height = layout.size.height.toFloat()
        box = if (right > left && height > 0f) Rect(left, 0f, right, height) else null
    }
}

/** [gradient] があれば、描くたびに作り直さない [JsonUITextGradient]。2 色未満は掛けない（Android の LinearGradient は例外を投げる）。 */
@Composable
internal fun rememberJsonUITextGradient(gradient: JsonUIGradient?): JsonUITextGradient? {
    val rightToLeft = LocalLayoutDirection.current == LayoutDirection.Rtl
    return remember(gradient, rightToLeft) { gradient?.takeIf { it.stops.size >= 2 }?.let { JsonUITextGradient(it, rightToLeft) } }
}

/** 測った後なら、文字の色をグラデーションのブラシに替える。 */
internal fun TextStyle.withGradient(gradient: JsonUITextGradient?): TextStyle = gradient?.brush?.let { copy(brush = it) } ?: this

/** 文字を描く。[gradient]（`color` のグラデーション）があれば、描いた行の範囲に掛ける（[JsonUITextGradient]）。 */
@Composable
internal fun JsonUIBasicText(
    text: AnnotatedString,
    modifier: Modifier,
    style: TextStyle,
    gradient: JsonUIGradient?,
    overflow: TextOverflow = TextOverflow.Clip,
    maxLines: Int = Int.MAX_VALUE,
    autoSize: TextAutoSize? = null,
) {
    val fill = rememberJsonUITextGradient(gradient)
    // 折り返した文字の枠は、いちばん長い行の幅に詰める（SwiftUI と同じ。JsonUITextHug）。
    val hug = rememberJsonUITextHug()
    BasicText(
        text,
        modifier.then(hug.modifier),
        style = style.withGradient(fill),
        onTextLayout = { layout ->
            hug.onTextLayout(layout)
            fill?.onTextLayout(layout)
        },
        overflow = overflow,
        maxLines = maxLines,
        autoSize = autoSize,
    )
}

/** [JsonUIBasicText] の文字列のもの。 */
@Composable
internal fun JsonUIBasicText(
    text: String,
    modifier: Modifier,
    style: TextStyle,
    gradient: JsonUIGradient?,
    overflow: TextOverflow = TextOverflow.Clip,
    maxLines: Int = Int.MAX_VALUE,
    autoSize: TextAutoSize? = null,
) {
    val fill = rememberJsonUITextGradient(gradient)
    // 折り返した文字の枠は、いちばん長い行の幅に詰める（SwiftUI と同じ。JsonUITextHug）。
    val hug = rememberJsonUITextHug()
    BasicText(
        text,
        modifier.then(hug.modifier),
        style = style.withGradient(fill),
        onTextLayout = { layout ->
            hug.onTextLayout(layout)
            fill?.onTextLayout(layout)
        },
        overflow = overflow,
        maxLines = maxLines,
        autoSize = autoSize,
    )
}

/**
 * アイコンの絵をグラデーションで塗る。絵の余白を含めた枠全体に掛け（SwiftUI と同じ）、絵の形で切り抜く（`SrcIn`）。
 * 2 色未満は掛けない。
 */
internal fun Modifier.jsonUIGradientTint(gradient: JsonUIGradient?): Modifier {
    if (gradient == null || gradient.stops.size < 2) return this
    return graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen).drawWithCache {
        val brush = gradient.brush(Rect(Offset.Zero, size), layoutDirection == LayoutDirection.Rtl)
        onDrawWithContent {
            drawContent()
            drawRect(brush, blendMode = BlendMode.SrcIn)
        }
    }
}
