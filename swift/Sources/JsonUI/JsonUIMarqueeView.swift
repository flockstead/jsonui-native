#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// `marquee`（中身を横に流し続ける帯。仕様 13 節）。中身の位置はコアの `JsonUIComponent.Marquee.offset` が決める（Compose と同じ）。
///
/// - 帯の幅は、親が出した幅いっぱい。高さは中身の高さ。中身は `row` と同じに並べ、横は上限なしで測る（`scroll` の横の中と同じ）。
/// - 中身は 1 つだけ描き、帯の端の外へ出切ったら反対の端の外から入る（子を 2 度描かないので、`onAppear` なども 1 度だけ）。
/// - 「視差効果を減らす」・画面から外れた後・見本のスクショのテスト（``JsonUIMotion/pausedForScreenshots``）では止め、先頭に置く。
///   裏にいる間は OS が描き直さない（戻ると、経過時間の分だけ進んだ位置から続く。Compose と同じ）。
/// - 帯の外にはみ出した分は切る。
struct JsonUIMarqueeView<Content: View>: View {
    let marquee: JsonUIComponent.Marquee
    @ViewBuilder let content: Content

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.layoutDirection) private var layoutDirection
    @Environment(\.jsonUIRowShown) private var shown
    @State private var start = Date()
    @State private var contentWidth: CGFloat = 0
    @State private var frameWidth: CGFloat = 0
    @State private var visible = false

    /// 幅がまだ測れていない（中身が空など）ときも、動かす物が無いので止める。
    private var paused: Bool {
        reduceMotion || !visible || !shown || JsonUIMotion.pausedForScreenshots || contentWidth <= 0 || frameWidth <= 0
    }

    var body: some View {
        TimelineView(.animation(paused: paused)) { timeline in
            content
                .fixedSize(horizontal: true, vertical: false)
                .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { contentWidth = $0 }
                // 描いた絵だけを動かす。`.offset` で動かすと、中身の column・row が毎フレーム子を測り直して並べ直し、帯が見えている
                // 間ずっと重くなる（見本の sale で 1 秒に約 2,700 回。#398）。
                .transformEffect(CGAffineTransform(translationX: offset(at: timeline.date), y: 0))
                // min も書く（max だけでは、中身が帯より長いと帯が中身の幅に広がる）。上限なしの提案では中身の幅（Compose と同じ）。
                .frame(minWidth: 0, maxWidth: .infinity, alignment: Alignment(horizontal: .leading, vertical: marquee.alignment.vertical))
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { frameWidth = $0 }
        .clipped()
        // 出るたびに先頭から流し始める（Compose と同じ）。前もって組んだだけで見えていない間は止め（毎コマ描き直さない）、見えたときに先頭から流す（#1046）。
        .onAppear {
            start = Date()
            visible = true
        }
        .onDisappear { visible = false }
        .onChange(of: shown) { if $0 { start = Date() } }
    }

    /// コアの位置は書き終わりの向きが正。`.offset(x:)` は書字方向で左右を返さないので、右から左の画面では符号を返す
    /// （Compose の `placeRelative` と同じ向きにする）。
    private func offset(at date: Date) -> CGFloat {
        let x = CGFloat(marquee.offset(
            atSeconds: date.timeIntervalSince(start), contentWidth: Double(contentWidth), frameWidth: Double(frameWidth), paused: paused
        ))
        return layoutDirection == .rightToLeft ? -x : x
    }
}

/// 動き続けるもの（`skeleton` の明滅・`marquee`・`confetti`）を、見本の画面のスクショのテストで止める印。
enum JsonUIMotion {
    /// 環境変数 `JSONUI_PAUSE_ANIMATIONS=1`（`scripts/ci-ios-screenshots.sh` が渡す）。時刻で決まる動きは、止めないと撮る瞬間ごとに
    /// 絵が変わり、比べが揺れる（#299 の続き）。公開の API ではなく、アプリの利用者の見た目は変えない（止めたときは「視差効果を減らす」と同じ。`confetti` だけは舞い上がった一コマで止める）。
    static let pausedForScreenshots = ProcessInfo.processInfo.environment["JSONUI_PAUSE_ANIMATIONS"] == "1"
}

#endif
