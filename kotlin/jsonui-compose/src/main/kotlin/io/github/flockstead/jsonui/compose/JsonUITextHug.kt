package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.IntrinsicMeasurable
import androidx.compose.ui.layout.IntrinsicMeasureScope
import androidx.compose.ui.layout.LayoutModifier
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Constraints
import kotlin.math.ceil
import kotlin.math.floor

/**
 * 折り返した文字の枠を、いちばん長い行の幅に詰める（SwiftUI の `Text` と同じ大きさ。仕様 12 節）。
 *
 * Compose の文字は、折り返すと段落の幅（親が許す幅いっぱい）を自分の幅にする。SwiftUI は描いた行のうちいちばん長い行の幅に
 * なるので、背景を付けた吹き出し・札の幅と、`column` の `alignment` で寄せた位置が両 OS で違っていた（#1394）。
 * `BasicText` の `onTextLayout` で行の範囲を受け取り（測るたびに同じ測る中で呼ばれる）、外枠の幅をその範囲にして、
 * 行の左端が枠の左端に来るようにずらして置く（行どうしの揃えはそのまま）。親が幅を決めたとき（`width: fill`・数）は、
 * 決めた幅のまま（最小の幅より狭くしない）。折り返していない 1 行の文字は詰めない（Compose も 1 行の幅を取る）。
 */
internal class JsonUITextHug {
    private var left = 0f
    private var right = Float.NaN

    /** 行の範囲を受け取ったときの、文字を並べた幅の上限。これと違う上限で測るとき（前に測った行が古いとき）は詰めない。 */
    private var measuredMaxWidth = -1

    /** `onTextLayout` に渡す。 */
    fun onTextLayout(layout: TextLayoutResult) {
        measuredMaxWidth = layout.layoutInput.constraints.maxWidth
        // 1 行の文字は、Compose も文字の幅（1 行で描いた幅）を取っているので詰めない。行の右端は 1 行で描いた幅より
        // わずかに短いことがあり、詰めると親が詰めた幅で測り直したときに折り返し・… で切れる（見本の大きな文字で「戻す」が切れた）。
        if (layout.lineCount < 2) {
            left = 0f
            right = Float.NaN
            return
        }
        var l = Float.POSITIVE_INFINITY
        var r = Float.NEGATIVE_INFINITY
        for (line in 0 until layout.lineCount) {
            l = minOf(l, layout.getLineLeft(line))
            r = maxOf(r, layout.getLineRight(line))
        }
        if (r > l) {
            left = l
            right = r
        } else {
            left = 0f
            right = Float.NaN
        }
    }

    /**
     * 文字（`BasicText`）のすぐ外に掛ける。固有の大きさ（親が `IntrinsicSize` などで問う幅・高さ）は文字のものをそのまま返す
     * （詰めた幅は、その制約で並べた行から決まるもので、問われた制約の行ではない。前に測った行の範囲で詰めると、親が狭すぎる幅を
     * 渡して折り返し・… で切れる）。
     */
    val modifier: Modifier = Modifier.then(HugModifier(this))

    private class HugModifier(private val hug: JsonUITextHug) : LayoutModifier {
        override fun MeasureScope.measure(measurable: Measurable, constraints: Constraints): MeasureResult {
            val placeable = measurable.measure(constraints)
            val r = hug.right
            if (r.isNaN() || hug.measuredMaxWidth != constraints.maxWidth) return layout(placeable.width, placeable.height) { placeable.place(0, 0) }
            val start = floor(hug.left).toInt().coerceIn(0, placeable.width)
            // 1 px の余りを足す（行の右端の丸めで、詰めた幅で測り直したときに最後の字が次の行へ落ちないように）。
            val end = (ceil(r).toInt() + 1).coerceIn(start, placeable.width)
            val width = (end - start).coerceIn(constraints.minWidth, placeable.width)
            // 詰めた分だけ左へずらす（最小の幅で広げたときも、行の左端を枠の左端に）。
            val shift = if (width == placeable.width) 0 else start.coerceAtMost(placeable.width - width)
            return layout(width, placeable.height) { placeable.place(-shift, 0) }
        }

        override fun IntrinsicMeasureScope.minIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int): Int =
            measurable.minIntrinsicWidth(height)

        override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int): Int =
            measurable.maxIntrinsicWidth(height)

        override fun IntrinsicMeasureScope.minIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int): Int =
            measurable.minIntrinsicHeight(width)

        override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int): Int =
            measurable.maxIntrinsicHeight(width)
    }
}

/** 描くたびに作り直さない [JsonUITextHug]。 */
@Composable
internal fun rememberJsonUITextHug(): JsonUITextHug = remember { JsonUITextHug() }
