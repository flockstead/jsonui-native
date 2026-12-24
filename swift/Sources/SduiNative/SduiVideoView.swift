#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// `image`・`video` の枠（仕様 13 節）。大きさは JSON だけで決め（``SduiImageFrame``。決まらない向きは 0）、
/// 中身の大きさでは広げない。枠の外は切り抜く。
struct SduiMediaFrame<Content: View>: View {
    let frame: SduiImageFrame
    @ViewBuilder let content: () -> Content

    var body: some View {
        content()
            // min を 0 にして、中身の大きさで枠を広げない（提案された大きさをそのまま取る）。
            .frame(
                minWidth: 0, maxWidth: frame.zeroWidth ? 0 : .infinity,
                minHeight: 0, maxHeight: frame.zeroHeight ? 0 : .infinity
            )
            .clipped()
    }
}

/// アプリの動画のプロバイダに渡す、1 本の `video` の今の様子と、知らせる先（仕様 13 節）。
///
/// ``shouldPlay`` が真の間だけ再生し、偽なら一時停止する（どれを再生するかはライブラリが画面ごとに決める）。
/// 利用者が再生の操作で再生・一時停止したら ``userDidPlay``・``userDidPause``、最後まで再生したら（`loop` でないとき）``didEnd``、
/// 取得・再生に失敗したら ``didFail`` を呼ぶ（失敗は `mediaFailed` として報告し、`poster` を出し続ける。その動画は描かなくなるまで
/// 再生しない）。作るのはライブラリだけ（項目を足しても壊れないように、生成は公開しない）。
public struct SduiVideoState {
    /// 描く動画の `props`。
    public let video: SduiComponent.Video
    /// 今再生するか。
    public let shouldPlay: Bool
    /// 今読み込んでおいてよいか（偽なら読み込み（取得・デコーダの用意）を始めず、読み込んだものは手放す。画面の外の動画。
    /// ``shouldPlay`` が真なら必ず真）。
    public let shouldPrepare: Bool
    /// 利用者が再生の操作で再生した。
    public let userDidPlay: @MainActor () -> Void
    /// 利用者が再生の操作で一時停止した。
    public let userDidPause: @MainActor () -> Void
    /// 最後まで再生した（`loop` の動画は呼ばない）。
    public let didEnd: @MainActor () -> Void
    /// 取得・再生に失敗した。`message` は報告に載せる説明。
    public let didFail: @MainActor (_ message: String) -> Void

    init(
        video: SduiComponent.Video, shouldPlay: Bool, shouldPrepare: Bool = true, userDidPlay: @escaping @MainActor () -> Void = {},
        userDidPause: @escaping @MainActor () -> Void = {}, didEnd: @escaping @MainActor () -> Void = {},
        didFail: @escaping @MainActor (_ message: String) -> Void = { _ in }
    ) {
        self.video = video
        self.shouldPlay = shouldPlay
        self.shouldPrepare = shouldPrepare
        self.userDidPlay = userDidPlay
        self.userDidPause = userDidPause
        self.didEnd = didEnd
        self.didFail = didFail
    }
}

/// 画面ごとの、どの `video` を再生するかの持ち主（判定はコアの ``SduiVideoPlayback``）。``playing`` が変わると動画のビューを描き直す。
///
/// 見え方（``SduiVideoPlayback/Event/visible(id:fraction:top:leading:autoplay:)``）は動画ごとに配置のたびに届き、同じ回の中の順は
/// 決まらない。届いた順で選ぶと、同時に現れた動画のどれを再生するかが順で変わるので、同じ回の見え方はためておき、メインのキューの
/// 次の番にまとめて（``SduiVideoPlayback/Event/batch(_:)``）渡す。ほかの出来事は、ためた見え方を先に渡してから渡す。
@MainActor
final class SduiVideoCoordinator: ObservableObject {
    @Published private(set) var playing: String?
    /// 読み込んでおいてよい動画の id（コアの ``SduiVideoPlayback/prepared``）。
    @Published private(set) var prepared: [String] = []
    private var playback = SduiVideoPlayback().next(.active(false))
    private var shown = false
    private var foreground = true
    private var overlaid = false
    /// この回に届いた見え方（同じ動画は最後のものだけ。コマの途中の揺れは拾わない）。並び順に意味は無い（まとめの中の見え方は
    /// 選ぶ順に効かない。こちらは消して末尾に足し、Kotlin は最初の位置のまま値を替える）。
    private var pending: [(id: String, event: SduiVideoPlayback.Event)] = []

    func send(_ event: SduiVideoPlayback.Event) {
        if case let .visible(id, _, _, _, _) = event {
            if pending.isEmpty {
                // SwiftUI は 1 回の更新（配置）の中の onAppear・onGeometryChange を同じメインのキューの番の中で呼ぶので、同時に現れた動画の
                // 見え方は次の番より前にそろう。先に flush した後の番は、ためた物が無ければ何もしない（取り消さない）。
                DispatchQueue.main.async { [weak self] in
                    MainActor.assumeIsolated { self?.flush() }
                }
            }
            pending.removeAll { Self.same($0.id, id) }
            pending.append((id, event))
            return
        }
        flush()
        apply(event)
    }

    /// ためた見え方をまとめて渡す。
    private func flush() {
        guard !pending.isEmpty else { return }
        let batch = SduiVideoPlayback.Event.batch(pending.map(\.event))
        pending = []
        apply(batch)
    }

    private func apply(_ event: SduiVideoPlayback.Event) {
        playback = playback.next(event)
        let next = playback.playing
        // 同じなら書かない（見え方はスクロールのたびに届くので、そのたびに描き直さない）。
        if !Self.same(next, playing) { playing = next }
        let ready = playback.prepared
        if !ready.elementsEqual(prepared, by: { Self.same($0, $1) }) { prepared = ready }
    }

