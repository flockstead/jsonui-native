#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// `zoomable` の `image`（仕様 13 節）。その場でピンチ・ダブルタップで拡大し、拡大している間は指でずらせる。
/// 倍率・ずらしの決め方はコアの ``JsonUIImageZoom``（Android と同じ値）。元の大きさの間はドラッグを受けない
/// （`pager` の横のめくりに渡す）。拡大した絵は枠で切る。押す操作は拡大に使い、外の `onTap` には届けない。
struct JsonUIZoomable: ViewModifier {
    let enabled: Bool
    /// 変わったら（別の画像になったら）元の大きさに戻す。提供されたビューは作り直さない。
    let resetKey: String?
    @State private var zoom = JsonUIImageZoom.identity
    /// 指を動かしている間の、前の倍率の変化・ずらし（前の値からの差だけ変える。Compose の変化の受け取り方と同じ）。
    @State private var lastMagnification: CGFloat?
    @State private var lastTranslation: CGSize?
    /// ジェスチャの間だけ真（取り消されたときも SwiftUI が偽に戻すので、前の値を確実に捨てられる）。
    @GestureState private var pinching = false
    @GestureState private var panning = false
    @State private var size = CGSize.zero

    @ViewBuilder
    func body(content: Content) -> some View {
        if enabled {
            content
                .onGeometryChange(for: CGSize.self) { $0.size } action: { resize($0) }
                .scaleEffect(zoom.scale)
                .offset(x: zoom.offsetX, y: zoom.offsetY)
                .clipped()
                .contentShape(Rectangle())
                // ダブルタップで拡大・元に戻す。1 回だけの押しも受け止め、外の onTap に届けない。
                .gesture(
                    SpatialTapGesture(count: 2)
                        .onEnded { value in
                            withAnimation(.easeOut(duration: Double(JsonUIImageZoom.doubleTapMillis) / 1000)) {
                                zoom = zoom.doubleTapped(
                                    x: value.location.x, y: value.location.y, width: size.width, height: size.height
                                )
                            }
                        }
                        .exclusively(before: TapGesture())
                )
                .simultaneousGesture(
                    MagnificationGesture()
                        .updating($pinching) { _, state, _ in state = true }
                        .onChanged { value in
                            let last = lastMagnification ?? 1
                            lastMagnification = value
                            guard last > 0 else { return }
                            zoom = zoom.pinched(by: value / last, width: size.width, height: size.height)
                        }
                )
                // 拡大している間だけ、ドラッグでずらす。先に受けて、外の pager のめくり・スクロールに渡さない
                // （元の大きさでは受けず、めくりに渡す）。ピンチは simultaneousGesture なので同時に受ける。
                .highPriorityGesture(
                    DragGesture()
                        .updating($panning) { _, state, _ in state = true }
                        .onChanged { value in
                            let last = lastTranslation ?? .zero
                            lastTranslation = value.translation
                            zoom = zoom.panned(
                                dx: value.translation.width - last.width, dy: value.translation.height - last.height,
                                width: size.width, height: size.height
                            )
                        },
                    including: zoom.isZoomed ? .all : .subviews
                )
                .onChange(of: pinching) { active in
                    guard !active else { return }
                    lastMagnification = nil
                    // 1 の近くで止めたら元の大きさに戻す（めくれなくならないように）。
                    withAnimation(.easeOut(duration: Double(JsonUIImageZoom.settleMillis) / 1000)) { zoom = zoom.settled() }
                }
                .onChange(of: panning) { if !$0 { lastTranslation = nil } }
                .onChange(of: resetKey) { _ in
                    zoom = .identity
                    lastMagnification = nil
                    lastTranslation = nil
                }
        } else {
            content
        }
    }

    /// 枠の大きさが変わったら（回転など）、ずらしを新しい大きさに収め直す。
    private func resize(_ next: CGSize) {
        size = next
        zoom = JsonUIImageZoom(scale: zoom.scale, offsetX: zoom.offsetX, offsetY: zoom.offsetY, width: next.width, height: next.height)
    }
}

/// `imageProvider` が無いときの `image`。画像は取得せず、`alt` を読み上げのラベルにした空の枠を描く（大きさは囲む側が決める）。
struct JsonUIImagePlaceholder: View {
    let image: JsonUIComponent.Image

    var body: some View {
        let frame = Rectangle().fill(Color.secondary.opacity(0.15))
        if let alt = image.alt {
            frame
                .accessibilityElement()
                .accessibilityLabel(SwiftUI.Text(verbatim: alt))
                .accessibilityAddTraits(.isImage)
        } else {
            // alt が無い画像は飾りとして読み上げない（仕様 13 節）。
            frame.accessibilityHidden(true)
        }
    }
}

#endif
