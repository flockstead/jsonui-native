#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

private struct SystemTypeSizeKey: EnvironmentKey {
    static let defaultValue: DynamicTypeSize? = nil
}

extension EnvironmentValues {
    /// `textScaling` を当てる前の（端末の設定の）文字の大きさ。外側に `textScaling` が無ければ `nil`。
    var sduiSystemTypeSize: DynamicTypeSize? {
        get { self[SystemTypeSizeKey.self] }
        set { self[SystemTypeSizeKey.self] = newValue }
    }
}

extension SduiTextScaling {
    /// 描く間に `textScaling` を持ちうるノードか。値の有無でビューの形を変えると中身が作り直される（`onAppear` がもう一度走る）ので、
    /// 名前付きのスタイル（`props.style`）を書いたノードは、テーマのどれかのスタイルが `textScaling` を持てば、いつも持つとみなす。
    static func mayBeWritten(node: SduiNode, props: [String: JsonValue], theme: SduiTheme?) -> Bool {
        if props[key] != nil { return true }
        guard let theme, case let .object(fields) = node.propsBinding, fields["style"] != nil else { return false }
        return theme.styles.values.contains { $0[key] != nil }
    }

    /// OS の本文の大きさ（標準は 17）の、文字の大きさの設定の段ごとの値（Human Interface Guidelines の表）。
    private static let steps: [(size: DynamicTypeSize, body: Double)] = [
        (.xSmall, 14), (.small, 15), (.medium, 16), (.large, 17), (.xLarge, 19), (.xxLarge, 21), (.xxxLarge, 23),
        (.accessibility1, 28), (.accessibility2, 33), (.accessibility3, 40), (.accessibility4, 47), (.accessibility5, 53),
    ]

    /// 端末の設定 [system] にこの指定を当てた設定。上限の倍率は、超えない段まで（iOS の設定は段ごとなので、段の間の倍率は作らない）。
    func typeSize(system: DynamicTypeSize) -> DynamicTypeSize {
        guard let current = Self.steps.firstIndex(where: { $0.size == system }),
              let standard = Self.steps.firstIndex(where: { $0.size == .large }) else { return system }
        return Self.steps[step(current: current, scales: Self.steps.map { $0.body / 17 }, standard: standard)].size
    }
}

/// ノードと子孫の文字の拡大を [scaling] にする（仕様 12 節の `textScaling`）。[writes] はノードが `textScaling` を書いているか（``SduiTextScaling/mayBeWritten(node:props:theme:)``）
/// （書いていないノードには環境の購読を作らない。値の有無では形を変えない）。
struct SduiTextScalingIfNeeded: ViewModifier {
    let writes: Bool
    let scaling: SduiTextScaling?

    func body(content: Content) -> some View {
        if writes { content.modifier(Scaled(scaling: scaling)) } else { content }
    }

    private struct Scaled: ViewModifier {
        let scaling: SduiTextScaling?
        @Environment(\.dynamicTypeSize) private var typeSize
        @Environment(\.sduiSystemTypeSize) private var outerSystem

        func body(content: Content) -> some View {
            let system = outerSystem ?? typeSize
            content
                .environment(\.dynamicTypeSize, scaling?.typeSize(system: system) ?? typeSize)
                .environment(\.sduiSystemTypeSize, scaling == nil ? outerSystem : system)
        }
    }
}

/// シート・全画面の重ねの中へ、開いた所の `textScaling` を引き継ぐ。`textScaling` の外（[system] が `nil`）なら何もしない。
struct SduiKeepTextScaling: ViewModifier {
    let typeSize: DynamicTypeSize
    let system: DynamicTypeSize?
    /// 重ねの窓の設定。
    @Environment(\.dynamicTypeSize) private var current

    func body(content: Content) -> some View {
        // 開いたまま外側の指定の有無が変わっても、中身を作り直さない（形を変えない）。
        content
            .environment(\.dynamicTypeSize, system == nil ? current : typeSize)
            .environment(\.sduiSystemTypeSize, system)
    }
}
#endif
