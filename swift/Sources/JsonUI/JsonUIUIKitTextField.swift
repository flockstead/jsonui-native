#if canImport(SwiftUI) && os(iOS)
import JsonUICore
import SwiftUI
import UIKit

/// iOS の `textField` の欄（仕様 13.1 節）。変換中（IME の未確定の文字。`markedTextRange`）を見るために `UITextField` を包む。
///
/// SwiftUI の `TextField` は変換中の文字も結んだ値に入れ、変換中かを教えない。そのため上限の近くで変換中の文字を
/// 受け付けずに表示を戻すと、変換そのものが壊れる（#60）。ここでは、受け付けるかをコアの `TextField.accept` に
/// 変換中かを渡して決め、変換中は表示を戻さない。確定したとき（文字が変わらない確定を含む）に確かめ直す。
struct JsonUIUIKitTextField: UIViewRepresentable {
    let field: JsonUIComponent.TextField
    /// 今の表示（`bind` の値から作ったもの）。外から変わったら表示を合わせる。
    let current: String
    /// 入力を確かめるときの今の値。描き直しを待たずに Store から読み直す。
    let latest: () -> String
    let textStyle: JsonUITextStyle
    /// `focus` アクションのために載せる先（画面の外で描くときは `nil`）。
    let focus: JsonUIFocusSlot?
    /// 受け付けた入力を Store に書き、`onChange` を実行する。
    let commit: (String) -> Void
    let submit: () -> Void
    /// フォーカスが外れたときに `onBlur` を実行する（確定キーで外れたときは `submit` の後）。
    let blur: () -> Void
    let origin: JsonUIInputOrigin

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> UITextField {
        let view = UITextField()
        view.delegate = context.coordinator
        view.addTarget(context.coordinator, action: #selector(Coordinator.editingChanged(_:)), for: .editingChanged)
        // 横は親の幅いっぱいに広がる（SwiftUI の TextField と同じ）。
        view.setContentHuggingPriority(.defaultLow, for: .horizontal)
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.borderStyle = .none
        view.text = current
        return view
    }

    func updateUIView(_ view: UITextField, context: Context) {
        context.coordinator.parent = self
        context.coordinator.focus.update(
            focus, view: view, enabled: context.environment.isEnabled && !field.disabled && field.bind != nil
        )
        configure(view, environment: context.environment)
        // 外から値が変わったときだけ表示を合わせる（描き直しのたびに合わせると、打った直後の文字を古い値で消しうる）。
        // 変換中は合わせない（変換を壊さない。確定したときに確かめ直す）。
        let coordinator = context.coordinator
        if !coordinator.lastCurrent.unicodeScalars.elementsEqual(current.unicodeScalars) {
            coordinator.lastCurrent = current
            let now = latest()
            // 変換中は、ほかのアクションが書いた値（送信で欄を空にしたなど）だけ合わせ、変換を終える。この欄の onChange が
            // 書き換えたときは合わせない（打っている文字が勝つ）。
            let composing = view.markedTextRange != nil
            let outside = composing && origin.outside(since: coordinator.mark)
            if JsonUIComponent.TextField.syncsDisplay(shown: view.text ?? "", value: now, composing: composing, outside: outside) {
                view.text = now
            }
        }
    }

    static func dismantleUIView(_ view: UITextField, coordinator: Coordinator) {
        // 入力中のまま画面から外れたとき、窓に付けたタップの認識を残さない。
        coordinator.removeOutsideTap()
        coordinator.focus.remove()
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UITextField, context: Context) -> CGSize? {
        let fitting = uiView.intrinsicContentSize
        let width = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? fitting.width
        return CGSize(width: width, height: fitting.height)
    }

    /// 指定を UITextField に写す。値が変わったときだけ代入する（変換中に `font` などを入れ直すと、未確定の文字が解除されうる）。
    private func configure(_ view: UITextField, environment: EnvironmentValues) {
        Self.assign(Optional(field.placeholder), to: view, \.placeholder)
        Self.assign(field.secure, to: view, \.isSecureTextEntry)
        Self.assign(field.keyboard.uiKit, to: view, \.keyboardType)
        Self.assign(field.contentType?.uiKit, to: view, \.textContentType)
        Self.assign(field.capitalization.uiKit, to: view, \.autocapitalizationType)
        Self.assign(field.autocorrects ? UITextAutocorrectionType.default : UITextAutocorrectionType.no, to: view, \.autocorrectionType)
        Self.assignReturnKey(field.submitLabel?.uiKit ?? .done, to: view, \.returnKeyType)
        Self.assign(environment.isEnabled && !field.disabled && field.bind != nil, to: view, \.isEnabled)
        Self.assign(Optional(Self.font(textStyle, environment)), to: view, \.font)
        Self.assign(Optional(Self.color(textStyle)), to: view, \.textColor)
        Self.assign(Self.alignment(textStyle, environment), to: view, \.textAlignment)
    }

    static func assign<Root: AnyObject, Value: Equatable>(
        _ value: Value, to view: Root, _ keyPath: ReferenceWritableKeyPath<Root, Value>
    ) {
        if view[keyPath: keyPath] != value { view[keyPath: keyPath] = value }
    }

    /// 確定キーの種類を変える。入力中に変えたときはキーボードを読み直す（読み直さないと前のキーのまま出る）。
    static func assignReturnKey<View: UIView>(
        _ value: UIReturnKeyType, to view: View, _ keyPath: ReferenceWritableKeyPath<View, UIReturnKeyType>
    ) {
        guard view[keyPath: keyPath] != value else { return }
        view[keyPath: keyPath] = value
        if view.isFirstResponder { view.reloadInputViews() }
    }

    /// 12 節の `lineHeight` を、行と行の間に足す量に直す（`jsonUITextStyle` の lineSpacing と同じ。大きさは Dynamic Type に従う）。
    static func lineSpacing(_ textStyle: JsonUITextStyle, font: UIFont, _ environment: EnvironmentValues) -> CGFloat {
        guard let lineHeight = textStyle.lineHeight else { return 0 }
        let traits = UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(environment.dynamicTypeSize))
        let scaled = UIFontMetrics(forTextStyle: .body).scaledValue(for: CGFloat(lineHeight), compatibleWith: traits)
        return max(0, scaled - font.lineHeight)
    }

