#if canImport(SwiftUI) && canImport(AVKit) && os(iOS)
import AVKit
import JsonUICore
import SwiftUI
import UIKit

/// AVFoundation（`AVPlayerViewController`）で `video` を再生する、同梱の動画のプロバイダのビュー（仕様 13 節）。
///
/// 動画の取得は AVFoundation が URL から行う（アプリが `jsonUIVideoProvider` で選んだときだけ使う。ライブラリの既定では取得しない）。
/// 受けるのは `http` / `https` の URL だけ（ほかは失敗として知らせる）。認証のヘッダ・キャッシュなど取得の仕方を変えるときは、
/// `asset` で URL から `AVURLAsset` を作る関数を渡す（例: `AVURLAsset(url: url, options: [...])`）。
/// 再生の操作は OS の標準（`controls`）。最初のコマを描けるまでは透明で、下の `poster` が見える。音は `muted` に従う
/// （音声のセッションはアプリのものなので触らない。ほかのアプリの音と混ぜるかは、アプリが `AVAudioSession` で決める）。
/// `shouldPrepare` が偽の間（画面の外）は読み込まず、読み込んだものは手放す（`poster` が見える）。
/// iOS だけ（macOS ではアプリのプロバイダを渡す）。
///
/// ```swift
/// .jsonUIVideoProvider { state in AnyView(JsonUIAVPlayerVideo(state: state)) }
/// ```
public struct JsonUIAVPlayerVideo: View {
    private let state: JsonUIVideoState
    @StateObject private var model: JsonUIAVPlayerModel

    /// - Parameter asset: URL から再生する `AVURLAsset` を作る（最初に描いたときのものを使う）。`nil` なら `AVURLAsset(url:)`。
    public init(state: JsonUIVideoState, asset: (@MainActor (URL) -> AVURLAsset)? = nil) {
        self.state = state
        _model = StateObject(wrappedValue: JsonUIAVPlayerModel(asset: asset))
    }

    public var body: some View {
        JsonUIAVPlayerController(model: model, controls: state.video.controls, contentMode: state.video.contentMode)
            .opacity(model.showsVideo ? 1 : 0)
            .onAppear { model.update(state) }
            // 受け取った新しい値で従う（閉包が捕まえた `state` は 1 つ前の描画のもので、めくりの後のように描き直しが続かないと
            // 古い `shouldPlay` のまま止まる。#1628）。
            .onChange(of: Key(video: state.video, shouldPlay: state.shouldPlay, shouldPrepare: state.shouldPrepare)) { key in
                model.update(key.state(calling: state))
            }
            .onDisappear { model.disappear() }
    }

    private struct Key: Equatable {
        let video: JsonUIComponent.Video
        let shouldPlay: Bool
        let shouldPrepare: Bool

        /// この値の状態（知らせる先は `base` のもの。同じ動画なら描画が変わっても同じ所へ知らせる）。
        func state(calling base: JsonUIVideoState) -> JsonUIVideoState {
            JsonUIVideoState(
                video: video, shouldPlay: shouldPlay, shouldPrepare: shouldPrepare, userDidPlay: base.userDidPlay,
                userDidPause: base.userDidPause, didEnd: base.didEnd, didFail: base.didFail
            )
        }
    }
}

/// 1 本の動画の `AVPlayer` と、利用者の操作・終わり・失敗の見分け。
@MainActor
final class JsonUIAVPlayerModel: ObservableObject {
    let player = AVPlayer()
    /// 最初のコマを描けるようになったか（それまでは透明にして `poster` を見せる）。
    @Published private(set) var showsVideo = false
    private var state: JsonUIVideoState?
    private var url: String?
    /// 今の `url` を読み込んだか（偽なら画面の外で、項目を外してある）。
    private var loaded = false
    /// ライブラリが決めた「再生する・しない」の、最後に従った値。これと違う向きに `rate` が変われば利用者の操作。
    private var intended = false
    private var failed = false
    /// 最後に設定した `muted`（変わったときだけ設定し、利用者が標準の操作で出した音を勝手に消さない）。
    private var appliedMuted: Bool?
    /// 音声の中断（着信など）の間か。この間に止まっても利用者の一時停止とはみなさない。
    private var interrupted = false
    /// `rate` が 0 になってから、利用者の一時停止と決めるまでの見直し。
    private var pendingPause: Task<Void, Never>?
    private let asset: (@MainActor (URL) -> AVURLAsset)?
    private let observers = Observers()

