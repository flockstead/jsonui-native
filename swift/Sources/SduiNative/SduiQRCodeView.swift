#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// `qrCode`（QR コード。仕様 13 節）。升目はコアの `SduiComponent.QRCode.code` が決める（Compose と同じ）。
///
/// - 大きさを書かなければ 160×160。幅か高さを書けば、枠に収まる正方形（幅だけ書けば、その幅の正方形）。
/// - 升目の一辺と置く所はコアの `SduiQRCode.layout` が画素で決める（升目の間に細い線が出ないように整数の画素）。
/// - 黒の升目を `color`（既定は黒）で塗り、白の升目は塗らない。周りの余白（クワイエットゾーン）は描かないので、
///   読ませるには明るい背景と `padding` を付ける。
/// - 値が空・長すぎて符号にできないときは何も描かない（枠の大きさは保つ）。
/// - 読み上げでは読まない（`accessibilityLabel` を書けば、その名前で読む。12.1 節）。
struct SduiQRCodeView: View {
    let qrCode: SduiComponent.QRCode
    /// 幅か高さを共通のスタイル（`width`・`height`・`aspectRatio`）で決めているか。
    let sized: Bool
    /// 大きさを決めていないときの大きさ（既定の大きさを上限に収めたもの）。
    let defaultSize: CGSize
    @Environment(\.displayScale) private var displayScale

    var body: some View {
        let code = qrCode.code
        let color = (qrCode.color ?? SduiColor(red: 0, green: 0, blue: 0)).swiftUI
        let scale = max(displayScale, 1)
        Canvas { context, size in
            guard let code else { return }
            // 置き方はコアが画素で決める（Compose と同じ）。
            let layout = SduiQRCode.layout(width: size.width * scale, height: size.height * scale, modules: code.size)
            let module = layout.module / scale
            let originX = layout.x / scale
            let originY = layout.y / scale
            var path = Path()
            for y in 0..<code.size {
                var x = 0
                while x < code.size {
                    guard code.isDark(x: x, y: y) else { x += 1; continue }
                    // 横に続く黒はまとめて 1 つの四角にする。
                    var end = x + 1
                    while end < code.size, code.isDark(x: end, y: y) { end += 1 }
                    path.addRect(CGRect(
                        x: originX + CGFloat(x) * module, y: originY + CGFloat(y) * module,
                        width: CGFloat(end - x) * module, height: module
                    ))
                    x = end
                }
            }
            context.fill(path, with: .color(color))
        }
        .modifier(SduiQRCodeFrame(sized: sized, size: defaultSize))
        .accessibilityHidden(true)
    }
}

/// 大きさを書かなければ既定の正方形、書けば枠に収まる正方形にする。
private struct SduiQRCodeFrame: ViewModifier {
    let sized: Bool
    let size: CGSize

    func body(content: Content) -> some View {
        if sized {
            content.aspectRatio(1, contentMode: .fit)
        } else {
            content.frame(width: size.width, height: size.height)
        }
    }
}
#endif
