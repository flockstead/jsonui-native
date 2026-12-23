import JsonUI
import UIKit

/// `alert` アクションを iOS の標準のアラート（`UIAlertController`）で出し、選ばれたボタンの番号（0 から）を返す
/// （仕様 1.3 節の `alert`。Android のサンプルの `showAlert` と同じ）。ボタンが無ければ「OK」だけを出し、押しても `null`
/// （選んだボタンは無い）。`style` が `actionSheet` なら、下から出る選択肢（`.actionSheet`）で出す（iPad では画面の中央の吹き出し）。
/// 出す画面が見つからなければ失敗にする。
@MainActor
func showAlert(
    title: JsonValue, message: JsonValue, buttons: [JsonUIAlertButton], style: JsonUIAlertStyle = .alert
) async -> JsonUIActionResult {
    guard let presenter = topViewController() else { return .failed(JsonUIError("no screen to present the alert")) }
    let text = alertLabel(message)
    let heading = alertLabel(title)
    let controller = UIAlertController(
        title: heading.isEmpty ? nil : heading, message: text.isEmpty ? nil : text,
        preferredStyle: style == .actionSheet ? .actionSheet : .alert
    )
    if let popover = controller.popoverPresentationController {
        // iPad の選択肢は吹き出しで出すので、出す場所が要る（無いと落ちる）。押した部品は渡されないので、画面の中央から出す。
        popover.sourceView = presenter.view
        popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 0, height: 0)
        popover.permittedArrowDirections = []
    }
    return await withCheckedContinuation { continuation in
        if buttons.isEmpty {
            controller.addAction(UIAlertAction(title: "OK", style: .default) { _ in continuation.resume(returning: .handled(.null)) })
        }
        for (index, button) in buttons.enumerated() {
            let style: UIAlertAction.Style = switch button.role {
            case .default: .default
            case .cancel: .cancel
            case .destructive: .destructive
            }
            controller.addAction(UIAlertAction(title: alertLabel(button.label), style: style) { _ in
                continuation.resume(returning: .handled(.number(Double(index))))
            })
        }
        presenter.present(controller, animated: true)
    }
}

/// いちばん上に出ている画面（シート・全画面の上に出すため、出ている画面をたどる）。
@MainActor
private func topViewController() -> UIViewController? {
    let window = UIApplication.shared.connectedScenes
        .compactMap { $0 as? UIWindowScene }
        .flatMap(\.windows)
        .first(where: \.isKeyWindow)
    var top = window?.rootViewController
    while let presented = top?.presentedViewController, !presented.isBeingDismissed {
        top = presented
    }
    return top
}

/// 評価した値を表示する文字列にする（文字列はそのまま、`null` は空、ほかは JSON の表記。サンプルなので簡略）。
private func alertLabel(_ value: JsonValue) -> String {
    switch value {
    case let .string(text): text
    case .null: ""
    default: value.canonicalJSON
    }
}
