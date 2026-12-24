#if canImport(SwiftUI)
import SwiftUI

/// 自分でスクロールする `grid` の幅を測る（`minColumnWidth` で列の数を決めるため。仕様 14.1 節）。測らないなら何もしない。
/// 升の並び（`LazyVGrid`）の後ろに付ける。外の `padding` や、画面より広い頭・末尾に左右されない。
struct SduiGridWidthReader: ViewModifier {
    let enabled: Bool
    @Binding var width: CGFloat?

    func body(content: Content) -> some View {
        content.background {
            if enabled {
                GeometryReader { proxy in
                    Color.clear
                        .onAppear { update(proxy.size.width) }
                        .onChange(of: proxy.size.width) { update($0) }
                }
            }
        }
    }

    private func update(_ value: CGFloat) {
        if width != value { width = value }
    }
}
#endif
