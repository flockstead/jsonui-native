#if canImport(SwiftUI) && os(iOS)
import SduiNativeCore
import SwiftUI
import UIKit

/// iOS の複数行の `textField`（`maxRows` が 2 以上。仕様 13.1 節）。`UITextView` を包む。
///
/// 1 行の欄（`SduiUIKitTextField`）と同じく、受け付けるかはコアの `TextField.accept` に変換中かを渡して決め、変換中は表示を戻さない。
/// 高さは `minRows` 行から入力に合わせて `maxRows` 行まで伸び、超えた分は欄の中でスクロールする。確定キーは `submitLabel` が無ければ
/// 改行のキー（Return で改行を入れる）、あれば改行を入れずに `onSubmit` を実行する（`TextField.returnInsertsNewline`）。
struct SduiUIKitTextView: UIViewRepresentable {
    let field: SduiComponent.TextField
    let current: String
    let latest: () -> String
    let textStyle: SduiTextStyle
    /// `focus` アクションのために載せる先（画面の外で描くときは `nil`）。
    let focus: SduiFocusSlot?
    let commit: (String) -> Void
    let submit: () -> Void
    /// フォーカスが外れたときに `onBlur` を実行する（確定キーで外れたときは `submit` の後）。
    let blur: () -> Void
    let origin: SduiInputOrigin

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> SduiGrowingTextView {
        let view = SduiGrowingTextView()
        view.delegate = context.coordinator
        view.backgroundColor = .clear
        // 1 行の欄と同じく、文字の周りに余白を足さない（余白は共通のスタイルの padding で付ける）。
        view.textContainerInset = .zero
        view.textContainer.lineFragmentPadding = 0
        view.setContentHuggingPriority(.defaultLow, for: .horizontal)
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.text = current
        view.updatePlaceholder()
        return view
    }

