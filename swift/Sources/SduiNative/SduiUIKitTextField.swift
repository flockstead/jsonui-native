#if canImport(SwiftUI) && os(iOS)
import SduiNativeCore
import SwiftUI
import UIKit

/// iOS の `textField` の欄（仕様 13.1 節）。変換中（IME の未確定の文字。`markedTextRange`）を見るために `UITextField` を包む。
///
/// SwiftUI の `TextField` は変換中の文字も結んだ値に入れ、変換中かを教えない。そのため上限の近くで変換中の文字を
/// 受け付けずに表示を戻すと、変換そのものが壊れる。ここでは、受け付けるかをコアの `TextField.accept` に
/// 変換中かを渡して決め、変換中は表示を戻さない。確定したとき（文字が変わらない確定を含む）に確かめ直す。
struct SduiUIKitTextField: UIViewRepresentable {
    let field: SduiComponent.TextField
    /// 今の表示（`bind` の値から作ったもの）。外から変わったら表示を合わせる。
    let current: String
    /// 入力を確かめるときの今の値。描き直しを待たずに Store から読み直す。
    let latest: () -> String
    let textStyle: SduiTextStyle
    /// `focus` アクションのために載せる先（画面の外で描くときは `nil`）。
    let focus: SduiFocusSlot?
    /// 受け付けた入力を Store に書き、`onChange` を実行する。
    let commit: (String) -> Void
    let submit: () -> Void
    /// フォーカスが外れたときに `onBlur` を実行する（確定キーで外れたときは `submit` の後）。
    let blur: () -> Void
    let origin: SduiInputOrigin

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
            if SduiComponent.TextField.syncsDisplay(shown: view.text ?? "", value: now, composing: composing, outside: outside) {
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
        decorate(view, Self.decoration(textStyle, environment))
    }

    /// 文字の間隔・線を付ける。前と同じなら何もしない（変換中に属性を入れ直すと、未確定の文字が解除されうる）。
    private func decorate(_ view: UITextField, _ decoration: [NSAttributedString.Key: NSNumber]) {
        let keys: [NSAttributedString.Key] = [.kern, .underlineStyle, .strikethroughStyle]
        var attributes = view.defaultTextAttributes
        guard keys.contains(where: { decoration[$0] != nil || attributes[$0] != nil }) else { return }
        guard keys.contains(where: { (attributes[$0] as? NSNumber ?? 0) != (decoration[$0] ?? 0) }) else { return }
        for key in keys { attributes[key] = decoration[key] }
        view.defaultTextAttributes = attributes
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

    /// 12 節の `lineHeight` を、行と行の間に足す量に直す（`sduiTextStyle` の lineSpacing と同じ。大きさは Dynamic Type に従う）。
    static func lineSpacing(_ textStyle: SduiTextStyle, font: UIFont, _ environment: EnvironmentValues) -> CGFloat {
        guard let lineHeight = textStyle.lineHeight else { return 0 }
        let traits = UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(environment.dynamicTypeSize))
        let scaled = UIFontMetrics(forTextStyle: .body).scaledValue(for: CGFloat(lineHeight), compatibleWith: traits)
        return max(0, scaled - font.lineHeight)
    }

