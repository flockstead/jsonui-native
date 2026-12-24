#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// `text` の `spans`（部分ごとに装飾した文字。仕様 13 節）を、1 つの文字のかたまりとして描く。
///
/// 部分ごとの見た目はコアの `SduiTextSpan.style(base:linkColor:)` が決める。リンクの部分は、押すと `onLink` に値を渡す
/// （URL として開かない）。SwiftUI はリンクを `tint` の 1 色で塗るので、リンクの色はノードで 1 色（`linkColor`）にそろえる。
struct SduiSpanText: View {
    let spans: [SduiTextSpan]
    /// ノードの文字の見た目。
    let style: SduiTextStyle
    /// リンクの部分の色（`SduiComponent.Text.linkColor`）。
    let linkColor: SduiColor?
    /// リンクの部分を押したとき。`nil` なら（`onLink` が無ければ）リンクにしない。
    let onLink: ((JsonValue) -> Void)?

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.sduiFonts) private var fonts
    /// 並べ替えのできる行などが、子孫を 1 つの読み上げの要素にまとめているか。
    @Environment(\.sduiAccessibilityCombined) private var combined

    /// リンクの部分に付ける URL の頭。押されたら、後ろの番号の部分の `link` を `onLink` に渡す。
    private static let scheme = "sdui-span"

    var body: some View {
        spans.indices.reduce(SwiftUI.Text(verbatim: "")) { $0 + segment(at: $1) }
            .sduiTextStyle(style, paintsGradient: true, shrinks: true)
            .tint((linkColor ?? style.color)?.swiftUI ?? .primary)
            .environment(\.openURL, OpenURLAction { url in
                guard url.scheme == Self.scheme, let index = Int(url.absoluteString.dropFirst(Self.scheme.count + 1)),
                      spans.indices.contains(index), let link = spans[index].link else { return .discarded }
                onLink?(link)
                return .handled
            })
            .modifier(SduiGroupedLinks(links: SduiTextSpan.links(in: spans), onLink: combined ? onLink : nil))
    }

    private func segment(at index: Int) -> SwiftUI.Text {
        let span = spans[index]
        let resolved = span.style(base: style, linkColor: linkColor)
        var attributed = AttributedString(span.text)
        if let background = span.backgroundColor { attributed.backgroundColor = background.swiftUI }
        if span.link != nil, onLink != nil { attributed.link = URL(string: "\(Self.scheme):\(index)") }
        var text = SwiftUI.Text(attributed)
            .font(resolved.font(scale: { sduiScaledTextSize($0, dynamicTypeSize: dynamicTypeSize) }, fonts: fonts))
        // ノードのグラデーションで塗る部分は色を書かない（外側の foregroundStyle のグラデーションを使う）。
        // `foregroundColor(nil)` を書くと、その部分は既定の色に戻ってしまう（グラデーションが消える）ので、呼ばない。
        if resolved.colorGradient == nil, let color = resolved.color { text = text.foregroundColor(color.swiftUI) }
        return text
            // ノードの線を、この部分だけ消せるように、どの部分にも線の有無を書く。
            .underline(resolved.textDecoration == .underline)
            .strikethrough(resolved.textDecoration == .strikethrough)
    }
}

/// まとめた要素の中では、SwiftUI は文字のリンクを読み上げから選べなくする（ボタンだけを操作として残す）ので、リンクを操作の一覧に
/// 載せる（仕様 13 節）。Compose はリンクを別の要素のまま残すので要らない。
private struct SduiGroupedLinks: ViewModifier {
    let links: [SduiTextSpan.Link]
    let onLink: ((JsonValue) -> Void)?

    func body(content: Content) -> some View {
        // 分かれ方はノードの定義と置き場所で決まり、式の値では変わらない（文字が作り直されない）。
        if let onLink {
            content.accessibilityActions {
                ForEach(links.indices, id: \.self) { index in
                    Button { onLink(links[index].value) } label: { SwiftUI.Text(verbatim: links[index].name) }
                }
            }
        } else {
            content
        }
    }
}
#endif
