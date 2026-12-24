#if canImport(SwiftUI)
import SwiftUI
#if os(iOS)
import UIKit
#endif

/// アプリが前面にいるかを知らせる（出たとき・変わったとき）。
///
/// SwiftUI の `scenePhase` は、UIKit のアプリが `UIHostingController` で載せた画面には届かず、ずっと `.background` のまま。
/// それだけを見ると、既存のアプリに入れた画面で `env.now` が進まず、動画の自動再生も始まらない。
/// iOS では画面の載っている窓のシーンも見て、どちらかが前面なら前面とする。
struct SduiForegroundReader: ViewModifier {
    let onChange: @MainActor (Bool) -> Void
    @Environment(\.scenePhase) private var scenePhase
    /// 窓のシーンが前面にいるか（窓に載るまで・iOS のほかでは偽）。
    @State private var sceneActive = false

    func body(content: Content) -> some View {
        content
            #if os(iOS)
            .background(
                SceneActivityProbe { sceneActive = $0 }
                    .frame(width: 0, height: 0)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            )
            #endif
            .onAppear { onChange(active) }
            .onChange(of: active) { onChange($0) }
    }

    private var active: Bool { scenePhase == .active || sceneActive }
}

#if os(iOS)
/// 載っている窓のシーンが前面にいるかを知らせる、何も描かないビュー。
private struct SceneActivityProbe: UIViewRepresentable {
    let report: @MainActor (Bool) -> Void

    func makeUIView(context: Context) -> ProbeView { ProbeView() }

    func updateUIView(_ view: ProbeView, context: Context) { view.report = report }

    final class ProbeView: UIView {
        var report: (@MainActor (Bool) -> Void)?

        override init(frame: CGRect) {
            super.init(frame: frame)
            isUserInteractionEnabled = false
            // 前面を離れる知らせは、シーンの `activationState` が変わる前に届くので、値を読まずに決める。
            let center = NotificationCenter.default
            center.addObserver(self, selector: #selector(sceneActivated), name: UIScene.didActivateNotification, object: nil)
            center.addObserver(self, selector: #selector(sceneDeactivating), name: UIScene.willDeactivateNotification, object: nil)
            // シーンに分かれていないアプリでも取りこぼさないように、アプリが前面に戻ったときにも読み直す。
            center.addObserver(self, selector: #selector(readScene), name: UIApplication.didBecomeActiveNotification, object: nil)
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) { nil }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            // 描いている途中に呼ばれるので、描き終えてから知らせる（SwiftUI の状態を描画中に書かない）。
            Task { @MainActor [weak self] in
                self?.readScene()
            }
        }

        @objc private func readScene() {
            guard let scene = window?.windowScene else { return }
            report?(scene.activationState == .foregroundActive)
        }

        @objc private func sceneActivated(_ notification: Notification) {
            if isOwnScene(notification) { report?(true) }
        }

        @objc private func sceneDeactivating(_ notification: Notification) {
            if isOwnScene(notification) { report?(false) }
        }

        /// iPad で窓が 2 つあるときは、載っている窓のシーンだけを見る。
        private func isOwnScene(_ notification: Notification) -> Bool {
            guard let scene = window?.windowScene else { return false }
            return notification.object as? UIScene === scene
        }
    }
}
#endif
#endif
