#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// `icon`（仕様 13・13.5 節）。アプリの絵（`.jsonUIIcons`）を先に引き、無ければ SF Symbols で描く。
/// どちらにも無い名前は `size` の空きにして `props.name` に報告する。色の指定が無ければ文字の既定の色（`primary`）。
struct JsonUIIconView: View {
    let icon: JsonUIComponent.Icon
    /// `props` の場所（報告に使う）。
    let location: String
    let report: JsonUIIssueReporter?
    @Environment(\.jsonUIIcons) private var custom
    @Environment(\.layoutDirection) private var layoutDirection

    var body: some View {
        let size = CGFloat(icon.size)
        painted(size: size)
            .frame(width: size, height: size)
            .modifier(IconAccessibility(alt: icon.alt))
    }

    /// 絵を色で塗る。グラデーションは、絵の余白を含めたアイコンの枠（`size` の正方形）全体に掛ける（Compose と同じ。仕様 12 節）。
    @ViewBuilder
    private func painted(size: CGFloat) -> some View {
        if let gradient = icon.colorGradient, gradient.stops.count >= 2 {
            Rectangle().fill(gradient.swiftUI(rightToLeft: layoutDirection == .rightToLeft))
                .frame(width: size, height: size)
                .mask { glyph(size: size).frame(width: size, height: size) }
        } else {
            glyph(size: size).foregroundColor(icon.color?.swiftUI ?? .primary)
        }
    }

    @ViewBuilder
    private func glyph(size: CGFloat) -> some View {
        // 名前は正規化せず、コードポイントの並びで引く（Kotlin と同じ。Swift の String の == は正規化して比べるため）。
        let key = icon.name.map { Array($0.unicodeScalars) }
        switch icon.source(hasApp: { custom[Array($0.unicodeScalars)] != nil }, hasBuiltIn: { JsonUIBuiltInIcons.symbol(for: $0) != nil }) {
        case .app:
            // アプリの絵は余白を足さず、枠いっぱいに収める（仕様 13.5 節）。
            key.flatMap { custom[$0] }.map { $0.renderingMode(.template).resizable().scaledToFit() }
        case .builtIn:
            // Material Symbols は 24 の枠に 20 ほどの絵を描く。SF Symbols も一辺の 1/12 を余白にしてそろえる（仕様 13.5 節）。
            icon.name.flatMap(JsonUIBuiltInIcons.symbol(for:)).map { Image(systemName: $0).resizable().scaledToFit().padding(size / 12) }
        case .missing:
            let _ = report?(JsonUIIssue(.invalidProp, at: "\(location).name", "no icon is registered for this name"))
            Color.clear
        case .unset:
            Color.clear
        }
    }
}

extension JsonUIBuiltInIcons {
    /// 組み込みの名前の SF Symbols の名前。名前はコードポイントの並びで比べる（組み込みの名前は ASCII だけ）。
    static func symbol(for name: String) -> String? {
        guard name.unicodeScalars.allSatisfy(\.isASCII) else { return nil }
        return symbols[name]
    }
}

/// `alt` があれば画像として読み上げ、無ければ飾りとして読み上げない（仕様 13 節）。
private struct IconAccessibility: ViewModifier {
    let alt: String?

    func body(content: Content) -> some View {
        if let alt {
            content
                .accessibilityElement()
                .accessibilityLabel(SwiftUI.Text(verbatim: alt))
                .accessibilityAddTraits(.isImage)
        } else {
            content.accessibilityHidden(true)
        }
    }
}
#endif
