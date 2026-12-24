#if canImport(SwiftUI)
import SwiftUI
#if os(iOS)
import UIKit
#endif

/// 入力欄の値を書いたのが、その欄の入力の流れ（入力と、ゲートのキーが `key` の `onChange`）かを見分けるもの（仕様 13.1 節）。
@MainActor
struct SduiInputOrigin {
    /// 列の始まりと終わりを持つ画面のモデル（強く持たない）。
    weak var model: SduiScreenModel?
    let key: String
    /// 欄の `bind`（無ければ、いつも「その欄の流れ」とみなす）。
    let bind: JsonPath?

    /// 今の位置。入力を書く直前に取っておく。
    var mark: Int64 { model?.activity.mark ?? 0 }

    /// `mark` の後に、この欄の `onChange` 以外の列が `bind` に書いたか。
    func outside(since mark: Int64) -> Bool {
        guard let bind, let model else { return false }
        return model.activity.outside(since: mark, own: key, path: bind)
    }
}

/// `textField`（仕様 13.1 節）。受け付けるかはコアの `TextField.accept` が決め、レンダラは Store に書いて `onChange` を実行する。
///
/// iOS では `UITextField` を包み、変換中（IME の未確定の文字）は受け付けない入力でも表示を戻さない（`SduiUIKitTextField`）。
/// それ以外では、欄は自分の表示（`shown`）に結ぶ。SwiftUI の `TextField` は結んだ値が変わったときだけ文字を入れ直すので、
/// 受け付けない入力を表示から消すには、表示の値を一度変えてから今の値に戻す必要がある。
struct SduiTextFieldView: View {
    let field: SduiComponent.TextField
    /// 今の表示（`bind` の値から `TextField.text(of:)` で作ったもの）。外から変わったら表示を合わせる。
    let current: String
    /// 入力を確かめるときの今の値。描き直しを待たずに Store から読み直す（速く打ったときに古い値で比べない）。
    let latest: () -> String
    let textStyle: SduiTextStyle
    /// `focus` アクションのために載せる先（iOS だけ使う）。
    let focus: SduiFocusSlot?
    /// 受け付けた入力を Store に書き、`onChange` を実行する。
    let commit: (String) -> Void
    let submit: () -> Void
    /// フォーカスが外れたときに `onBlur` を実行する（仕様 13.1 節。確定キーで外れたときは `onSubmit` の後）。
    let blur: () -> Void
    /// 書いたのがこの欄の入力の流れかを見分けるもの（変換中に値が変わったとき、iOS の欄が使う）。
    let origin: SduiInputOrigin

    @State private var shown: String
    /// 欄にフォーカスがあるか（iOS 以外。外れたら `blur` を実行する）。
    @FocusState private var focused: Bool

    init(
        field: SduiComponent.TextField,
        current: String,
        latest: @escaping () -> String,
        textStyle: SduiTextStyle,
        focus: SduiFocusSlot?,
        commit: @escaping (String) -> Void,
        submit: @escaping () -> Void,
        blur: @escaping () -> Void,
        origin: SduiInputOrigin
    ) {
        self.field = field
        self.current = current
        self.latest = latest
        self.textStyle = textStyle
        self.focus = focus
        self.commit = commit
        self.submit = submit
        self.blur = blur
        self.origin = origin
        _shown = State(initialValue: current)
    }

    var body: some View {
        #if os(iOS)
        // iOS は変換中を見るために UITextField（複数行は UITextView）を包む。表示は包んだ欄が持つ。
        Group {
            if field.isMultiline {
                SduiUIKitTextView(
                    field: field, current: current, latest: latest, textStyle: textStyle, focus: focus, commit: commit, submit: submit,
                    blur: blur, origin: origin
                )
            } else {
                SduiUIKitTextField(
                    field: field, current: current, latest: latest, textStyle: textStyle, focus: focus, commit: commit, submit: submit,
                    blur: blur, origin: origin
                )
            }
        }
        // SwiftUI は、包んだ UIControl の isEnabled を環境の isEnabled で上書きする。欄の中で決めた「使えない」が消えないよう、
        // 環境のほうも使えなくする。
        .disabled(field.disabled || field.bind == nil)
        #else
        swiftUIField
        #endif
    }

