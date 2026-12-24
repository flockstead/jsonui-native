package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection

/**
 * `…` を付けずに切る文字（仕様 12 節の `textOverflow: "clip"`）で、枠に丸ごと入る行だけを描く。
 *
 * Compose の [TextOverflow.Clip] は、枠の高さが足りないと最後の行を途中（字の上半分だけなど）で切る。`…` のときと同じ行の数に
 * なるように、丸ごと入った最後の行の下端で切る（1 行も入らないときは、`…` のときと同じく 1 行目を描く）。
 */
internal class SduiTextLineClip {
    /** 描く範囲の下端（px）。全部入っていれば無限。 */
    private var bottom by mutableFloatStateOf(Float.POSITIVE_INFINITY)

    /** `onTextLayout` に渡す（測るたびに、描く前に呼ばれる）。 */
    fun onTextLayout(layout: TextLayoutResult) {
        val height = layout.size.height
        var last = layout.lineCount - 1
        // 行の下端は px に丸める前の値なので、1 px までは入っているとみなす。
        while (last > 0 && layout.getLineBottom(last) > height + 1f) last--
        bottom = if (last < 0 || last == layout.lineCount - 1) Float.POSITIVE_INFINITY else layout.getLineBottom(last)
    }

    /** 文字（`BasicText`）のすぐ外に掛ける。描いていない行のリンクも押せないように、描画だけでなく当たりも切る層にする。 */
    val modifier: Modifier = Modifier.graphicsLayer {
        val cut = bottom
        if (cut.isFinite()) {
            clip = true
            shape = LinesAbove(cut)
        }
    }

    /** [bottom] より上。横と上は切らない（斜体などの字は枠から少しはみ出す）。 */
    private data class LinesAbove(val bottom: Float) : Shape {
        override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline =
            Outline.Rectangle(Rect(-size.width, -bottom, size.width * 2, bottom))
    }
}

/** [clips] なら、描くたびに作り直さない [SduiTextLineClip]。 */
@Composable
internal fun rememberSduiTextLineClip(clips: Boolean): SduiTextLineClip? =
    remember(clips) { if (clips) SduiTextLineClip() else null }
