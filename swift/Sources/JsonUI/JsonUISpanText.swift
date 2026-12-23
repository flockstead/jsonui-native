#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// `text` の `spans`（部分ごとに装飾した文字。仕様 13 節）を、1 つの文字のかたまりとして描く。
///
/// 部分ごとの見た目はコアの `JsonUITextSpan.style(base:linkColor:)` が決める。リンクの部分は、押すと `onLink` に値を渡す
/// （URL として開かない）。SwiftUI はリンクを `tint` の 1 色で塗るので、リンクの色はノードで 1 色（`linkColor`）にそろえる。
struct JsonUISpanText: View {
    let spans: [JsonUITextSpan]
    /// ノードの文字の見た目。
    let style: JsonUITextStyle
    /// リンクの部分の色（`JsonUIComponent.Text.linkColor`）。
    let linkColor: JsonUIColor?
    /// リンクの部分を押したとき。`nil` なら（`onLink` が無ければ）リンクにしない。
    let onLink: ((JsonValue) -> Void)?

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.jsonUIFonts) private var fonts

    /// リンクの部分に付ける URL の頭。押されたら、後ろの番号の部分の `link` を `onLink` に渡す。
    private static let scheme = "jsonui-span"

    var body: some View {
        spans.indices.reduce(SwiftUI.Text(verbatim: "")) { $0 + segment(at: $1) }
            .jsonUITextStyle(style, paintsGradient: true, shrinks: true)
            .tint((linkColor ?? style.color)?.swiftUI ?? .primary)
            .environment(\.openURL, OpenURLAction { url in
                guard url.scheme == Self.scheme, let index = Int(url.absoluteString.dropFirst(Self.scheme.count + 1)),
                      spans.indices.contains(index), let link = spans[index].link else { return .discarded }
                onLink?(link)
                return .handled
            })
    }

    private func segment(at index: Int) -> SwiftUI.Text {
        let span = spans[index]
        let resolved = span.style(base: style, linkColor: linkColor)
        var attributed = AttributedString(span.text)
        if let background = span.backgroundColor { attributed.backgroundColor = background.swiftUI }
        if span.link != nil, onLink != nil { attributed.link = URL(string: "\(Self.scheme):\(index)") }
        var text = SwiftUI.Text(attributed)
            .font(resolved.font(scale: { jsonUIScaledTextSize($0, dynamicTypeSize: dynamicTypeSize) }, fonts: fonts))
        // ノードのグラデーションで塗る部分は色を書かない（外側の foregroundStyle のグラデーションを使う）。
        // `foregroundColor(nil)` を書くと、その部分は既定の色に戻ってしまう（グラデーションが消える）ので、呼ばない。
        if resolved.colorGradient == nil, let color = resolved.color { text = text.foregroundColor(color.swiftUI) }
        return text
            // ノードの線を、この部分だけ消せるように、どの部分にも線の有無を書く。
            .underline(resolved.textDecoration == .underline)
            .strikethrough(resolved.textDecoration == .strikethrough)
    }
}
#endif