    /// 文字の大きさ・太さ・書体・斜体は sduiTextStyle と同じ（大きさは Dynamic Type に従う）。
    static func font(_ textStyle: SduiTextStyle, _ environment: EnvironmentValues) -> UIFont {
        let traits = UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(environment.dynamicTypeSize))
        let size = UIFontMetrics(forTextStyle: .body).scaledValue(
            for: CGFloat(textStyle.fontSize ?? SduiTextStyle.defaultFontSize), compatibleWith: traits
        )
        let weight = textStyle.fontWeight.map(weight)
        let font = face(textStyle.fontFamily, size: size, weight: weight, fonts: environment.sduiFonts)
        return textStyle.italic == true ? italic(font) : font
    }

    /// 斜体にする。斜体の無い書体は、そのまま返す。
    private static func italic(_ font: UIFont) -> UIFont {
        let descriptor = font.fontDescriptor
        let slanted = descriptor.withSymbolicTraits(descriptor.symbolicTraits.union(.traitItalic))
        return slanted.map { UIFont(descriptor: $0, size: font.pointSize) } ?? font
    }

    /// `fontFamily` の書体（`SduiTextStyle.font` と同じ決め方）。登録の無い `@font/<名前>` は標準の書体。
    private static func face(
        _ family: SduiFontFamily?, size: CGFloat, weight: UIFont.Weight?, fonts: [[Unicode.Scalar]: String]
    ) -> UIFont {
        let system = UIFont.systemFont(ofSize: size, weight: weight ?? .regular)
        func designed(_ design: UIFontDescriptor.SystemDesign) -> UIFont {
            system.fontDescriptor.withDesign(design).map { UIFont(descriptor: $0, size: size) } ?? system
        }
        switch family {
        case .serif: return designed(.serif)
        case .rounded: return designed(.rounded)
        case .monospace: return UIFont.monospacedSystemFont(ofSize: size, weight: weight ?? .regular)
        case let .custom(name):
            guard let base = fonts[Array(name.unicodeScalars)].flatMap({ UIFont(name: $0, size: size) }) else { return system }
            guard let weight else { return base }
            // 太さの指定があれば、同じ書体の仲間からその太さに近いものを選ぶ。
            let traits: [UIFontDescriptor.TraitKey: Any] = [.weight: weight.rawValue]
            let weighted = UIFont(descriptor: UIFontDescriptor(fontAttributes: [.family: base.familyName, .traits: traits]), size: size)
            guard weighted.familyName == base.familyName else { return base }
            return base.fontDescriptor.symbolicTraits.contains(.traitItalic) ? italic(weighted) : weighted
        case .system, nil: return system
        }
    }

    /// 書体・色のほかの文字の飾り（`letterSpacing`・`textDecoration`）。無ければ空。
    static func decoration(_ textStyle: SduiTextStyle, _ environment: EnvironmentValues) -> [NSAttributedString.Key: NSNumber] {
        var result: [NSAttributedString.Key: NSNumber] = [:]
        if let spacing = textStyle.letterSpacing {
            result[.kern] = NSNumber(value: sduiScaledTextSize(spacing, dynamicTypeSize: environment.dynamicTypeSize))
        }
        let single = NSNumber(value: NSUnderlineStyle.single.rawValue)
        if textStyle.textDecoration == .underline { result[.underlineStyle] = single }
        if textStyle.textDecoration == .strikethrough { result[.strikethroughStyle] = single }
        return result
    }

    /// 色の指定が無ければ label（外の前景色は継がない）。
    static func color(_ textStyle: SduiTextStyle) -> UIColor {
        textStyle.color.map { UIColor($0.swiftUI) } ?? UIColor.label
    }

    /// 揃えは SwiftUI の環境の向きで決める（start は先頭の側、end は末尾の側）。
    static func alignment(_ textStyle: SduiTextStyle, _ environment: EnvironmentValues) -> NSTextAlignment {
        let rightToLeft = environment.layoutDirection == .rightToLeft
        return switch textStyle.textAlign {
        case .start, nil: rightToLeft ? .right : .left
        case .center: .center
        case .end: rightToLeft ? .left : .right
        }
    }

    /// `fontWeight`（100〜900）を UIKit の太さにする（`SduiTextStyle.weight` と同じ区切り）。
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
        var parent: SduiUIKitTextField
        /// 最後に合わせた `current`（外から変わったかを見る）。
        var lastCurrent: String
        /// 前に確かめたときに変換中だったか（確定を見つけるため）。
        private var wasComposing = false
        /// `focus` アクションの表への登録。
        let focus = SduiFocusRegistration()
        /// 最後に入力を確かめる直前の位置（その後にほかの列が書いたかを見る）。変換は必ず `check` を通ってから始まるので、
        /// 初めの 0 のまま変換中の判定に使うことはない。
        var mark: Int64 = 0
        /// 最後に確かめたときの表示（文字の変わらない通知を見分ける）。
        private var lastText: String?
        /// 確定キーの処理の中か（その間に外れたフォーカスの onBlur を onSubmit の後に回す）。
        private var submitting = false
        private var blurAfterSubmit = false

        init(_ parent: SduiUIKitTextField) {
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
        private let outsideTap = SduiOutsideTap()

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
final class SduiOutsideTap: NSObject, UIGestureRecognizerDelegate {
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

extension SduiSubmitLabel {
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