    /// SwiftUI の `TextField`（iOS 以外）。変換中かを知る手段が無いので、変換中の文字も確定した入力として確かめる。
    @ViewBuilder
    private var swiftUIField: some View {
        let placeholder = SwiftUI.Text(verbatim: field.placeholder)
        Group {
            if field.secure {
                SecureField(text: $shown, prompt: placeholder) { placeholder }
            } else if field.isMultiline {
                // 行数で高さを決める。macOS は Return が onSubmit、Option-Return が改行（submitLabel が無ければ下で onSubmit を止める）。
                SwiftUI.TextField(text: $shown, prompt: placeholder, axis: .vertical) { placeholder }
                    .lineLimit(field.minRows...field.maxRows)
            } else {
                SwiftUI.TextField(text: $shown, prompt: placeholder) { placeholder }
            }
        }
        .submitLabel(field.submitLabel?.swiftUI ?? .done)
        .sduiTextStyle(textStyle)
        .modifier(KeyboardModifier(field: field))
        .focused($focused)
        .disabled(field.disabled || field.bind == nil)
        // submitLabel の無い複数行の欄では、確定キーで onSubmit を実行しない（仕様 13.1 節。macOS の縦に伸びる欄は Return で onSubmit が来る）。
        .onSubmit { if !field.returnInsertsNewline { submit() } }
        .onChange(of: focused) { now in
            if !now { blur() }
        }
        .onChange(of: shown) { input in
            if let revert = Self.accept(input, field: field, current: latest(), commit: commit) {
                // 同じ描画の中で書き戻しても TextField は入れ直さないので、次の順番で戻す。
                DispatchQueue.main.async { shown = revert }
            }
        }
        .onChange(of: current) { value in
            if !shown.unicodeScalars.elementsEqual(value.unicodeScalars) { shown = value }
        }
    }

    /// 打たれた `input` をコアの `TextField.accept` で確かめ、受け付けたら `commit` する。表示を戻すべきなら、戻す先の文字列を返す。
    /// 今の値と同じ入力（表示を合わせただけ）は何もしない。変換中（`composing`）は、受け付けなくても表示を戻さない。
    static func accept(
        _ input: String, field: SduiComponent.TextField, current: String, composing: Bool = false, commit: (String) -> Void
    ) -> String? {
        let result = field.accept(input, current: current, composing: composing)
        if let write = result.write { commit(write) }
        return result.revert
    }
}

/// `toggle`（仕様 13.1 節）。押されたら反転した bool を書いて `onChange` を実行する。
struct SduiToggleView: View {
    let toggle: SduiComponent.Toggle
    let isOn: Bool
    /// 押されたときの今の値。描き直しを待たずに Store から読み直す（続けて押されても毎回反転する）。
    let latest: () -> Bool
    let textStyle: SduiTextStyle
    let commit: (Bool) -> Void

    var body: some View {
        let binding = Binding<Bool>(get: { isOn }, set: { _ in commit(!latest()) })
        switch toggle.variant {
        case .switch:
            SwiftUI.Toggle(isOn: binding) {
                SwiftUI.Text(verbatim: toggle.label).sduiTextStyle(textStyle)
            }
            // `tint` が無ければ OS の既定（緑）のまま。
            .tint(toggle.tint?.swiftUI)
            .disabled(toggle.disabled || toggle.bind == nil)
            .modifier(SduiKeepMinimumWidth())
        case .checkbox:
            SwiftUI.Toggle(isOn: binding) {
                SwiftUI.Text(verbatim: toggle.label).sduiTextStyle(textStyle)
            }
            .toggleStyle(SduiCheckboxStyle(tint: toggle.tint?.swiftUI))
            .disabled(toggle.disabled || toggle.bind == nil)
        }
    }
}

/// `toggle` の `variant: checkbox`（仕様 13.1 節）。iOS に標準のチェックボックスは無いので、角の丸い箱と `checkmark` を描く。
/// 箱を先頭に置き、文字は残りの幅で折り返す。行全体を押せる。読み上げはボタンに「選択中」（`isSelected`）を足し、iOS 17 からは
/// 切り替えの特性（`isToggle`）も足す（Android の `Role.Checkbox` に近づける）。
struct SduiCheckboxStyle: ToggleStyle {
    /// オンの箱の色。`nil` なら画面の `tint`（アクセントの色）。
    let tint: Color?

    func makeBody(configuration: Configuration) -> some View {
        Button {
            configuration.isOn.toggle()
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                box(on: configuration.isOn)
                    .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 5 }
                configuration.label
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        // 使えないときに薄くするのは SduiNodeView（背景・枠線を含めて。dimsWhenDisabled）。
        .accessibilityAddTraits(configuration.isOn ? .isSelected : [])
        .modifier(SduiToggleTrait())
    }