    /// 文字の大きさ・太さは jsonUITextStyle と同じ（大きさは Dynamic Type に従う）。
    static func font(_ textStyle: JsonUITextStyle, _ environment: EnvironmentValues) -> UIFont {
        let traits = UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(environment.dynamicTypeSize))
        let size = UIFontMetrics(forTextStyle: .body).scaledValue(
            for: CGFloat(textStyle.fontSize ?? JsonUITextStyle.defaultFontSize), compatibleWith: traits
        )
        return UIFont.systemFont(ofSize: size, weight: textStyle.fontWeight.map(weight) ?? .regular)
    }

    /// 色の指定が無ければ label（外の前景色は継がない）。
    static func color(_ textStyle: JsonUITextStyle) -> UIColor {
        textStyle.color.map { UIColor($0.swiftUI) } ?? UIColor.label
    }

    /// 揃えは SwiftUI の環境の向きで決める（start は先頭の側、end は末尾の側）。
    static func alignment(_ textStyle: JsonUITextStyle, _ environment: EnvironmentValues) -> NSTextAlignment {
        let rightToLeft = environment.layoutDirection == .rightToLeft
        return switch textStyle.textAlign {
        case .start, nil: rightToLeft ? .right : .left
        case .center: .center
        case .end: rightToLeft ? .left : .right
        }
    }

    /// `fontWeight`（100〜900）を UIKit の太さにする（`JsonUITextStyle.weight` と同じ区切り）。
    static func weight(_ value: Int) -> UIFont.Weight {
        switch value {
        case ..<150: .ultraLight
        case ..<250: .thin
        case ..<350: .light
        case ..<450: .regular
        case ..<550: .medium
        case ..<650: .semibold
        case ..<750: .bold
        case ..<850: .heavy
        default: .black
        }
    }

    @MainActor
    final class Coordinator: NSObject, UITextFieldDelegate {
        var parent: JsonUIUIKitTextField
        /// 最後に合わせた `current`（外から変わったかを見る）。
        var lastCurrent: String
        /// 前に確かめたときに変換中だったか（確定を見つけるため）。
        private var wasComposing = false
        /// `focus` アクションの表への登録。
        let focus = JsonUIFocusRegistration()
        /// 最後に入力を確かめる直前の位置（その後にほかの列が書いたかを見る）。変換は必ず `check` を通ってから始まるので、
        /// 初めの 0 のまま変換中の判定に使うことはない。
        var mark: Int64 = 0
        /// 最後に確かめたときの表示（文字の変わらない通知を見分ける）。
        private var lastText: String?
        /// 確定キーの処理の中か（その間に外れたフォーカスの onBlur を onSubmit の後に回す）。
        private var submitting = false
        private var blurAfterSubmit = false

        init(_ parent: JsonUIUIKitTextField) {
            self.parent = parent
            lastCurrent = parent.current
        }

        @objc func editingChanged(_ view: UITextField) {
            check(view)
            // 幅の提案が無いとき（横の scroll の中など）は文字の幅に合わせるので、測り直させる。
            view.invalidateIntrinsicContentSize()
        }

        func textFieldDidChangeSelection(_ view: UITextField) {
            // 変換を確定したとき。文字が変わらない確定（ひらがなのまま確定）では editingChanged が来ないことがある。
            if wasComposing, view.markedTextRange == nil { check(view) }
        }

        /// 入力中に欄の外をタップしたらキーボードを下げる（仕様 13.1 節）。
        private let outsideTap = JsonUIOutsideTap()

        func textFieldDidBeginEditing(_ view: UITextField) {
            outsideTap.begin(view)
        }

        func removeOutsideTap() {
            outsideTap.remove()
        }

        func textFieldDidEndEditing(_ view: UITextField) {
            removeOutsideTap()
            // 欄を離れたら変換は終わっているので、確定したものとして確かめ直す（同じ入力なら何もしない）。
            check(view, confirmed: true)
            // 確定キーで外したときは、onSubmit を先に実行してから onBlur（Android と同じ順。仕様 13.1 節）。
            if submitting { blurAfterSubmit = true } else { parent.blur() }
        }

        func textFieldShouldReturn(_ view: UITextField) -> Bool {
            // 確定の通知が来ていなくても、送る前に表示と Store をそろえる。
            check(view, confirmed: true)
            // キーボードを先に下げてから onSubmit（仕様 9 節の注）。下げて来る onBlur は onSubmit の後に回す。
            submitting = true
            view.resignFirstResponder()
            submitting = false
            parent.submit()
            if blurAfterSubmit {
                blurAfterSubmit = false
                parent.blur()
            }
            return false
        }

        /// 今の表示を確かめ、受け付けたら書く。受け付けず変換中でなければ表示を今の値に戻す。
        /// `confirmed` なら、未確定の文字が残っていても確定したものとして確かめる。
        private func check(_ view: UITextField, confirmed: Bool = false) {
            let text = view.text ?? ""
            // ほかの列が書いた後、表示を合わせる前に、文字の変わらない通知（確定・選択）が来たら、前の文字を書き戻さずに合わせる
            // （書き戻すと、送信のボタンで空にしたのが消える）。
            if let lastText, text.unicodeScalars.elementsEqual(lastText.unicodeScalars), parent.origin.outside(since: mark) {
                let now = parent.latest()
                if !now.unicodeScalars.elementsEqual(text.unicodeScalars) {
                    view.text = now
                    self.lastText = now
                    wasComposing = false
                    return
                }
            }
            let composing = !confirmed && view.markedTextRange != nil
            wasComposing = composing
            mark = parent.origin.mark
            let result = parent.field.accept(view.text ?? "", current: parent.latest(), composing: composing)
            if let write = result.write { parent.commit(write) }
            if let revert = result.revert { view.text = revert }
            lastText = view.text ?? ""
        }
    }
}

