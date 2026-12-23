#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// `markdown`（仕様 13.7 節）を、かたまりごとに縦に並べて描く。読むのはコアの `JsonUIMarkdown.parse`。
///
/// 段落・見出し・箇条書きの項目は `JsonUISpanText` で描く（リンクは `onLink` に URL の文字列を渡す）。
/// 幅は親の幅いっぱいにする（文書として折り返すため。Compose と同じ）。`maxLines` は使わない。
struct JsonUIMarkdownView: View {
    let markdown: JsonUIComponent.Markdown
    /// ノードの文字の見た目。
    let style: JsonUITextStyle
    /// リンクを押したとき。`nil` なら（`onLink` が無ければ）リンクにしない。
    let onLink: ((JsonValue) -> Void)?

    var body: some View {
        VStack(alignment: .leading, spacing: markdown.spacing) {
            ForEach(markdown.blocks.indices, id: \.self) { index in
                block(markdown.blocks[index])
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var base: JsonUITextStyle {
        var base = style
        base.maxLines = nil
        return base
    }

    @ViewBuilder
    private func block(_ block: JsonUIMarkdownBlock) -> some View {
        switch block {
        case let .paragraph(spans):
            spanText(spans, style: base)
        case let .heading(level, spans):
            spanText(spans, style: JsonUIMarkdown.headingStyle(base: base, level: level))
                .accessibilityAddTraits(.isHeader)
        case let .listBlock(_, _, items):
            VStack(alignment: .leading, spacing: 4) {
                ForEach(items.indices, id: \.self) { index in
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        SwiftUI.Text(verbatim: block.marker(index)).jsonUITextStyle(base, paintsGradient: true).fixedSize()
                        spanText(items[index], style: base)
                    }
                }
            }
        case let .code(text, _):
            SwiftUI.Text(verbatim: text)
                .jsonUITextStyle(JsonUIMarkdown.codeStyle(base: base), paintsGradient: true)
                .fixedSize(horizontal: false, vertical: true)
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(markdown.codeBackground.swiftUI, in: RoundedRectangle(cornerRadius: 8))
        case .divider:
            Rectangle()
                .fill(Color.secondary.opacity(0.3))
                .frame(height: 1)
                .frame(maxWidth: .infinity)
        }
    }

    private func spanText(_ spans: [JsonUITextSpan], style: JsonUITextStyle) -> some View {
        JsonUISpanText(spans: spans, style: style, linkColor: markdown.linkColor, onLink: onLink)
            .fixedSize(horizontal: false, vertical: true)
    }
}
#endif
