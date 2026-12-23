package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.component.JsonUIBarcode
import io.github.flockstead.jsonui.core.component.JsonUIComponent

/**
 * `barcode`（1 次元のバーコード。仕様 13 節）。線はコアの [JsonUIComponent.Barcode.code] が決める（SwiftUI と同じ）。
 *
 * - 幅を書かなければ 240、高さを書かなければ 80（向きごとに決める）。線は枠の高さいっぱいに伸ばす。
 * - 1 升の幅と左端はコアの [JsonUIBarcode.layout] が画素で決める（線の間に細い隙間が出ないように整数の画素）。
 * - 線を `color`（既定は黒）で塗り、隙間と前後の余白（クワイエットゾーン）は塗らない。読ませるには明るい背景と `padding` を付ける。
 * - 値が空・符号にできないときは何も描かない（枠の大きさは保つ）。
 * - 読み上げでは読まない（Canvas は意味を持たない。`accessibilityLabel` を書けば、その名前で読む。12.1 節）。
 *
 * @param sizedWidth 幅を共通のスタイル（`width`・`aspectRatio`）で決めているか。
 * @param sizedHeight 高さを共通のスタイル（`height`・`aspectRatio`）で決めているか。
 */
@Composable
internal fun JsonUIBarcodeView(barcode: JsonUIComponent.Barcode, sizedWidth: Boolean, sizedHeight: Boolean, modifier: Modifier) {
    val code = remember(barcode.value, barcode.format) { barcode.code }
    val color = barcode.color?.compose ?: Color.Black
    val sized = modifier
        // 共通のスタイルの大きさの枠は中身の最小の制約をゆるめる（wrapContentSize）ので、Canvas は枠いっぱいに広げる（しないと 0）。
        .then(if (sizedWidth) Modifier.fillMaxWidth() else Modifier.width(JsonUIComponent.Barcode.DEFAULT_WIDTH.dp))
        .then(if (sizedHeight) Modifier.fillMaxHeight() else Modifier.height(JsonUIComponent.Barcode.DEFAULT_HEIGHT.dp))
    Canvas(sized) {
        val bars = code ?: return@Canvas
        // 置き方はコアが画素で決める（SwiftUI と同じ）。
        val layout = JsonUIBarcode.layout(size.width.toDouble(), bars.size)
        val module = layout.module.toFloat()
        val originX = layout.x.toFloat()
        var x = 0
        while (x < bars.size) {
            if (!bars.isDark(x)) {
                x++
                continue
            }
            // 続く黒はまとめて 1 本の線にする。
            var end = x + 1
            while (end < bars.size && bars.isDark(end)) end++
            drawRect(color, topLeft = Offset(originX + x * module, 0f), size = Size((end - x) * module, size.height))
            x = end
        }
    }
}
