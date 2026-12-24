#if canImport(SwiftUI)
import SwiftUI

/// `picker`（仕様 13.1 節）。横に広がり、選んでいる選択肢の文字（無ければ `placeholder` を薄く）を先頭に、印を末尾に置く。
/// 押すとメニューで選択肢を出し、選ばれたらコアの `Picker.select` で書くかを決めて書く（今の値と同じなら書かない）。
struct SduiPickerView: View {
    let picker: SduiComponent.Picker
    let selected: Int?
    /// 選ばれたときの今の値。描き直しを待たずに Store から読み直す。
    let latest: () -> JsonValue
    let textStyle: SduiTextStyle
    let commit: (JsonValue) -> Void

    var body: some View {
        let current = selected.flatMap { picker.options.indices.contains($0) ? picker.options[$0] : nil }
        Menu {
            ForEach(Array(picker.options.enumerated()), id: \.offset) { index, option in
                SwiftUI.Button {
                    if let value = picker.select(index, current: latest()) { commit(value) }
                } label: {
                    if index == selected {
                        Label(option.label, systemImage: "checkmark")
                    } else {
                        SwiftUI.Text(verbatim: option.label)
                    }
                }
            }
        } label: {
            HStack(spacing: 8) {
                SwiftUI.Text(verbatim: current?.label ?? picker.placeholder)
                    .sduiTextStyle(textStyle)
                    // 配置の検査（テストで記録係を入れたときだけ）：中の文字が 1 行に収まらず切れていないか。
                    .modifier(SduiTextFitProbe(
                        enabled: true, singleLine: true,
                        measured: SwiftUI.Text(verbatim: current?.label ?? picker.placeholder).sduiTextStyle(textStyle)
                    ))
                    .opacity(current == nil ? 0.5 : 1)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.up.chevron.down")
                    .imageScale(.small)
                    .foregroundStyle(.secondary)
                    // 飾りなので読み上げない（SF Symbols の絵は、放っておくと名前を読む）。
                    .accessibilityHidden(true)
            }
            .contentShape(Rectangle())
        }
        #if os(macOS)
        // macOS の既定はボタン型のプルダウンで、自前の印を持ち label の作りを落とすので、iOS と同じ形にする。
        .menuStyle(.borderlessButton)
        .menuIndicator(.hidden)
        .frame(maxWidth: .infinity, alignment: .leading)
        #endif
        // 色の指定が無い文字を、アクセント色ではなく文字の既定の色（primary）で描く（仕様 13 節）。
        .tint(.primary)
        .disabled(!enabled)
        // 選べないときに薄くするのは SduiNodeView（背景・枠線を含めて。dimsWhenDisabled）。
    }

    private var enabled: Bool { !picker.disabled && picker.bind != nil }
}
#endif
