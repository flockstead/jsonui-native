#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// `confetti`（紙吹雪を一度だけ舞わせる。仕様 13 節）。各片の位置・向き・色はコアの `JsonUIComponent.Confetti.pieces` が決める（Compose と同じ）。
///
/// - 大きさは `width`・`height`・`aspectRatio` で決める（どれも無い向きは 0。ふつうは `stack` の中で両方 `fill` にして、重ねた物の上に舞わせる）。枠の外へ出た片は切る。
/// - 最初に出たときと、`trigger` が変わったときに、`delay` を待ってから舞わせる。同じ画面に戻っただけでは舞わせ直さない
///   （画面の状態が残る間。途中で離れて戻ったときは、舞い始めからの時間の位置から続ける。`visible` で消して出し直したときは舞わせる）。
///   終わったら描き直しを止める。
/// - 押す操作は通す（下の兄弟に届く）。読み上げでは読まない。
/// - 「視差効果を減らす」では舞わせない（何も描かない）。見本のスクショのテスト（``JsonUIMotion/pausedForScreenshots``）では、
///   `stillMilliseconds` の時刻の絵で止める。
struct JsonUIConfettiView: View {
    let confetti: JsonUIComponent.Confetti
    let sizedWidth: Bool
    let sizedHeight: Bool

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// 舞わせ始めた時刻（`delay` を待つ前）。`nil` はまだ。
    @State private var start: Date?
    /// 舞わせたときの `trigger`（キーを並べた JSON の文字列）。`nil` はまだ舞わせていない。
    @State private var playedTrigger: String?
    @State private var finished = false

    var body: some View {
        content
            .frame(width: sizedWidth ? nil : 0, height: sizedHeight ? nil : 0)
            .clipped()
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            // 前もって組んだだけで見えていない間は舞わせない（#1046）。
            .modifier(JsonUIShownLifecycle(appear: { playIfNew(triggerKey) }, disappear: {}))
            // コードポイントの並びで変化を見る（文字列の `==` は NFC と NFD を同じとみなす）。
            // 新しい値は引数から取る（iOS 16 の `onChange` の閉包は前の描画の `self` を持つので、`triggerKey` を読むと古い値になる）。
            .onChange(of: Array(triggerKey.unicodeScalars)) { scalars in
                var key = String.UnicodeScalarView()
                key.append(contentsOf: scalars)
                playIfNew(String(key))
            }
            .task(id: start) {
                // 舞い終わったら、TimelineView の描き直しを止める。画面に戻るたびに動き直すので、残りの時間だけ待つ
                // （途中で離れて戻ったときは、残りを続けて描く。Compose と同じ）。
                guard let start else { return }
                let remaining = start.addingTimeInterval((confetti.delay + confetti.duration) / 1000).timeIntervalSinceNow
                guard remaining > 0 else {
                    finished = true
                    return
                }
                try? await Task.sleep(nanoseconds: UInt64(remaining * 1_000_000_000))
                if !Task.isCancelled { finished = true }
            }
    }

    @ViewBuilder private var content: some View {
        if JsonUIMotion.pausedForScreenshots {
            // スクショのテストは「視差効果を減らす」より先に見る（`ci-ios-screenshots.sh` はこの設定を入れて撮るが、効く回と効かない回があり、
            // 紙吹雪が写ったり写らなかったりした）。
            Canvas { context, size in draw(context, size: size, milliseconds: JsonUIComponent.Confetti.stillMilliseconds) }
        } else if reduceMotion {
            Color.clear
        } else if let start, !finished {
            TimelineView(.animation) { timeline in
                Canvas { context, size in
                    draw(context, size: size, milliseconds: timeline.date.timeIntervalSince(start) * 1000 - confetti.delay)
                }
            }
        } else {
            Color.clear
        }
    }

    /// `trigger` をキーを並べた JSON の文字列にしたもの（Compose の `canonicalJson` と同じ）。
    private var triggerKey: String { confetti.trigger.canonicalJSON }

    /// `trigger` はコードポイントの並びで比べる（Swift の文字列の `==` は NFC と NFD を同じとみなすので使わない。Compose と同じ）。
    private func playIfNew(_ key: String) {
        if let playedTrigger, playedTrigger.unicodeScalars.elementsEqual(key.unicodeScalars) { return }
        playedTrigger = key
        finished = false
        start = Date()
    }

    /// 片ごとに、中心へ動かして回し、縦を縮めて（裏返る見かけ）塗る。回す向き・縮める順は Compose と同じ。
    private func draw(_ context: GraphicsContext, size: CGSize, milliseconds: Double) {
        for piece in confetti.pieces(atMilliseconds: milliseconds, width: Double(size.width), height: Double(size.height)) {
            var c = context
            c.translateBy(x: piece.x, y: piece.y)
            c.rotate(by: .radians(piece.rotation))
            c.scaleBy(x: 1, y: piece.squash)
            let rect = CGRect(x: -piece.width / 2, y: -piece.height / 2, width: piece.width, height: piece.height)
            c.fill(piece.shape == .circle ? Path(ellipseIn: rect) : Path(rect), with: .color(piece.color.swiftUI))
        }
    }
}

#endif