/// 入力中に欄の外をタップしたらキーボードを下げる（仕様 13.1 節）。窓に付けたタップの認識で、入力中だけ付ける。
/// 1 行の欄（`UITextField`）と複数行の欄（`UITextView`）で同じものを使う。
@MainActor
final class JsonUIOutsideTap: NSObject, UIGestureRecognizerDelegate {
    private var tap: UITapGestureRecognizer?
    /// 入力中の欄（欄を強く持たない）。
    private weak var editing: UIView?

    func begin(_ view: UIView) {
        guard tap == nil, let window = view.window else { return }
        let tap = UITapGestureRecognizer(target: self, action: #selector(tapped(_:)))
        // タップそのものは下のビューに届ける（ボタンは押せたまま、キーボードだけ下げる）。
        tap.cancelsTouchesInView = false
        tap.delaysTouchesEnded = false
        tap.delegate = self
        window.addGestureRecognizer(tap)
        self.tap = tap
        editing = view
    }

    func remove() {
        if let tap { tap.view?.removeGestureRecognizer(tap) }
        tap = nil
        editing = nil
    }

    @objc private func tapped(_ tap: UITapGestureRecognizer) {
        editing?.resignFirstResponder()
    }

    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        // 欄の中（カーソルを動かす・選ぶ）や、ほかの入力欄へ移るタップでは下げない。
        var view = touch.view
        while let current = view {
            if current is UITextField || current is UITextView { return false }
            view = current.superview
        }
        return true
    }

    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        // ボタン・スクロールなど、ほかの認識を止めない。
        true
    }
}

extension JsonUISubmitLabel {
    /// iOS の確定キーの種類。
    var uiKit: UIReturnKeyType {
        switch self {
        case .done: .done
        case .next: .next
        case .send: .send
        case .search: .search
        case .go: .go
        }
    }
}
#endif
