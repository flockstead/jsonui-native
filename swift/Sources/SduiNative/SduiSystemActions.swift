#if canImport(SwiftUI)
import Foundation
import SduiNativeCore
import SwiftUI
#if canImport(StoreKit)
import StoreKit
#endif
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

/// アプリのハンドラの後ろで、`share`・`copy`・`haptic`・`openSettings`・`requestReview` を OS の標準で処理するハンドラ（仕様 1.3 節）。
///
/// アプリのハンドラを先に呼び、`notHandled`（ハンドラが無いときも）のときだけ OS の機能を使う。ほかのアクションは
/// アプリの返事をそのまま返す。OS の機能が無い環境（macOS の共有・触覚・設定画面・レビュー依頼）では `notHandled` のまま返す
/// （ランナーが報告する）。
struct SduiSystemActionHandler: SduiActionHandler {
    let app: (any SduiActionHandler)?

    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        let result = await app?.handle(action) ?? .notHandled
        guard result == .notHandled, !Task.isCancelled else { return result }
        switch action {
        case let .share(text, url):
            return await SduiSystemActions.share(text: text, url: url)
        case let .copy(text):
            return SduiSystemActions.copy(SduiSystemActions.string(text))
        case let .haptic(style):
            return SduiSystemActions.haptic(style)
        case .openSettings:
            return SduiSystemActions.openSettings()
        case .requestReview:
            return SduiSystemActions.requestReview()
        default:
            return result
        }
    }
}

/// 重ねた画面の動きが終わったかの判定（50 ミリ秒ごとに見る）。閉じ始める前も「動いていない」に見えるので、続けて 3 回止まっていたら
/// 終わったとみなす。40 回（2 秒）見ても終わらなければあきらめる。
struct SduiSettling {
    static let stillLooks = 3
    static let maxLooks = 40

    private var still = 0
    private var looks = 0

    /// 1 回見た結果を足す。終わったら真、あきらめるなら偽、まだ見続けるなら `nil`。
    mutating func look(moving: Bool) -> Bool? {
        looks += 1
        still = moving ? 0 : still + 1
        if still >= Self.stillLooks { return true }
        return looks >= Self.maxLooks ? false : nil
    }
}

/// 画面の中の部品として描いた入れ子の `SduiView` のハンドラ。入れ子の画面から送った `navigate` の `onResult` は捨てて報告する
/// （結果は外の画面が受け取るので、中の画面の `state` では走らせない。仕様 1.5 節。Compose の `SduiCurrentHandler.nested`）。
struct SduiNestedScreenHandler: SduiActionHandler {
    /// 捨てたときの報告の場所（`onResult` の報告と同じ）。
    static let location = "onResult"
    /// 捨てたときの報告の文言（Kotlin と同じ）。
    static let message = "navigate from a nested SduiView cannot receive a result; onResult was discarded"

    let app: (any SduiActionHandler)?
    let report: SduiIssueReporter?

    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        guard case let .navigate(route, params, presentation, onResult) = action, !onResult.isEmpty else {
            return await app?.handle(action) ?? .notHandled
        }
        report?(SduiIssue(.invalidAction, at: Self.location, Self.message))
        return await app?.handle(.navigate(route: route, params: params, presentation: presentation)) ?? .notHandled
    }
}

/// OS の共有シート・クリップボード・触覚・設定画面・レビュー依頼。
@MainActor
enum SduiSystemActions {
    /// 値を文字列にする（`${}` の埋め込みと同じ規則。`null` は空文字。コアの `SduiTemplate.embed` の写しで、そちらを変えたらここも直す）。
    static func string(_ value: JsonValue) -> String {
        switch value {
        case .null: ""
        case let .string(s): s
        case let .bool(b): b ? "true" : "false"
        case let .number(n): JsonNumberFormat.canonical(n)
        case .array, .object: value.canonicalJSON
        }
    }

    /// 共有シートに渡すもの。空でない `text` と、空でない `url`（URL として読めれば URL、読めなければ文字列）の順。
    static func shareItems(text: JsonValue, url: JsonValue) -> [Any] {
        var items: [Any] = []
        let t = string(text)
        if !t.isEmpty { items.append(t) }
        let u = string(url)
        if !u.isEmpty {
            if let parsed = URL(string: u), parsed.scheme != nil { items.append(parsed) } else { items.append(u) }
        }
        return items
    }

