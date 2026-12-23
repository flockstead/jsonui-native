import JsonUICore

/// 読み上げの指定を SwiftUI のどのモディファイアに置き換えるか（#109）。
///
/// `JsonUIAccessibilityModifier` の分岐をここに出し、SwiftUI の無い Linux でもテストできるようにする。
/// 受け取るのは `JsonUIAccessibility.applied(toType:)` の結果（どれを使うかはコアが決める）。
struct JsonUIAccessibilityPlan: Equatable {
    /// 要素のまとめ方。
    enum Element: Equatable {
        /// 何も掛けない。
        case unchanged
        /// 読み上げから外す（ほかは掛けない）。
        case hidden
        /// 要素をまとめ直さない。ラベルがあれば差し替える（`button` の押す操作を残す）。
        case keep(label: String?)
        /// 子孫を読まず、このラベルの 1 つの要素にする。
        case replace(label: String)
        /// 子孫の読み上げを合わせて 1 つの要素にする（見出し・選択中だけのとき）。
        case combine
    }

    var element: Element
    /// 読み上げのヒント（`hidden`・`unchanged` では `nil`）。
    var hint: String?
    /// 見出しの役割を足す。
    var isHeader: Bool
    /// 選択中の印を足す。
    var isSelected: Bool
    /// 画像の役割を足す（ラベルでまとめ直すと消えるので、`image` に付け直す）。
    var isImage: Bool

    init(element: Element, hint: String? = nil, isHeader: Bool = false, isSelected: Bool = false, isImage: Bool = false) {
        self.element = element
        self.hint = hint
        self.isHeader = isHeader
        self.isSelected = isSelected
        self.isImage = isImage
    }

    /// - Parameters:
    ///   - isButton: `button`・`progress` のノード（元から 1 つの要素なので、まとめ直さない）。
    ///   - isImage: `image` のノード。
    init(_ accessibility: JsonUIAccessibility, isButton: Bool, isImage: Bool) {
        if accessibility.hidden == true {
            self.init(element: .hidden)
            return
        }
        if accessibility.isEmpty {
            self.init(element: .unchanged)
            return
        }
        let element: Element
        if isButton {
            element = .keep(label: accessibility.label)
        } else if let label = accessibility.label {
            element = .replace(label: label)
        } else {
            element = .combine
        }
        self.init(
            element: element,
            hint: accessibility.hint,
            isHeader: accessibility.heading == true,
            isSelected: accessibility.selected == true,
            isImage: isImage && accessibility.label != nil
        )
    }
}
