#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// `progress`（進み具合のバー・円。仕様 13 節）。大きさは決まっていて（バーは高さ 4 で幅いっぱい、円は 40×40）、
/// `width`・`height` を書いても中の絵は変わらない（枠の左上に置く。Compose と同じ）。
///
/// - バー（`bar`）: 高さ 4pt の角の丸い溝に、進んだ分を書き始め側から塗る（iOS の標準のバーと同じ形）。下地の色（`trackColor`）を
///   変えられるよう自分で描く。終わりの見えない形は、溝の 3 割の塗りが 1.2 秒で流れ続ける（時刻から位置を決めるので、
///   画面を出入りしても止まらない。Compose と同じ動き）。
/// - 円（`circle`）: 40×40 の枠。進み具合のある形は、線の太さ 4pt の輪を 12 時から時計回りに塗る。終わりの見えない形は、
///   iOS の標準のくるくる（`ProgressView`）を枠の真ん中に置く。
/// - 読み上げは標準の `ProgressView` と同じ（「何パーセント」、終わりの見えない形は「処理中」）。
struct JsonUIProgressView: View {
    let progress: JsonUIComponent.Progress

    private var tint: Color { progress.color?.swiftUI ?? .accentColor }
    private var track: Color { progress.trackColor?.swiftUI ?? JsonUIProgressView.defaultTrack }

    var body: some View {
        switch progress.shape {
        case .bar:
            bar
        case .circle:
            circle
                .frame(width: JsonUIProgressView.ringSize, height: JsonUIProgressView.ringSize)
                // 輪の内側の空いた所も押した場所に含める（stack の下の兄弟に届かない。Compose と同じ）。
                .contentShape(Rectangle())
                .modifier(JsonUIProgressAccessibility(value: progress.value))
        }
    }

    private var bar: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(track)
                if let value = progress.value {
                    // 進んだ分は書き始め側（右から左の書字方向なら右）から伸ばす。
                    Capsule().fill(tint).frame(width: proxy.size.width * value)
                } else {
                    JsonUIIndeterminateBar(color: tint, width: proxy.size.width)
                        .flipsForRightToLeftLayoutDirection(true)
                }
            }
            // 流れる塗りは溝の外に出さない。
            .clipShape(Capsule())
        }
        .frame(height: JsonUIProgressView.barHeight)
        .frame(maxWidth: .infinity)
        .modifier(JsonUIProgressAccessibility(value: progress.value))
    }

    @ViewBuilder
    private var circle: some View {
        if let value = progress.value {
            ZStack {
                Circle().stroke(track, lineWidth: JsonUIProgressView.ringStroke)
                Circle()
                    .trim(from: 0, to: value)
                    .stroke(tint, style: StrokeStyle(lineWidth: JsonUIProgressView.ringStroke, lineCap: .round))
                    .rotationEffect(.degrees(-90))
            }
            .padding(JsonUIProgressView.ringStroke / 2)
        } else {
            ProgressView().progressViewStyle(.circular).tint(tint)
        }
    }

    static let barHeight: CGFloat = 4
    static let ringSize: CGFloat = 40
    static let ringStroke: CGFloat = 4
    /// 既定の下地の色（iOS の標準のバーの溝と同じ、薄い灰色。エディタのプレビューも同じ値）。
    static let defaultTrack = Color(red: 120 / 255, green: 120 / 255, blue: 128 / 255, opacity: 0.2)
    /// 流れる塗りの 1 周の秒数と、溝に対する長さ。
    static let cycle: Double = 1.2
    static let segment: CGFloat = 0.3
}

/// 終わりの見えない形のバー。溝の 3 割の長さの塗りが、左の外から右の外へ流れ続ける。位置は時刻だけで決める。
private struct JsonUIIndeterminateBar: View {
    let color: Color
    let width: CGFloat

    var body: some View {
        TimelineView(.animation) { context in
            let cycle = JsonUIProgressView.cycle
            let phase = context.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: cycle) / cycle
            let length = width * JsonUIProgressView.segment
            Capsule()
                .fill(color)
                .frame(width: length)
                .offset(x: -length + (width + length) * phase)
        }
    }
}

/// 読み上げ。iOS の標準の `ProgressView` と同じ読み方にする（進み具合があれば「何パーセント」、無ければ「処理中」）。
private struct JsonUIProgressAccessibility: ViewModifier {
    let value: Double?

    func body(content: Content) -> some View {
        content.accessibilityRepresentation {
            if let value {
                ProgressView(value: value)
            } else {
                ProgressView()
            }
        }
    }
}
#endif
