#if canImport(SwiftUI)
import SwiftUI

/// 画面（`SduiView`）が、外でバーの背景を掛ける側に伝える、バーの背景の出し方（仕様 1.4 節の `barStyle`）。
///
/// SwiftUI では、画面の外（アプリ・骨格）で掛けた `toolbarBackground` の出し方が、画面の中で掛けたものより勝つ。
/// そこで外は ``SwiftUI/View/sduiNavigationBarBackground(_:)`` で掛け、画面の指定をここから読んで従う。
@MainActor
final class SduiBarBackgroundState: ObservableObject {
    /// 画面が求める出し方。`nil` は画面が決めない（`barStyle: automatic`・`navigation` の無い画面）。
    @Published private(set) var visibility: Visibility?

    /// 画面の求める出し方を書く。同じ値なら書かない（バーを描き直させない）。
    func request(_ value: Visibility?) {
        if visibility != value { visibility = value }
    }
}

private struct BarBackgroundKey: EnvironmentKey {
    static let defaultValue: SduiBarBackgroundState? = nil
}

extension EnvironmentValues {
    /// 外でバーの背景を掛ける側（``SwiftUI/View/sduiNavigationBarBackground(_:)``）が渡す入れ物。無ければ `nil`。
    var sduiBarBackground: SduiBarBackgroundState? {
        get { self[BarBackgroundKey.self] }
        set { self[BarBackgroundKey.self] = newValue }
    }
}

extension View {
    /// 画面の上のナビゲーションバーの背景の色を、画面の `navigation.barStyle`（仕様 1.4 節）に従って掛ける。
    ///
    /// `NavigationStack` の中の画面（`SduiView` を含むもの）に、`toolbarBackground(_:for:)` の代わりに付ける。
    /// 画面が `standard`・`transparent`・`scrollEdge` を書いていればその出し方にし、書いていなければ、色を決めたときは
    /// いつも出す（`color` が `nil` なら OS の既定）。SwiftUI では外で掛けた出し方が画面の中のものより勝つので、外で
    /// `toolbarBackground` の出し方を直接掛けると、画面の `barStyle` が効かない。iOS だけ（ほかでは何もしない）。
    ///
    /// - Parameter color: バーの背景の色。`nil` なら色を決めない。
    public func sduiNavigationBarBackground(_ color: Color?) -> some View {
        modifier(SduiNavigationBarBackgroundModifier(color: color))
    }
}

/// ``SwiftUI/View/sduiNavigationBarBackground(_:)`` の中身。入れ子で掛けたときは、外側の入れ物を共有する
/// （どの層も同じ画面の指定に従う）。
private struct SduiNavigationBarBackgroundModifier: ViewModifier {
    let color: Color?
    @Environment(\.sduiBarBackground) private var outer
    @StateObject private var own = SduiBarBackgroundState()

    @ViewBuilder
    func body(content: Content) -> some View {
        #if os(iOS)
        let state = outer ?? own
        Applied(content: content, color: color, state: state)
        #else
        content
        #endif
    }

    #if os(iOS)
    /// 入れ物の変化を見て掛け直す（`@ObservedObject` で読むため、別の View にする）。
    private struct Applied: View {
        let content: Content
        let color: Color?
        @ObservedObject var state: SduiBarBackgroundState

        var body: some View {
            let shown = content
                .environment(\.sduiBarBackground, state)
                .toolbarBackground(state.visibility ?? (color == nil ? .automatic : .visible), for: .navigationBar)
            // 色を決めないときは色を掛けない（透明を掛けると、画面が `standard` のときに背景が見えなくなる）。
            if let color {
                shown.toolbarBackground(color, for: .navigationBar)
            } else {
                shown
            }
        }
    }
    #endif
}
#endif