    func updateUIView(_ view: SduiGrowingTextView, context: Context) {
        context.coordinator.parent = self
        context.coordinator.focus.update(
            focus, view: view, enabled: context.environment.isEnabled && !field.disabled && field.bind != nil
        )
        configure(view, environment: context.environment)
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
                view.textChanged()
            }
        }
    }

    static func dismantleUIView(_ view: SduiGrowingTextView, coordinator: Coordinator) {
        coordinator.outsideTap.remove()
        coordinator.focus.remove()
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: SduiGrowingTextView, context: Context) -> CGSize? {
        // 幅の提案が無いとき（横の scroll の中など）は、折り返さない中身（無ければ placeholder）の幅にする。
        let width = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? uiView.naturalWidth()
        return CGSize(width: width, height: uiView.height(forWidth: width))
    }

    private func configure(_ view: SduiGrowingTextView, environment: EnvironmentValues) {
        typealias Field = SduiUIKitTextField
        Field.assign(field.minRows, to: view, \.minRows)
        Field.assign(field.maxRows, to: view, \.maxRows)
        Field.assign(field.placeholder, to: view, \.placeholder)
        Field.assign(field.keyboard.uiKit, to: view, \.keyboardType)
        Field.assign(field.contentType?.uiKit, to: view, \.textContentType)
        Field.assign(field.capitalization.uiKit, to: view, \.autocapitalizationType)
        Field.assign(field.autocorrects ? UITextAutocorrectionType.default : UITextAutocorrectionType.no, to: view, \.autocorrectionType)
        Field.assignReturnKey(field.submitLabel?.uiKit ?? .default, to: view, \.returnKeyType)
        let enabled = environment.isEnabled && !field.disabled && field.bind != nil
        Field.assign(enabled, to: view, \.isEditable)
        // 使えない欄は、1 行の欄（isEnabled が偽）と同じく選んだりコピーしたりもできない。
        Field.assign(enabled, to: view, \.isSelectable)
        let font = Field.font(textStyle, environment)
        view.setLook(
            font: font,
            color: Field.color(textStyle),
            alignment: Field.alignment(textStyle, environment),
            lineSpacing: Field.lineSpacing(textStyle, font: font, environment),
            decoration: Field.decoration(textStyle, environment)
        )
    }

    @MainActor
    final class Coordinator: NSObject, UITextViewDelegate {
        var parent: SduiUIKitTextView
        var lastCurrent: String
        let outsideTap = SduiOutsideTap()
        let focus = SduiFocusRegistration()
        private var wasComposing = false
        /// 最後に入力を確かめる直前の位置（その後にほかの列が書いたかを見る）。変換は必ず `check` を通ってから始まるので、
        /// 初めの 0 のまま変換中の判定に使うことはない。
        var mark: Int64 = 0
        /// 最後に確かめたときの表示（文字の変わらない通知を見分ける）。
        private var lastText: String?
        /// 確定キーの処理の中か（その間に外れたフォーカスの onBlur を onSubmit の後に回す）。
        private var submitting = false
        private var blurAfterSubmit = false

        init(_ parent: SduiUIKitTextView) {
            self.parent = parent
            lastCurrent = parent.current
        }

        func textViewDidChange(_ view: UITextView) {
            check(view)
            // 打った文字は typingAttributes の見た目で入るので、付け直さない。
            (view as? SduiGrowingTextView)?.textChanged(reapply: false)
        }

        func textViewDidChangeSelection(_ view: UITextView) {
            // 変換を確定したとき（文字が変わらない確定では textViewDidChange が来ないことがある）。
            if wasComposing, view.markedTextRange == nil { check(view) }
        }

        func textViewDidBeginEditing(_ view: UITextView) {
            outsideTap.begin(view)
        }

        func textViewDidEndEditing(_ view: UITextView) {
            outsideTap.remove()
            check(view, confirmed: true)
            // 確定キーで外したときは、onSubmit を先に実行してから onBlur（Android と同じ順。仕様 13.1 節）。
            if submitting { blurAfterSubmit = true } else { parent.blur() }
        }

        func textView(_ view: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
            // 確定キー（ソフトキーボードの確定キーと外付けのキーボードの Return。どちらも改行 1 文字で来る）だけを見る。
            // 2 文字以上の貼り付け・変換中の入力はそのまま通す（改行 1 文字だけの貼り付けは、確定キーと見分けられないので確定にする）。
            guard text == "\n", view.markedTextRange == nil, !parent.field.returnInsertsNewline else { return true }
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

        private func check(_ view: UITextView, confirmed: Bool = false) {
            let text = view.text ?? ""
            // ほかの列が書いた後、表示を合わせる前に、文字の変わらない通知（確定・選択）が来たら、前の文字を書き戻さずに合わせる
            // （書き戻すと、送信のボタンで空にしたのが消える）。
            if let lastText, text.unicodeScalars.elementsEqual(lastText.unicodeScalars), parent.origin.outside(since: mark) {
                let now = parent.latest()
                if !now.unicodeScalars.elementsEqual(text.unicodeScalars) {
                    view.text = now
                    (view as? SduiGrowingTextView)?.textChanged()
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
            if let revert = result.revert {
                view.text = revert
                (view as? SduiGrowingTextView)?.textChanged()
            }
            lastText = view.text ?? ""
        }
    }
}

/// 行数で高さを決める `UITextView`。中身の高さを `minRows`〜`maxRows` 行に収め、超えたら中でスクロールする。
final class SduiGrowingTextView: UITextView {
    var minRows = 1 { didSet { if minRows != oldValue { invalidateIntrinsicContentSize() } } }
    var maxRows = 1 { didSet { if maxRows != oldValue { invalidateIntrinsicContentSize() } } }
    var placeholder = "" { didSet { applyPlaceholder() } }

    /// 最後に指定した文字の見た目。`font` は先頭の文字の属性を返す（日本語・絵文字は補った書体になる）ので、比べるのも行の高さを
    /// 測るのもこちらで行う。
    private var look: (
        font: UIFont, color: UIColor, alignment: NSTextAlignment, lineSpacing: CGFloat, decoration: [NSAttributedString.Key: NSNumber]
    )?

    /// 何も入っていないときに薄く出す `placeholder`（1 行の欄と同じ色）。欄の行数まで折り返す。
    private let placeholderLabel: UILabel = {
        let label = UILabel()
        label.textColor = .placeholderText
        label.isAccessibilityElement = false
        return label
    }()

    init() {
        super.init(frame: .zero, textContainer: nil)
        addSubview(placeholderLabel)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    private var rowFont: UIFont { look?.font ?? .preferredFont(forTextStyle: .body) }
    private var rowSpacing: CGFloat { look?.lineSpacing ?? 0 }

    /// `rows` 行の高さ。行の間だけに `lineSpacing` を足す（12 節の `lineHeight`。SwiftUI の文字と同じ）。
    private func height(rows: Int) -> CGFloat {
        ceil(rowFont.lineHeight * CGFloat(rows) + rowSpacing * CGFloat(max(rows - 1, 0)))
    }

    /// 文字の見た目を変える。前と同じなら何もしない（変換中に属性を入れ直すと、未確定の文字が解除されうる）。
    func setLook(
        font: UIFont, color: UIColor, alignment: NSTextAlignment, lineSpacing: CGFloat, decoration: [NSAttributedString.Key: NSNumber]
    ) {
        if let look, look.font == font, look.color == color, look.alignment == alignment, look.lineSpacing == lineSpacing,
           look.decoration == decoration { return }
        look = (font, color, alignment, lineSpacing, decoration)
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = alignment
        paragraph.lineSpacing = lineSpacing
        var attributes: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color, .paragraphStyle: paragraph]
        for (key, value) in decoration { attributes[key] = value }
        typingAttributes = attributes
        applyLook()
        applyPlaceholder()
        invalidateIntrinsicContentSize()
        setNeedsLayout()
    }

    /// `placeholder` を、色のほかは入力した文字と同じ見た目で作り直す。
    private func applyPlaceholder() {
        guard let look else {
            placeholderLabel.text = placeholder
            return
        }
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = look.alignment
        paragraph.lineSpacing = look.lineSpacing
        var attributes: [NSAttributedString.Key: Any] = [
            .font: look.font, .foregroundColor: UIColor.placeholderText, .paragraphStyle: paragraph,
        ]
        for (key, value) in look.decoration { attributes[key] = value }
        placeholderLabel.attributedText = NSAttributedString(string: placeholder, attributes: attributes)
        // 入りきらない所は「…」で切る（属性の段落の既定は、切れた印を出さない）。
        placeholderLabel.lineBreakMode = .byTruncatingTail
    }

    /// 今の文字全体に見た目の属性を付け直す。変換中は付けない（確定したあとの textChanged で付け直す）。
    private func applyLook() {
        let attributes = typingAttributes
        guard markedTextRange == nil, look != nil else { return }
        let range = NSRange(location: 0, length: textStorage.length)
        guard range.length > 0 else { return }
        let selection = selectedRange
        textStorage.beginEditing()
        textStorage.setAttributes(attributes, range: range)
        textStorage.endEditing()
        selectedRange = selection
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        placeholderLabel.numberOfLines = max(maxRows, 1)
        let fitting = placeholderLabel.sizeThatFits(CGSize(width: bounds.width, height: .greatestFiniteMagnitude)).height
        placeholderLabel.frame = CGRect(x: 0, y: 0, width: bounds.width, height: min(ceil(fitting), height(rows: max(maxRows, 1))))
        // 中身が枠に収まっているあいだはスクロールさせない（伸びる前にカーソルへ送った位置が残り、1 行目が隠れるのを防ぐ）。
        let fits = contentSize.height <= bounds.height + 0.5
        if isScrollEnabled == fits { isScrollEnabled = !fits }
        if fits, contentOffset != .zero { contentOffset = .zero }
    }

    override var accessibilityLabel: String? {
        get { super.accessibilityLabel ?? (placeholder.isEmpty ? nil : placeholder) }
        set { super.accessibilityLabel = newValue }
    }

    func updatePlaceholder() {
        placeholderLabel.isHidden = !(text ?? "").isEmpty
    }

    /// 文字が変わった（打った・外から合わせた・戻した）。見た目の属性を付け直し、`placeholder` を出し分け、高さを測り直させる。
    func textChanged(reapply: Bool = true) {
        if reapply { applyLook() }
        updatePlaceholder()
        invalidateIntrinsicContentSize()
        setNeedsLayout()
    }

    override var intrinsicContentSize: CGSize {
        CGSize(width: UIView.noIntrinsicMetric, height: height(forWidth: bounds.width))
    }

    /// 幅の提案が無いときの幅。折り返さない中身（空なら placeholder）の幅。
    func naturalWidth() -> CGFloat {
        let unlimited = CGSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)
        let content = (text ?? "").isEmpty ? placeholderLabel.sizeThatFits(unlimited).width : sizeThatFits(unlimited).width
        return max(ceil(content), 1)
    }

    /// 幅 `width` のときの高さ。中身の高さを `minRows`〜`maxRows` 行の高さに収める。
    func height(forWidth width: CGFloat) -> CGFloat {
        let lower = height(rows: minRows)
        let upper = height(rows: max(maxRows, minRows))
        guard width > 0 else { return lower }
        let content = ceil(sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height)
        return min(max(content, lower), upper)
    }
}
#endif