    init(asset: (@MainActor (URL) -> AVURLAsset)? = nil) {
        self.asset = asset
        // 音声の切り替え（AirPlay・ロック画面の操作）にアプリの外から触られないようにする。
        player.allowsExternalPlayback = false
        player.actionAtItemEnd = .pause
        // KVO はプロパティを変えたスレッドで届くので、@Sendable にして MainActor の隔離から外し、主スレッドへ移ってから見る。
        observers.rate = player.observe(\.rate, options: [.new]) { @Sendable [weak self] _, _ in
            Task { @MainActor in self?.rateChanged() }
        }
        observers.interruption = NotificationToken(name: AVAudioSession.interruptionNotification, object: nil) { [weak self] note in
            let type = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init(rawValue:))
            let options = (note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt).map(AVAudioSession.InterruptionOptions.init(rawValue:))
            let began = type == .began
            let resume = options?.contains(.shouldResume) ?? false
            Task { @MainActor in self?.interruption(began: began, resume: resume) }
        }
    }

    func update(_ state: JsonUIVideoState) {
        self.state = state
        let video = state.video
        if !state.shouldPrepare {
            if loaded { unload() }
            url = video.url
        } else if video.url != url || !loaded {
            load(video.url)
        }
        if appliedMuted != video.muted {
            appliedMuted = video.muted
            player.isMuted = video.muted
        }
        guard !failed, state.shouldPlay != intended else { return }
        intended = state.shouldPlay
        if intended {
            // 終わった所から再生し直すときは初めに戻す。
            if atEnd { player.seek(to: .zero) }
            player.play()
        } else {
            player.pause()
        }
    }

    func disappear() {
        pendingPause?.cancel()
        pendingPause = nil
        intended = false
        player.pause()
    }

    func readyForDisplay() {
        showsVideo = true
    }

    /// 画面の外: 項目を外して、取得・デコーダを手放す（`poster` を見せる）。
    private func unload() {
        loaded = false
        failed = false
        showsVideo = false
        intended = false
        pendingPause?.cancel()
        pendingPause = nil
        player.pause()
        observers.status = nil
        observers.end = nil
        player.replaceCurrentItem(with: nil)
    }

    private func load(_ string: String?) {
        url = string
        loaded = true
        failed = false
        showsVideo = false
        intended = false
        player.pause()
        observers.status = nil
        observers.end = nil
        guard let string else {
            player.replaceCurrentItem(with: nil)
            return
        }
        guard let url = URL(string: string), let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else {
            player.replaceCurrentItem(with: nil)
            fail("not an http(s) URL: \(string)")
            return
        }
        let item = AVPlayerItem(asset: asset?(url) ?? AVURLAsset(url: url))
        observers.status = item.observe(\.status, options: [.new]) { @Sendable [weak self] item, _ in
            guard item.status == .failed else { return }
            let message = item.error?.localizedDescription ?? "the video could not be played"
            Task { @MainActor in self?.fail(message) }
        }
        observers.end = NotificationToken(name: AVPlayerItem.didPlayToEndTimeNotification, object: item) { [weak self] in
            Task { @MainActor in self?.ended() }
        }
        player.replaceCurrentItem(with: item)
    }

    private var atEnd: Bool {
        guard let item = player.currentItem, item.duration.isNumeric else { return false }
        return item.currentTime().seconds >= item.duration.seconds - 0.05
    }

    private func ended() {
        guard let state else { return }
        if state.video.loop {
            player.seek(to: .zero)
            if intended { player.play() }
            return
        }
        intended = false
        state.didEnd()
    }

    /// 今の `rate` で見る（知らせが遅れて届いても、その間にライブラリが変えた向きを利用者の操作と取り違えない）。
    private func rateChanged() {
        guard let state, !failed else { return }
        if player.rate != 0 {
            pendingPause?.cancel()
            pendingPause = nil
            if !intended {
                intended = true
                state.userDidPlay()
            }
        } else if intended, !atEnd {
            // 止まったのが利用者の一時停止かは少し待って見直す（シークバーを動かす間の一瞬の 0、OS が止めた・裏に回る途中を除く）。
            // 最後まで再生して止まったのは終わり（ended が知らせる）。
            pendingPause?.cancel()
            pendingPause = Task { @MainActor [weak self] in
                // 待つ間に取り消されたら（また再生した・消えた）、見直さない。
                try? await Task.sleep(nanoseconds: 400_000_000)
                guard !Task.isCancelled else { return }
                self?.confirmPause()
            }
        }
    }

    private func confirmPause() {
        pendingPause = nil
        guard let state, !failed, intended, player.rate == 0, !atEnd, !interrupted,
              UIApplication.shared.applicationState == .active else { return }
        intended = false
        state.userDidPause()
    }

    /// 音声の中断（着信など）。終わって OS が再開してよいと言えば、ライブラリが再生すると決めていた動画を再生し直す。
    private func interruption(began: Bool, resume: Bool) {
        interrupted = began
        if !began, resume, intended, !failed { player.play() }
    }

    private func fail(_ message: String) {
        guard !failed else { return }
        pendingPause?.cancel()
        pendingPause = nil
        failed = true
        showsVideo = false
        intended = false
        player.pause()
        state?.didFail(message)
    }

    /// 監視を持ち、自分が消えるときに外す（`deinit` で MainActor の値に触らないため、別の箱にする）。
    private final class Observers: @unchecked Sendable {
        var rate: NSKeyValueObservation?
        var status: NSKeyValueObservation?
        var end: NotificationToken?
        var interruption: NotificationToken?
    }
}

