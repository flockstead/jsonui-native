#if canImport(SwiftUI)
import Foundation
import SwiftUI

/// 文字・画像・動画・ボタン・空き・アプリが登録したコンポーネントを描く（`SduiNodeView` の `content` から呼ぶ）。
extension SduiNodeView {
    /// テキスト。spans があれば部分ごとに飾り、リンクを押せる（onLink）。
    @ViewBuilder
    func textContent(_ text: SduiComponent.Text, props: [String: JsonValue], propsLocation: String) -> some View {
        let textStyle = SduiTextStyle.resolve(props, location: propsLocation, theme: context.theme, report: context.report)
        // 配置の検査（テストで記録係を入れたときだけ）：maxLines を書いていない文字が枠に収まらず切れていないか。
        textView(text, style: textStyle).modifier(SduiTextFitProbe(
            owner: SduiLayoutOwner(location: location, itemKeys: itemKeys), enabled: textStyle.maxLines == nil, measured: textView(text, style: textStyle)
        ))
    }

    @ViewBuilder
    private func textView(_ text: SduiComponent.Text, style textStyle: SduiTextStyle) -> some View {
        if let spans = text.spans {
            SduiSpanText(
                spans: spans, style: textStyle, linkColor: text.linkColor,
                onLink: (node.events["onLink"]?.isEmpty ?? true) ? nil : { link in fire("onLink", extra: ["link": link]) }
            )
        } else {
            SwiftUI.Text(verbatim: text.text).sduiTextStyle(textStyle, paintsGradient: true, shrinks: true)
        }
    }

    /// Markdown のテキスト。リンクを押せば onLink を実行する。
    @ViewBuilder
    func markdownContent(_ markdown: SduiComponent.Markdown, props: [String: JsonValue], propsLocation: String) -> some View {
        SduiMarkdownView(
            markdown: markdown,
            style: SduiTextStyle.resolve(props, location: propsLocation, theme: context.theme, report: context.report),
            onLink: (node.events["onLink"]?.isEmpty ?? true) ? nil : { link in fire("onLink", extra: ["link": link]) },
            imageProvider: context.imageProvider
        )
    }

    /// 画像。アプリの画像ローダーが無ければ仮の枠を描く。
    @ViewBuilder
    func imageContent(_ image: SduiComponent.Image, style: SduiStyle, propsLocation: String) -> some View {
        // 枠は JSON だけで決める（決まらない向きは 0。アプリの画像ローダーの大きさでは広げない。仕様 13 節）。
        SduiMediaFrame(frame: SduiImageFrame.resolve(style, location: propsLocation, report: context.report)) {
            if let provider = context.imageProvider {
                // zoomable ならその場でピンチ・ダブルタップで拡大する（仕様 13 節）。仮の枠は拡大しない。
                provider(image).modifier(SduiZoomable(enabled: image.zoomable, resetKey: image.url))
            } else {
                SduiImagePlaceholder(image: image)
            }
        }
    }

    /// 動画。
    @ViewBuilder
    func videoContent(_ video: SduiComponent.Video, style: SduiStyle, propsLocation: String) -> some View {
        // 枠は image と同じく JSON だけで決める（仕様 13 節）。
        SduiMediaFrame(frame: SduiImageFrame.resolve(style, location: propsLocation, report: context.report)) {
            SduiVideoView(video: video, id: SduiDataScope.owner(location: location, itemKeys: itemKeys), urlLocation: "\(propsLocation).url",
                            imageProvider: context.imageProvider, report: context.report, videos: context.model.videos)
        }
    }

    /// ボタン。menu があれば押すとメニューを開く。
    @ViewBuilder
    func buttonContent(_ button: SduiComponent.Button, component: SduiComponent, style: SduiStyle, props: [String: JsonValue], propsLocation: String) -> some View {
        let textStyle = SduiTextStyle.resolve(props, location: propsLocation, theme: context.theme, report: context.report)
        // 押せる範囲は枠全体（padding・背景を含む）。title の色は文字の既定と同じ。押せないときは全体を 0.4（仕様 13 節）。
        let label = SwiftUI.Text(verbatim: button.title)
            .sduiTextStyle(textStyle, paintsGradient: true, shrinks: true)
            // 広い枠の中で、title を textAlign の向きに寄せる（仕様 12 節）。
            .sduiStyle(style, alignment: Alignment(horizontal: (textStyle.textAlign ?? .start).horizontal, vertical: .top), limits: SduiStyle.writesLimits(props))
            .contentShape(Rectangle())
        Group {
            if node.menu.isEmpty {
                SduiLongPressButton(
                    plan: pressPlan(component),
                    action: { fire("onTap") },
                    longPress: { fire("onLongPress") }
                ) { label }
            } else {
                // menu があれば、押すとメニューが開く（onTap・onLongPress は走らない。仕様 13 節）。
                Menu {
                    SduiMenuItems(
                        items: node.menu, scope: nodeScope, location: "\(location).menu", report: context.report,
                        select: { fireMenu($0) }
                    )
                } label: { label }
                .menuStyle(.button)
                .modifier(SduiSwallowLongPress(active: pressPlan(component).swallowsLongPress))
            }
        }
        .buttonStyle(SduiButtonStyle())
        .disabled(button.disabled)
        .opacity(button.disabled ? 0.4 : 1)
    }

    /// 空き。column / row の中では残りを埋め、外では minLength の大きさを取る。
    @ViewBuilder
    func spacerContent(_ spacer: SduiComponent.Spacer) -> some View {
        if parentAxis != nil {
            // 交わる向きの大きさは 0（Compose と同じ）。SwiftUI の Spacer はスタックの外では両方の向きに広がるので、
            // SduiLinearLayout の中で row の高さ（column の幅）を親いっぱいにしないよう、交わる向きを 0 に決める。
            SwiftUI.Spacer(minLength: spacer.minLength)
                .frame(width: parentAxis == .vertical ? 0 : nil, height: parentAxis == .horizontal ? 0 : nil)
        } else {
            // column / row / scroll の外では、minLength の大きさだけを取る（仕様 13 節）。
            Color.clear.frame(width: spacer.minLength, height: spacer.minLength)
        }
    }

    /// アプリが登録したコンポーネント（仕様 13.3 節）。
    @ViewBuilder
    func customContent(_ type: String, props: [String: JsonValue], propsLocation: String, inner: SduiRenderContext) -> some View {
        // 登録の無いものは body で外している。登録したものは、中身をアプリが作り、スタイルは外側で掛ける（仕様 13.3 節）。
        if let builder = context.components.builder(for: type) {
            // 何も描かない登録でも 1 つのビューとして置く（スタイルの大きさ・onAppear・外枠の記録が効くように）。
            // 中身は左上に重ねる（Compose の Box と同じ）。
            ZStack(alignment: .topLeading) {
                Color.clear.frame(width: 0, height: 0)
                builder(SduiCustomNode(
                    type: type,
                    id: node.id,
                    props: SduiProps(props, location: propsLocation, theme: context.theme, report: context.report),
                    node: node,
                    location: location,
                    locals: locals,
                    itemKeys: itemKeys,
                    context: inner,
                    fireEvent: { [self] event in fire(event) }
                ))
            }
        }
    }
}
#endif