    @ViewBuilder
    private func box(on: Bool) -> some View {
        let color = tint ?? Color.accentColor
        ZStack {
            RoundedRectangle(cornerRadius: 5, style: .continuous)
                .fill(on ? color : Color.clear)
            RoundedRectangle(cornerRadius: 5, style: .continuous)
                .strokeBorder(on ? color : Color.secondary, lineWidth: 1.5)
            if on {
                Image(systemName: "checkmark")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(.white)
            }
        }
        .frame(width: 22, height: 22)
        .accessibilityHidden(true)
    }
}

/// 親の `row` が残りを分け合って、スイッチ（と文字との間隔）より狭い取り分しか来なくても、スイッチを潰さず切らない
/// （仕様 13.1 節。Compose の `keepSwitchWidth` と同じ）。取り分の幅として振る舞い、足りない分は先頭側（隣の `spacer` の側）に出す。
private struct SduiKeepMinimumWidth: ViewModifier {
    func body(content: Content) -> some View {
        SduiMinimumWidthLayout { content }
    }
}

private struct SduiMinimumWidthLayout: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let child = subviews.first else { return .zero }
        guard let width = proposal.width, width.isFinite else { return child.sizeThatFits(proposal) }
        // 高さは、置くとき（placeSubviews）と同じ幅（取り分と最小の幅の大きい方）で測る（狭い取り分で測ると、文字が折り返した分だけ
        // 置いた中身より高くなりうる）。
        let minimum = child.sizeThatFits(ProposedViewSize(width: 0, height: proposal.height)).width
        let height = child.sizeThatFits(ProposedViewSize(width: max(width, minimum), height: proposal.height)).height
        return CGSize(width: width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let child = subviews.first else { return }
        // 中身が収まる最小の幅（文字が空ならスイッチと間隔）。取り分がそれより狭ければ、最小の幅で末尾に揃えて置く。
        let minimum = child.sizeThatFits(ProposedViewSize(width: 0, height: bounds.height)).width
        let width = max(bounds.width, minimum)
        child.place(
            at: CGPoint(x: bounds.maxX - width, y: bounds.minY),
            anchor: .topLeading,
            proposal: ProposedViewSize(width: width, height: bounds.height)
        )
    }
}

/// キーボードの種類と自動入力は iOS だけにある。
/// 自動の大文字化・自動修正は、書いた値か欄の種類で決める（コアの `capitalization`・`autocorrects`。仕様 13.1 節）。
private struct KeyboardModifier: ViewModifier {
    let field: SduiComponent.TextField

    func body(content: Content) -> some View {
        #if os(iOS)
        content
            .keyboardType(field.keyboard.uiKit)
            .textContentType(field.contentType?.uiKit)
            .textInputAutocapitalization(field.capitalization.swiftUI)
            .autocorrectionDisabled(!field.autocorrects)
        #else
        content
        #endif
    }
}

#if os(iOS)
extension SduiAutocapitalize {
    var swiftUI: TextInputAutocapitalization {
        switch self {
        case .none: .never
        case .words: .words
        case .sentences: .sentences
        case .characters: .characters
        }
    }

    var uiKit: UITextAutocapitalizationType {
        switch self {
        case .none: .none
        case .words: .words
        case .sentences: .sentences
        case .characters: .allCharacters
        }
    }
}
#endif

extension SduiSubmitLabel {
    var swiftUI: SubmitLabel {
        switch self {
        case .done: .done
        case .next: .next
        case .send: .send
        case .search: .search
        case .go: .go
        }
    }
}

#if os(iOS)
extension SduiKeyboard {
    var uiKit: UIKeyboardType {
        switch self {
        case .text: .default
        case .email: .emailAddress
        case .number: .numberPad
        case .decimal: .decimalPad
        case .phone: .phonePad
        case .url: .URL
        }
    }
}

extension SduiContentType {
    var uiKit: UITextContentType {
        switch self {
        case .name: .name
        case .givenName: .givenName
        case .familyName: .familyName
        case .email: .emailAddress
        case .username: .username
        case .password: .password
        case .newPassword: .newPassword
        case .oneTimeCode: .oneTimeCode
        case .phone: .telephoneNumber
        case .postalCode: .postalCode
        case .addressLine1: .streetAddressLine1
        case .addressLine2: .streetAddressLine2
        case .city: .addressCity
        case .region: .addressState
        case .country: .countryName
        case .creditCardNumber: .creditCardNumber
        }
    }
}
#endif

/// iOS 17 から、読み上げに切り替えの特性を足す（iOS 16 では何もしない）。
private struct SduiToggleTrait: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 17, macOS 14, *), !SduiOldOS.forced {
            content.accessibilityAddTraits(.isToggle)
        } else {
            content
        }
    }
}
#endif