/// 通知の監視。消えるときに外す。
private final class NotificationToken: @unchecked Sendable {
    private let token: NSObjectProtocol

    init(name: Notification.Name, object: AnyObject?, _ handler: @escaping @Sendable () -> Void) {
        token = NotificationCenter.default.addObserver(forName: name, object: object, queue: .main) { _ in handler() }
    }

    /// 通知の中身を読む形。`handler` は主スレッドで呼ばれる。
    init(name: Notification.Name, object: AnyObject?, _ handler: @escaping @Sendable (Notification) -> Void) {
        token = NotificationCenter.default.addObserver(forName: name, object: object, queue: .main) { note in handler(note) }
    }

    deinit {
        NotificationCenter.default.removeObserver(token)
    }
}

/// `AVPlayerViewController` を置く。背景は透明にして、最初のコマを描けたらモデルに知らせる。
private struct JsonUIAVPlayerController: UIViewControllerRepresentable {
    let model: JsonUIAVPlayerModel
    let controls: Bool
    let contentMode: JsonUIContentMode

    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let controller = AVPlayerViewController()
        controller.player = model.player
        controller.view.backgroundColor = .clear
        // ロック画面・コントロールセンターの「再生中」はアプリのものなので、ここからは出さない。
        controller.updatesNowPlayingInfoCenter = false
        controller.allowsPictureInPicturePlayback = false
        // 変わった値は知らせの中身で見る（ここは MainActor の外なので、コントローラのプロパティは読まない）。
        context.coordinator.ready = controller.observe(\.isReadyForDisplay, options: [.initial, .new]) { @Sendable [weak model] _, change in
            let ready = change.newValue ?? false
            Task { @MainActor in if ready { model?.readyForDisplay() } }
        }
        return controller
    }

    func updateUIViewController(_ controller: AVPlayerViewController, context: Context) {
        controller.showsPlaybackControls = controls
        controller.videoGravity = contentMode == .fill ? .resizeAspectFill : .resizeAspect
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator {
        var ready: NSKeyValueObservation?
    }
}

#endif
