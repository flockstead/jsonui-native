#if canImport(SwiftUI)
import Foundation
import JsonUICore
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
struct JsonUISystemActionHandler: JsonUIActionHandler {
    let app: (any JsonUIActionHandler)?

    @MainActor
    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        let result = await app?.handle(action) ?? .notHandled
        guard result == .notHandled, !Task.isCancelled else { return result }
        switch action {
        case let .share(text, url):
            return JsonUISystemActions.share(text: text, url: url)
        case let .copy(text):
            return JsonUISystemActions.copy(JsonUISystemActions.string(text))
        case let .haptic(style):
            return JsonUISystemActions.haptic(style)
        case .openSettings:
            return JsonUISystemActions.openSettings()
        case .requestReview:
            return JsonUISystemActions.requestReview()
        default:
            return result
        }
    }
}

/// 画面の中の部品として描いた入れ子の `JsonUIView` のハンドラ。入れ子の画面から送った `navigate` の `onResult` は捨てて報告する
/// （結果は外の画面が受け取るので、中の画面の `state` では走らせない。仕様 1.5 節。Compose の `JsonUICurrentHandler.nested`）。
struct JsonUINestedScreenHandler: JsonUIActionHandler {
    /// 捨てたときの報告の場所（`onResult` の報告と同じ）。
    static let location = "onResult"
    /// 捨てたときの報告の文言（Kotlin と同じ）。
    static let message = "navigate from a nested JsonUIView cannot receive a result; onResult was discarded"

    let app: (any JsonUIActionHandler)?
    let report: JsonUIIssueReporter?

    @MainActor
    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        guard case let .navigate(route, params, presentation, onResult) = action, !onResult.isEmpty else {
            return await app?.handle(action) ?? .notHandled
        }
        report?(JsonUIIssue(.invalidAction, at: Self.location, Self.message))
        return await app?.handle(.navigate(route: route, params: params, presentation: presentation)) ?? .notHandled
    }
}

/// OS の共有シート・クリップボード・触覚・設定画面・レビュー依頼。
@MainActor
enum JsonUISystemActions {
    /// 値を文字列にする（`${}` の埋め込みと同じ規則。`null` は空文字。コアの `JsonUITemplate.embed` の写しで、そちらを変えたらここも直す）。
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

    static func share(text: JsonValue, url: JsonValue) -> JsonUIActionResult {
        #if canImport(UIKit) && !os(watchOS) && !os(tvOS)
        let items = shareItems(text: text, url: url)
        guard !items.isEmpty else { return .failed(JsonUIError("nothing to share")) }
        guard let presenter = topViewController() else { return .failed(JsonUIError("no window to share from")) }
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

    static func copy(_ text: String) -> JsonUIActionResult {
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

    static func haptic(_ style: JsonUIHapticStyle) -> JsonUIActionResult {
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
    static func openSettings() -> JsonUIActionResult {
        #if os(iOS)
        guard let url = URL(string: UIApplication.openSettingsURLString) else {
            return .failed(JsonUIError("the settings URL is not available"))
        }
        UIApplication.shared.open(url)
        return .handled()
        #else
        return .notHandled
        #endif
    }

    /// レビュー依頼を出す（`AppStore.requestReview(in:)`）。出すか・いつ出すかは OS が決める（年に数回まで・開発中は毎回など）ので、
    /// 頼めたら処理したことにする。前面のシーンが無ければ失敗にする。
    static func requestReview() -> JsonUIActionResult {
        #if os(iOS)
        guard let scene = foregroundScene() else { return .failed(JsonUIError("no window scene to request a review in")) }
        AppStore.requestReview(in: scene)
        return .handled()
        #else
        return .notHandled
        #endif
    }

    #if canImport(UIKit) && !os(watchOS) && !os(tvOS)
    /// 前面のシーンの鍵の窓から、いちばん上に出ている画面。
    private static func topViewController() -> UIViewController? {
        let active = foregroundScene()
        let window = active?.windows.first { $0.isKeyWindow } ?? active?.windows.first
        var top = window?.rootViewController
        while let presented = top?.presentedViewController, !presented.isBeingDismissed { top = presented }
        return top
    }

    /// 前面のシーン（無ければ、つながっている最初のシーン）。
    private static func foregroundScene() -> UIWindowScene? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
    }
    #endif
}
#endif
