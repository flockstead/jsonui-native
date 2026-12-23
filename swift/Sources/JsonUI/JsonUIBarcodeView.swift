#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// `barcode`（1 次元のバーコード。仕様 13 節）。線はコアの `JsonUIComponent.Barcode.code` が決める（Compose と同じ）。
///
/// - 幅を書かなければ 240、高さを書かなければ 80（向きごとに決める）。線は枠の高さいっぱいに伸ばす。
/// - 1 升の幅と左端はコアの `JsonUIBarcode.layout` が画素で決める（線の間に細い隙間が出ないように整数の画素）。
/// - 線を `color`（既定は黒）で塗り、隙間と前後の余白（クワイエットゾーン）は塗らない。読ませるには明るい背景と `padding`
///   （升 10 個ぶんほど）を付ける。
/// - 値が空・符号にできないときは何も描かない（枠の大きさは保つ）。
/// - 読み上げでは読まない（`accessibilityLabel` を書けば、その名前で読む。12.1 節）。
struct JsonUIBarcodeView: View {
    let barcode: JsonUIComponent.Barcode
    /// 幅・高さを共通のスタイル（`width`・`aspectRatio` / `height`・`aspectRatio`）で決めているか。
    let sizedWidth: Bool
    let sizedHeight: Bool
    @Environment(\.displayScale) private var displayScale

    var body: some View {
        let code = barcode.code
        let color = (barcode.color ?? JsonUIColor(red: 0, green: 0, blue: 0)).swiftUI
        let scale = max(displayScale, 1)
        Canvas { context, size in
            guard let code else { return }
            // 置き方はコアが画素で決める（Compose と同じ）。
            let layout = JsonUIBarcode.layout(width: size.width * scale, modules: code.size)
            let module = layout.module / scale
            let originX = layout.x / scale
            var path = Path()
            var x = 0
            while x < code.size {
                guard code.isDark(x: x) else { x += 1; continue }
                // 続く黒はまとめて 1 本の線にする。
                var end = x + 1
                while end < code.size, code.isDark(x: end) { end += 1 }
                path.addRect(CGRect(x: originX + CGFloat(x) * module, y: 0, width: CGFloat(end - x) * module, height: size.height))
                x = end
            }
            context.fill(path, with: .color(color))
        }
        .frame(
            width: sizedWidth ? nil : JsonUIComponent.Barcode.defaultWidth,
            height: sizedHeight ? nil : JsonUIComponent.Barcode.defaultHeight
        )
        .accessibilityHidden(true)
    }
}
#endif
