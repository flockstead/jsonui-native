#if canImport(SwiftUI)
import JsonUICore
import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// 履歴を変えるときの動き（仕様 1.3 節の `navigate` の `transition`）。どの動きにするかはコアの
/// ``JsonUINavigationStack/transition(to:)`` が決め、ここは SwiftUI・UIKit への当て方だけを持つ。
///
/// - `standard`: そのまま変える（`NavigationStack` の横からの動き、シートの下からの動き）。
/// - `none`: 動きを止めた `Transaction` で変える。`NavigationStack` と `.sheet` は UIKit の画面の切り替えで動くので、
///   変えた後の描き直しが終わるまで UIKit の動きも止める。
/// - `fade`: 窓の層にクロスフェード（`CATransition` の `fade`）を付けてから、動きを止めて変える。窓の今の見た目から、変えた後の
///   見た目へ薄れて入れ替わる（バーも一緒に入れ替わる）。モーダル・シートを閉じるときは、窓の今の見た目の写しを上に重ねて
///   薄くする（閉じる UIKit の dismiss は次の回に走り、`CATransition` では拾えないため）。
///
/// OS が動かす戻る操作（左上の戻るボタン・画面の端から払う戻る・シートを下へ払う）は、ここを通らない（OS の動きのまま）。
/// UIKit の動きはアプリ全体で止まるので、切り替えと同時に閉じるキーボードも動かずに消える。窓は前面のシーンの鍵の窓
/// （iPad で窓が 2 つあるときは、前面のもの）。
@MainActor
enum JsonUINavigationMotion {
    /// クロスフェードの長さ（秒）。Compose の `fadeIn`・`fadeOut` の既定（220 ミリ秒）に近い長さ。
    static let fadeDuration: CFTimeInterval = 0.22

    /// UIKit の動きを止めておく長さ（秒）。描き直しは状態を変えた回の run loop の終わりに走るので、それより後に戻す
    /// （タイマーは次の回より前には来ない）。
    static let quietDuration: TimeInterval = 0.05

    #if canImport(UIKit) && !os(watchOS)
    /// 動きを止めている数（続けて切り替えたときは、最後の切り替えの後まで止める）と、止める前の値（アプリが自分で止めていたら戻さない）。
    private static var quietDepth = 0
    private static var restoreAnimations = true
    #endif

    /// `transition` の動きで `change` を当てる。`closesPresentation` は、`change` がモーダル・シートの画面を閉じるか。
    static func perform(_ transition: JsonUINavigationTransition, closesPresentation: Bool = false, _ change: () -> Void) {
        switch transition {
        case .standard:
            change()
        case .none, .fade:
            #if canImport(UIKit) && !os(watchOS)
            if transition == .fade, let window = keyWindow() {
                if closesPresentation {
                    coverWithFadingSnapshot(window)
                } else {
                    let fade = CATransition()
                    fade.type = .fade
                    fade.duration = fadeDuration
                    fade.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
                    window.layer.add(fade, forKey: "io.github.flockstead.jsonui.navigation.fade")
                }
            }
            if quietDepth == 0 { restoreAnimations = UIView.areAnimationsEnabled }
            quietDepth += 1
            UIView.setAnimationsEnabled(false)
            DispatchQueue.main.asyncAfter(deadline: .now() + quietDuration) {
                quietDepth -= 1
                if quietDepth == 0 { UIView.setAnimationsEnabled(restoreAnimations) }
            }
            #endif
            var quiet = Transaction()
            quiet.disablesAnimations = true
            withTransaction(quiet, change)
        }
    }

    #if canImport(UIKit) && !os(watchOS)
    /// 窓の今の見た目の写しを上に重ね、``fadeDuration`` で薄くして外す。モーダル・シートを閉じる UIKit の dismiss は次の回の
    /// 描き直しで走るので、窓の層の `CATransition` では変化を拾えず 1 コマで消える（#1559）。写しなら、いつ変わっても前の
    /// 見た目から薄れて入れ替わる。写しは押す操作を受けない（下の画面に届く）。開くときは使わない（出てくるシートが写しの
    /// 上に重なり、薄れずに出るため）。
    private static func coverWithFadingSnapshot(_ window: UIWindow) {
        guard let snapshot = window.snapshotView(afterScreenUpdates: false) else { return }
        snapshot.frame = window.bounds
        snapshot.isUserInteractionEnabled = false
        window.addSubview(snapshot)
        let fade = CABasicAnimation(keyPath: "opacity")
        fade.fromValue = 1
        fade.toValue = 0
        fade.duration = fadeDuration
        fade.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
        snapshot.layer.opacity = 0
        CATransaction.begin()
        CATransaction.setCompletionBlock { snapshot.removeFromSuperview() }
        snapshot.layer.add(fade, forKey: "io.github.flockstead.jsonui.navigation.fade")
        CATransaction.commit()
    }

    /// 前面のシーンの鍵の窓（無ければ、つながっている最初のシーンの最初の窓）。
    private static func keyWindow() -> UIWindow? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
        return scene?.windows.first { $0.isKeyWindow } ?? scene?.windows.first
    }
    #endif
}
#endif
