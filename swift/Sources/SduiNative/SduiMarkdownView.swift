#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// `markdown`（仕様 13.7 節）と `html`（13.7.1 節）を、かたまりごとに縦に並べて描く。読むのはコアの `SduiMarkdown`・`SduiHtml`。
///
/// 段落・見出し・箇条書きの項目は `SduiSpanText` で描く（リンクは `onLink` に URL の文字列を渡す）。
/// 幅は親の幅いっぱいにする（文書として折り返すため。Compose と同じ）。`maxLines` は使わない。
struct SduiMarkdownView: View {
    let markdown: SduiComponent.Markdown
    /// ノードの文字の見た目。
    let style: SduiTextStyle
    /// リンクを押したとき。`nil` なら（`onLink` が無ければ）リンクにしない。
    let onLink: ((JsonValue) -> Void)?
    /// アプリの画像ローダー（`html` の画像）。無ければ仮の枠を描く。
    let imageProvider: SduiImageProvider?

    var body: some View {
        VStack(alignment: .leading, spacing: markdown.spacing) {
            ForEach(markdown.blocks.indices, id: \.self) { index in
                if case let .indented(level, inner) = markdown.blocks[index] {
                    block(inner).padding(.leading, Double(level) * SduiMarkdownBlock.indentWidth)
                } else {
                    block(markdown.blocks[index])
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var base: SduiTextStyle {
        var base = style
        base.maxLines = nil
        base.textOverflow = nil
        return base
    }

    @ViewBuilder
    private func block(_ block: SduiMarkdownBlock) -> some View {
        switch block {
        case let .paragraph(spans):
            spanText(spans, style: base)
        case let .heading(level, spans):
            spanText(spans, style: SduiMarkdown.headingStyle(base: base, level: level))
                .accessibilityAddTraits(.isHeader)
        case let .listBlock(_, _, items):
            VStack(alignment: .leading, spacing: 4) {
                ForEach(items.indices, id: \.self) { index in
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        SwiftUI.Text(verbatim: block.marker(index)).sduiTextStyle(base, paintsGradient: true).fixedSize()
                        spanText(items[index], style: base)
                    }
                }
            }
        case let .code(text, _):
            SwiftUI.Text(verbatim: text)
                .sduiTextStyle(SduiMarkdown.codeStyle(base: base), paintsGradient: true)
                .fixedSize(horizontal: false, vertical: true)
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(markdown.codeBackground.swiftUI, in: RoundedRectangle(cornerRadius: 8))
        case .divider:
            Rectangle()
                .fill(Color.secondary.opacity(0.3))
                .frame(height: 1)
                .frame(maxWidth: .infinity)
        case let .image(image):
            self.image(image)
        case let .table(table):
            SduiHtmlTableView(table: table, markdown: markdown, style: base, onLink: onLink)
        case .indented:
            // 字下げは重ねない（コアは 1 つの段にまとめる）。
            EmptyView()
        }
    }

    /// 画像。枠は `img` に書いた大きさだけで決め（読み込んだ絵の大きさでは変えない）、幅は書いた幅と親の幅の小さいほう。
    @ViewBuilder
    private func image(_ image: SduiMarkdownImage) -> some View {
        let content = SduiComponent.Image(url: image.url, contentMode: .fit, alt: image.alt)
        let frame = Color.clear
            .aspectRatio(image.aspectRatio, contentMode: .fit)
            .overlay {
                SduiMediaFrame(frame: SduiImageFrame(zeroWidth: false, zeroHeight: false)) {
                    if let imageProvider {
                        imageProvider(content)
                    } else {
                        SduiImagePlaceholder(image: content)
                    }
                }
            }
            .frame(maxWidth: image.width.map { CGFloat($0) } ?? .infinity)
            .fixedSize(horizontal: false, vertical: true)
        if let link = image.link, let onLink {
            SwiftUI.Button { onLink(.string(link)) } label: { frame.contentShape(Rectangle()) }
                .buttonStyle(.plain)
                .accessibilityRemoveTraits(.isButton)
                .accessibilityAddTraits(.isLink)
                // alt が無ければ、ブラウザと同じくリンクの URL を名前にする（名前の無い押せる物にしない）。
                .accessibilityLabel(SwiftUI.Text(verbatim: image.alt ?? link))
        } else {
            frame
        }
    }

    private func spanText(_ spans: [SduiTextSpan], style: SduiTextStyle) -> some View {
        SduiSpanText(spans: spans, style: style, linkColor: markdown.linkColor, onLink: onLink)
            .fixedSize(horizontal: false, vertical: true)
    }
}
#endif