    static func share(text: JsonValue, url: JsonValue) async -> SduiActionResult {
        #if canImport(UIKit) && !os(watchOS) && !os(tvOS)
        let items = shareItems(text: text, url: url)
        guard !items.isEmpty else { return .failed(SduiError("nothing to share")) }
        shareRequests += 1
        let request = shareRequests
        // 待ちは列の取り消しに左右させない（「画面を閉じて共有する」では、待つ間に画面が消えて列が取り消される）。
        let settled = await Task { @MainActor in await settlePresentations() }.value
        // 待つ間に次の共有が来たら、新しいほうだけを出す（`concurrency: "replace"` の連打で 2 枚重ねない）。
        guard request == shareRequests else { return .handled() }
        guard settled else { return .failed(SduiError("another screen is still opening or closing")) }
        guard let presenter = topViewController() else { return .failed(SduiError("no window to share from")) }
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        // iPad では吊り下げの吹き出しになるので、出す場所を画面の中央にする（押した部品の場所は分からない）。
        if let popover = sheet.popoverPresentationController {
            popover.sourceView = presenter.view
            popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 0, height: 0)
            popover.permittedArrowDirections = []
        }
        presenter.present(sheet, animated: true)
        return .handled()
        #else
        return .notHandled
        #endif
    }

    static func copy(_ text: String) -> SduiActionResult {
        #if canImport(UIKit) && !os(watchOS) && !os(tvOS)
        UIPasteboard.general.string = text
        return .handled()
        #elseif canImport(AppKit)
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        return .handled()
        #else
        return .notHandled
        #endif
    }

    static func haptic(_ style: SduiHapticStyle) -> SduiActionResult {
        #if os(iOS)
        switch style {
        case .light: UIImpactFeedbackGenerator(style: .light).impactOccurred()
        case .medium: UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        case .success: UINotificationFeedbackGenerator().notificationOccurred(.success)
        case .warning: UINotificationFeedbackGenerator().notificationOccurred(.warning)
        case .error: UINotificationFeedbackGenerator().notificationOccurred(.error)
        }
        return .handled()
        #else
        return .notHandled
        #endif
    }

    /// このアプリの設定画面を開く（`UIApplication.openSettingsURLString`）。開くのは OS に任せ、開けたかは待たない。
    static func openSettings() -> SduiActionResult {
        #if os(iOS)
        guard let url = URL(string: UIApplication.openSettingsURLString) else {
            return .failed(SduiError("the settings URL is not available"))
        }
        UIApplication.shared.open(url)
        return .handled()
        #else
        return .notHandled
        #endif
    }

    /// レビュー依頼を出す（`AppStore.requestReview(in:)`）。出すか・いつ出すかは OS が決める（年に数回まで・開発中は毎回など）ので、
    /// 頼めたら処理したことにする。前面のシーンが無ければ失敗にする。
    static func requestReview() -> SduiActionResult {
        #if os(iOS)
        guard let scene = foregroundScene() else { return .failed(SduiError("no window scene to request a review in")) }
        AppStore.requestReview(in: scene)
        return .handled()
        #else
        return .notHandled
        #endif
    }

    #if canImport(UIKit) && !os(watchOS) && !os(tvOS)
    /// 共有シートを頼まれた回数（待つ間に次が来たかを見る）。
    private static var shareRequests = 0

    /// 重ねた画面（パネル・シート）の出入りの動きが終わるのを待つ（長くても 2 秒。終わらなければ偽）。「パネルを閉じて（`setState`）共有する」のように
    /// 閉じるのと同じ列で呼ばれると、SwiftUI はまだ閉じ始めていない。そのまま重ねると、閉じる画面に載せた共有シートが一緒に消えるか、
    /// 閉じる動きの途中なので出せない。先に少し待って、閉じ始めさせてから見る。
    private static func settlePresentations() async -> Bool {
        var settling = SduiSettling()
        while true {
            try? await Task.sleep(for: .milliseconds(50))
            if let settled = settling.look(moving: isMoving()) { return settled }
        }
    }

    /// 重ねた画面のどれかが、出る・閉じる動きの途中か。
    private static func isMoving() -> Bool {
        #if os(iOS)
        if SduiDrawerClosing.count > 0 { return true }
        #endif
        var next = keyWindow()?.rootViewController?.presentedViewController
        while let controller = next {
            if controller.isBeingPresented || controller.isBeingDismissed { return true }
            next = controller.presentedViewController
        }
        return false
    }

    /// 前面のシーンの鍵の窓から、いちばん上に出ている画面。
    private static func topViewController() -> UIViewController? {
        var top = keyWindow()?.rootViewController
        while let presented = top?.presentedViewController, !presented.isBeingDismissed { top = presented }
        return top
    }

    private static func keyWindow() -> UIWindow? {
        let windows = foregroundScene()?.windows
        return windows?.first { $0.isKeyWindow } ?? windows?.first
    }

    /// 前面のシーン（無ければ、つながっている最初のシーン）。
    private static func foregroundScene() -> UIWindowScene? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
    }
    #endif
}
#endif
