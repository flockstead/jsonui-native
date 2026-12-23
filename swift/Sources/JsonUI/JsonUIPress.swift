/// ノードの押し方（`onTap`・`onLongPress`。仕様 13 節）。どのジェスチャを付けるかだけを決める（描画から剥がしてテストする。
/// SwiftUI に依存しないので Linux でも回る）。
struct JsonUIPressPlan: Equatable {
    /// 枠全体を押せるようにするか（`button` 以外。`onTap`・`onLongPress` のどちらかがある）。
    var framePressable = false
    /// 枠を短く押したときに `onTap` を走らせるか。
    var tap = false
    /// 長押しで `onLongPress` を走らせるか（押せない `button` では走らない）。
    var longPress = false
    /// 自分は長押しを持たないが、祖先の長押しを走らせないように長押しを受け止めるか（入れ子では内側だけが走る。
    /// 受け止めた長押しは、枠なら `onTap` として走らせ、`button` なら指を離したときの `onTap` に任せる。Compose では
    /// 内側の押せるノードが押下を受け取り、長く押して離しても `onTap` が走るので、それに合わせる）。
    var swallowsLongPress = false

    static func resolve(
        tapsByFrame: Bool, isButton: Bool, disabled: Bool, hasTap: Bool, hasLongPress: Bool, insideLongPress: Bool,
        hasMenu: Bool = false
    ) -> JsonUIPressPlan {
        var plan = JsonUIPressPlan()
        // menu のあるノードは押すとメニューが開く。onTap・onLongPress は走らせないが、押せるものとして外の長押しは止める（仕様 13 節）。
        if hasMenu {
            plan.swallowsLongPress = insideLongPress && !disabled
            return plan
        }
        if tapsByFrame {
            plan.framePressable = hasTap || hasLongPress
            plan.tap = hasTap
            plan.longPress = hasLongPress
        } else if isButton {
            plan.longPress = hasLongPress && !disabled
        }
        let pressable = plan.framePressable || (isButton && !disabled)
        plan.swallowsLongPress = insideLongPress && pressable && !plan.longPress
        return plan
    }
}

#if canImport(SwiftUI)
#if os(iOS)
import UIKit
#endif
import SwiftUI

private struct InsideLongPressKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// 祖先に長押し（`onLongPress`）を持つノードがあるか。
    var jsonUIInsideLongPress: Bool {
        get { self[InsideLongPressKey.self] }
        set { self[InsideLongPressKey.self] = newValue }
    }
}

/// 枠全体を押せるようにし、読み上げではボタンとして扱う。長押し（`onLongPress`）は OS の標準の長さで走り、軽い振動を返す。
/// 長押しのときは `onTap` を走らせない。`onTap` が無くても短い押下はここで受け止める（外側の `onTap` に届かないように）。
/// VoiceOver では、ダブルタップして押したままにすると長押しになる。
struct JsonUITapTarget: ViewModifier {
    let plan: JsonUIPressPlan
    let tap: () -> Void
    let longPress: () -> Void

    @ViewBuilder
    func body(content: Content) -> some View {
        if plan.framePressable {
            content
                .contentShape(Rectangle())
                .onTapGesture { if plan.tap { tap() } }
                .modifier(LongPress(plan: plan, action: longPress, tap: tap))
                .accessibilityAddTraits(.isButton)
        } else {
            content
        }
    }

    private struct LongPress: ViewModifier {
        let plan: JsonUIPressPlan
        let action: () -> Void
        let tap: () -> Void

        @ViewBuilder
        func body(content: Content) -> some View {
            if plan.longPress {
                content.onLongPressGesture {
                    jsonUILongPressFeedback()
                    action()
                }
            } else if plan.swallowsLongPress {
                // 祖先の長押しに取られないように受け止め、長く押したときも onTap として走らせる。
                content.onLongPressGesture { if plan.tap { tap() } }
            } else {
                content
            }
        }
    }
}

/// `button` の押す操作。長押しがあれば、長押しで `longPress` だけを走らせる（指を離したときの `action` は走らせない）。
/// 祖先の長押しを止めるだけのとき（[JsonUIPressPlan.swallowsLongPress]）は、長押しを受け止めるだけで、指を離せば `action` が走る。
struct JsonUILongPressButton<Label: View>: View {
    let plan: JsonUIPressPlan
    let action: () -> Void
    let longPress: () -> Void
    @ViewBuilder let label: () -> Label
    /// 長押しが走った後の、指を離したときのタップを捨てる印。
    @State private var pressedLong = false

    var body: some View {
        if plan.longPress || plan.swallowsLongPress {
            SwiftUI.Button {
                if pressedLong {
                    pressedLong = false
                } else {
                    action()
                }
            } label: { label() }
                // 押し始めで印を消す（長押しの後、ボタンの外で指を離してタップが来なかったときに、次のタップを捨てない）。
                .simultaneousGesture(LongPressGesture().onChanged { _ in pressedLong = false }.onEnded { _ in
                    guard plan.longPress else { return }
                    pressedLong = true
                    jsonUILongPressFeedback()
                    longPress()
                })
        } else {
            SwiftUI.Button(action: action, label: label)
        }
    }
}

/// 長押しが決まったときの軽い振動（iOS だけ。Android の長押しの振動と同じ役）。
@MainActor
func jsonUILongPressFeedback() {
    #if os(iOS)
    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    #endif
}

/// 枠全体を押せるノードで、読み上げの既定の操作（ダブルタップ・`accessibilityActivate()`）でも `onTap` を走らせる。指の位置で押す
/// `onTapGesture` だけだと、読み上げの操作では押せない（Android の clickable の読み上げの操作と同じにする。#1254）。
/// 読み上げの指定（`jsonUIAccessibility`）より外に掛ける：`accessibilityLabel` のあるノードは子孫を捨てた新しい要素になり、
/// 内側に掛けた操作は消えるため。
struct JsonUITapAccessibilityAction: ViewModifier {
    let plan: JsonUIPressPlan
    let tap: () -> Void

    @ViewBuilder
    func body(content: Content) -> some View {
        if plan.framePressable {
            content.accessibilityAction { if plan.tap { tap() } }
        } else {
            content
        }
    }
}
#endif
