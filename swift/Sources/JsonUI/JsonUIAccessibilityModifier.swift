#if canImport(SwiftUI)
import SwiftUI
import JsonUICore

extension View {
    /// 読み上げの指定（`JsonUIAccessibility.applied(toType:)` の結果）を写す（仕様 12.1 節）。
    /// 何を掛けるかはコアが決めるので、ここは SwiftUI のモディファイアに置き換えるだけ。
    func jsonUIAccessibility(_ accessibility: JsonUIAccessibility, isButton: Bool, isImage: Bool) -> some View {
        modifier(JsonUIAccessibilityModifier(accessibility: accessibility, isButton: isButton, isImage: isImage))
    }
}

struct JsonUIAccessibilityModifier: ViewModifier {
    let accessibility: JsonUIAccessibility
    /// `button`・`progress` は元から 1 つの要素なので、まとめ直さずにラベルだけを差し替える（押す操作・進み具合の値を残す）。
    let isButton: Bool
    /// ラベルで子孫をまとめ直すと画像の役割が消えるので、`image` には付け直す。
    let isImage: Bool

    /// 分岐は `JsonUIAccessibilityPlan` が決める（Linux でテストする）。ここは置き換えるだけ。
    @ViewBuilder
    func body(content: Content) -> some View {
        let plan = JsonUIAccessibilityPlan(accessibility, isButton: isButton, isImage: isImage)
        switch plan.element {
        case .unchanged:
            content
        case .hidden:
            content.accessibilityHidden(true)
        case .keep, .replace, .combine:
            grouped(content, plan.element)
                .modifier(Hint(hint: plan.hint))
                .accessibilityAddTraits(Self.traits(plan))
        }
    }

    /// 子孫と合わせて 1 つの要素にする。ラベルがあれば子孫の文字の代わりに読む。
    @ViewBuilder
    private func grouped(_ content: Content, _ element: JsonUIAccessibilityPlan.Element) -> some View {
        switch element {
        case let .keep(label?):
            content.accessibilityLabel(SwiftUI.Text(verbatim: label))
        case let .replace(label):
            content.accessibilityElement(children: .ignore).accessibilityLabel(SwiftUI.Text(verbatim: label))
        case .combine:
            content.accessibilityElement(children: .combine)
        case .keep(nil), .unchanged, .hidden:
            content
        }
    }

    private static func traits(_ plan: JsonUIAccessibilityPlan) -> AccessibilityTraits {
        var traits: AccessibilityTraits = []
        if plan.isHeader { traits.formUnion(.isHeader) }
        if plan.isSelected { traits.formUnion(.isSelected) }
        if plan.isImage { traits.formUnion(.isImage) }
        return traits
    }

    private struct Hint: ViewModifier {
        let hint: String?

        @ViewBuilder
        func body(content: Content) -> some View {
            if let hint {
                content.accessibilityHint(SwiftUI.Text(verbatim: hint))
            } else {
                content
            }
        }
    }
}
#endif
