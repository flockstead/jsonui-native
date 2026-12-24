#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// `skeleton`（読み込み中の形だけの仮の表示。仕様 13 節）。大きさ・明滅の明るさはコアの `SduiComponent.Skeleton` が決める
/// （Compose と同じ）。
///
/// - `text`: 高さ 12 の角の丸い帯を、間を 8 空けて `lines` 本、幅いっぱいに並べる（2 本以上なら最後の帯は 6 割の幅）。
/// - `rect`: 枠いっぱいの角の丸い箱（高さを書かなければ 16）。幅は、書かなければいっぱい。
/// - `circle`: 枠に収まる丸（大きさを書かなければ 40×40。幅だけ書けば、その幅の丸）。
/// - 明滅は時刻から明るさを決める（画面を出入りしても、並べたスケルトンがそろって明滅する）。「視差効果を減らす」なら止める
///   （見本のスクショのテストも止める。``SduiMotion/pausedForScreenshots``）。
/// - 読み上げでは読まない（`accessibilityLabel` を書けば、その名前で読む。12.1 節）。
struct SduiSkeletonView: View {
    let skeleton: SduiComponent.Skeleton
    /// 高さを共通のスタイル（`height`・`aspectRatio`）で決めているか。決めていなければ既定の高さにする。
    let sizedHeight: Bool
    /// 幅か高さを共通のスタイルで決めているか（`circle` が既定の 40×40 にするかを見る）。
    let sized: Bool
    /// 大きさを決めていないときの `rect` の高さと `circle` の大きさ（既定を上限に収めたもの）。
    let rectHeight: CGFloat
    let circleSize: CGSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var fill: Color { (skeleton.color ?? SduiComponent.Skeleton.defaultColor).swiftUI }

    /// 明滅を止めるか（「視差効果を減らす」、または見本のスクショのテスト）。
    /// 見本の画面のスクショのテストでは、止めて明るさ 1 のまま撮る（``SduiMotion/pausedForScreenshots``）。
    private var paused: Bool { reduceMotion || SduiMotion.pausedForScreenshots }

    var body: some View {
        TimelineView(.animation(paused: paused)) { context in
            shape.opacity(SduiComponent.Skeleton.pulseOpacity(
                atSeconds: context.date.timeIntervalSinceReferenceDate, reduceMotion: paused
            ))
            // 行の間・最後の行の空きを押しても下の兄弟に届かないよう、枠全体で止める（Android と同じ）。
            .contentShape(Rectangle())
        }
        .accessibilityHidden(true)
    }

    @ViewBuilder
    private var shape: some View {
        switch skeleton.shape {
        case .text:
            VStack(alignment: .leading, spacing: SduiComponent.Skeleton.lineSpacing) {
                ForEach(0..<skeleton.lines, id: \.self) { index in
                    GeometryReader { proxy in
                        RoundedRectangle(cornerRadius: SduiComponent.Skeleton.lineCornerRadius)
                            .fill(fill)
                            .frame(width: proxy.size.width * skeleton.lineWidthFraction(index))
                    }
                    .frame(height: SduiComponent.Skeleton.lineHeight)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        case .rect:
            RoundedRectangle(cornerRadius: SduiComponent.Skeleton.rectCornerRadius)
                .fill(fill)
                .frame(height: sizedHeight ? nil : rectHeight)
                .frame(maxWidth: .infinity, maxHeight: sizedHeight ? .infinity : nil)
        case .circle:
            if sized {
                Circle().fill(fill).aspectRatio(1, contentMode: .fit)
            } else {
                Circle().fill(fill).frame(width: circleSize.width, height: circleSize.height)
            }
        }
    }
}
#endif
