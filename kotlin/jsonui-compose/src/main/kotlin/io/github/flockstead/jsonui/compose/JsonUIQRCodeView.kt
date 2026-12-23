package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIQRCode

/**
 * `qrCode`（QR コード。仕様 13 節）。升目はコアの [JsonUIComponent.QRCode.code] が決める（SwiftUI と同じ）。
 *
 * - 大きさを書かなければ 160×160。幅か高さを書けば、枠に収まる正方形（幅だけ書けば、その幅の正方形）。
 * - 升目の一辺と置く所はコアの [JsonUIQRCode.layout] が画素で決める（升目の間に細い線が出ないように整数の画素）。
 * - 黒の升目を `color`（既定は黒）で塗り、白の升目は塗らない。周りの余白（クワイエットゾーン）は描かないので、
 *   読ませるには明るい背景と `padding` を付ける。
 * - 値が空・長すぎて符号にできないときは何も描かない（枠の大きさは保つ）。
 * - 読み上げでは読まない（Canvas は意味を持たない。`accessibilityLabel` を書けば、その名前で読む。12.1 節）。
 *
 * @param sized 幅か高さを共通のスタイル（`width`・`height`・`aspectRatio`）で決めているか。
 */
@Composable
internal fun JsonUIQRCodeView(qrCode: JsonUIComponent.QRCode, sized: Boolean, modifier: Modifier) {
    val code = remember(qrCode.value, qrCode.errorCorrection) { qrCode.code }
    val color = qrCode.color?.compose ?: Color.Black
    Canvas(if (sized) modifier.aspectRatio(1f) else modifier.size(JsonUIComponent.QRCode.DEFAULT_SIZE.dp)) {
        val qr = code ?: return@Canvas
        val n = qr.size
        // 置き方はコアが画素で決める（SwiftUI と同じ）。
        val layout = JsonUIQRCode.layout(size.width.toDouble(), size.height.toDouble(), n)
        val module = layout.module.toFloat()
        val originX = layout.x.toFloat()
        val originY = layout.y.toFloat()
        for (y in 0 until n) {
            var x = 0
            while (x < n) {
                if (!qr.isDark(x, y)) {
                    x++
                    continue
                }
                // 横に続く黒はまとめて 1 つの四角にする。
                var end = x + 1
                while (end < n && qr.isDark(end, y)) end++
                drawRect(color, topLeft = Offset(originX + x * module, originY + y * module), size = Size((end - x) * module, module))
                x = end
            }
        }
    }
}