    /// 画面が出た・隠れた（push した画面の下・別のタブ）。
    func setShown(_ shown: Bool) {
        self.shown = shown
        sendActive()
    }

    /// アプリが前面にいるか。
    func setForeground(_ foreground: Bool) {
        self.foreground = foreground
        sendActive()
    }

    /// 上にシート（`presentation: "modal"`・`"sheet"`）の画面が乗っているか。下の画面は出たままなので `onDisappear` は来ない。
    func setOverlaid(_ overlaid: Bool) {
        self.overlaid = overlaid
        sendActive()
    }

    private func sendActive() {
        send(.active(shown && foreground && !overlaid))
    }

    func isPlaying(_ id: String) -> Bool { Self.same(playing, id) }

    func isPrepared(_ id: String) -> Bool { prepared.contains { Self.same($0, id) } }

    /// `id` はコードポイントの並びで比べる（`String` の `==` は正規等価で比べるため。コアと同じ）。
    private static func same(_ a: String?, _ b: String?) -> Bool {
        switch (a, b) {
        case (nil, nil): true
        case let (a?, b?): a.unicodeScalars.elementsEqual(b.unicodeScalars)
        default: false
        }
    }
}

/// 上にシートの画面が乗っているかを、画面の動画に知らせる（仕様 13 節）。変わったときに画面の body を走らせないよう、読むのをここに閉じ込める。
struct SduiVideoOverlay: ViewModifier {
    let videos: SduiVideoCoordinator
    @Environment(\.sduiScreenOverlaid) private var overlaid

    func body(content: Content) -> some View {
        content
            .onAppear { videos.setOverlaid(overlaid) }
            .onChange(of: overlaid) { videos.setOverlaid($0) }
    }
}

/// `video`（仕様 13 節）。`poster` を `contentMode` で出し（無ければ黒）、その上にアプリの動画のプロバイダのビューを重ねる。
/// プロバイダが無い・スクショのテスト（動きを止めた撮影）では、`poster` だけを出す。
/// 見えている割合（枠のうち窓に見えている面積の割合）を画面の ``SduiVideoCoordinator`` に知らせ、再生する 1 本を決めてもらう。
struct SduiVideoView: View {
    let video: SduiComponent.Video
    /// 画面の中で一意な名前（ノードの場所と項目のキー）。
    let id: String
    /// 失敗を報告する場所（`props.url`）。
    let urlLocation: String
    let imageProvider: SduiImageProvider?
    let report: SduiIssueReporter?
    @ObservedObject var videos: SduiVideoCoordinator
    @Environment(\.sduiVideoProvider) private var provider
    @Environment(\.layoutDirection) private var layoutDirection
    /// 最後に測った窓の中の枠。消えて出直したとき（push して戻る・タブを戻すなど）に、枠が前と同じで
    /// `onGeometryChange` が呼ばれなくても、見え方を送り直す（消えたときに `.removed` で項目が消えるため）。
    @State private var lastFrame: CGRect?

    var body: some View {
        ZStack {
            Color.black
            if let url = video.poster {
                let image = SduiComponent.Image(url: url, contentMode: video.contentMode)
                if let imageProvider {
                    imageProvider(image)
                } else {
                    SduiImagePlaceholder(image: image)
                }
            }
            if let provider, playerShown {
                provider(state)
                    .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { frame in
                        lastFrame = frame
                        visible(frame)
                    }
                    .onAppear { if let lastFrame { visible(lastFrame) } }
                    .onDisappear { videos.send(.removed(id: id)) }
            }
        }
        // プレーヤーを重ねるときは、その再生の操作を読めるように子を残す。重ねないときは 1 つの要素にして `alt` を読む。
        .accessibilityElement(children: playerShown ? .contain : .ignore)
        .accessibilityLabel(SwiftUI.Text(verbatim: video.alt ?? ""))
        .accessibilityHidden(video.alt == nil && !playerShown)
    }

    /// プロバイダのビューを重ねるか（プロバイダがあり、`url` があり、スクショのテストでない）。
    private var playerShown: Bool {
        provider != nil && video.url != nil && !SduiMotion.pausedForScreenshots
    }

    private var state: SduiVideoState {
        let id = id, videos = videos, report = report, location = urlLocation
        return SduiVideoState(
            video: video,
            shouldPlay: videos.isPlaying(id),
            shouldPrepare: videos.isPrepared(id),
            userDidPlay: { videos.send(.play(id: id)) },
            userDidPause: { videos.send(.pause(id: id)) },
            didEnd: { videos.send(.ended(id: id)) },
            didFail: { message in
                report?(SduiIssue(.mediaFailed, at: location, message))
                videos.send(.failed(id: id))
            }
        )
    }

    /// 枠（窓の座標）から、窓に見えている割合を知らせる（計算はコア）。窓が取れなければ枠を窓とみなす（全部見えている）。
    private func visible(_ frame: CGRect) {
        let window = SduiWindowBounds.current() ?? frame
        videos.send(SduiVideoPlayback.visible(
            id: id, frame: Self.rect(frame), window: Self.rect(window),
            rightToLeft: layoutDirection == .rightToLeft, autoplay: video.autoplay
        ))
    }

    private static func rect(_ r: CGRect) -> SduiVideoPlayback.Rect {
        SduiVideoPlayback.Rect(x: Double(r.minX), y: Double(r.minY), width: Double(r.width), height: Double(r.height))
    }
}

#endif
