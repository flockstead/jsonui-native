#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// `panel` を置いた場所の、大きさ 0 の目印。開いている間だけ、窓全体に重ねてパネルを出す（仕様 13 節）。
///
/// - 下から出るシート（`bottom`）は SwiftUI の `sheet`。高さは中身の高さ（`presentationDetents` の `height`）。
/// - 横から出る引き出し（`start`・`end`）は、iOS では動きなしの `fullScreenCover` の上に、自前の幕と滑る引き出しを描く。
///   macOS には全画面の重ねが無いので、シートで出す。
///
/// 開いているかは [isOpen]（`bind` の値）だけで決める。利用者が閉じたら [dismiss] を呼ぶ（`false` を書くかは呼んだ側が決める）。
struct SduiPanelHost<Content: View>: View {
    let edge: SduiPanelEdge
    /// シート・引き出しの地の色（`nil` は OS の地）。
    var ground: Color? = nil
    let isOpen: Bool
    let dismiss: () -> Void
    @ViewBuilder let content: () -> Content
    @Environment(\.sduiTabSelected) private var tabSelected
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.sduiSystemTypeSize) private var systemTypeSize

    var body: some View {
        Color.clear
            .frame(width: 0, height: 0)
            .accessibilityHidden(true)
            // 選んでいないタブの画面のパネルは出さない（新しいタブの上に残さない）。開いたままなら、そのタブに戻ったときに開き直すので、
            // 引っ込めたことを利用者が閉じたことにはしない（仕様 13 節）。
            .modifier(SduiPanelPresenter(
                edge: edge, ground: ground, isOpen: isOpen && tabSelected, dismiss: { if tabSelected { dismiss() } },
                // 重ねて出す中身にも、開いた所の textScaling を引き継ぐ（仕様 12 節）。
                content: { content().modifier(SduiKeepTextScaling(typeSize: typeSize, system: systemTypeSize)) }
            ))
    }
}

private struct TabSelectedKey: EnvironmentKey {
    static let defaultValue = true
}

extension EnvironmentValues {
    /// 画面が、選んでいるタブのものか（`SduiTabHost` が渡す。タブの外なら真）。
    var sduiTabSelected: Bool {
        get { self[TabSelectedKey.self] }
        set { self[TabSelectedKey.self] = newValue }
    }
}

/// パネルを出す辺ごとに、出し方を選ぶ。
private struct SduiPanelPresenter<Panel: View>: ViewModifier {
    let edge: SduiPanelEdge
    let ground: Color?
    let isOpen: Bool
    let dismiss: () -> Void
    let content: () -> Panel

    func body(content base: Content) -> some View {
        #if os(iOS)
        if edge == .bottom {
            base.modifier(SduiSheetPresenter(isOpen: isOpen, dismiss: dismiss) { SduiPanelSheet(ground: ground, content: content) })
        } else {
            base.modifier(SduiDrawerPresenter(edge: edge, ground: ground, isOpen: isOpen, dismiss: dismiss, content: content))
        }
        #else
        // macOS には払う操作が無いので、Esc でも閉じる。
        base.modifier(SduiSheetPresenter(isOpen: isOpen, dismiss: dismiss) {
            SduiPanelSheet(ground: ground, content: content).onExitCommand { dismiss() }
        })
        #endif
    }
}

/// シートを出し入れし、利用者が閉じたときだけ [dismiss] を呼ぶ。
///
/// SwiftUI は、こちらから引っ込めた（`isOpen` が偽になった）シートが閉じ終わったときも `false` を書く。選んでいないタブのパネルを
/// 引っ込めた後、閉じ終わる前にそのタブへ戻ると、その `false` は利用者が閉じたのと見分けられない。そこで、出しているつもりの間
/// （`presented`）に来た `false` だけを利用者の操作とし、引っ込めたシートが閉じ終わるまでは開き直さない。
private struct SduiSheetPresenter<Sheet: View>: ViewModifier {
    let isOpen: Bool
    let dismiss: () -> Void
    @ViewBuilder let sheet: () -> Sheet
    /// シートを出しているつもりか。
    @State private var presented = false
    /// シートの中身が出てから、閉じ終わるまで真。
    @State private var onScreen = false
    /// 利用者が閉じてから、`isOpen` が偽になるか閉じ終わるまで真（`bind` の `false` が描き直しに届く前に、古い `isOpen` で開き直さない）。
    @State private var dismissed = false
    /// 閉じ終わるのを待つ仕事（開いた・合図が来て待ち直すときは取り消す）。
    @State private var closing: Task<Void, Never>?
    /// 閉じ終わった回数（閉じ終わったときに、開いたままのはずなら開き直すきっかけ）。
    @State private var closings = 0

    func body(content base: Content) -> some View {
        base
            .sheet(isPresented: Binding(get: { presented }, set: { if !$0 { systemClosed() } }), onDismiss: signaled) {
                sheet().onAppear { onScreen = true }
            }
            .onAppear { update(isOpen) }
            .onChange(of: isOpen) { update($0) }
            .onChange(of: closings) { _ in update(isOpen) }
    }

    private func update(_ open: Bool) {
        if !open {
            dismissed = false
            guard presented else { return }
            presented = false
            // 合図（`false` か `onDismiss`）が来なくても、開けないまま止まらない。
            finish(after: 1000)
        } else if !onScreen, !dismissed {
            closing?.cancel()
            presented = true
        }
    }

    /// SwiftUI が `false` を書いた。出しているつもりなら利用者が閉じた。
    private func systemClosed() {
        guard presented else { return signaled() }
        presented = false
        dismissed = true
        finish(after: 1000)
        dismiss()
    }

    /// 閉じ終わった合図。`false` と `onDismiss` のどちらが先に来るかは決まっていないので、少し待って両方を受けてから終わりにする。
    /// 利用者が閉じたときは、`bind` の `false` が描き直しに届くのも待つ。
    private func signaled() {
        guard !presented else { return }
        finish(after: dismissed ? 500 : 100)
    }

    private func finish(after milliseconds: Int) {
        closing?.cancel()
        closing = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(milliseconds))
            guard !Task.isCancelled else { return }
            onScreen = false
            dismissed = false
            closings += 1
        }
    }
}

/// 下から出るシートの中身。高さは中身の高さ（測ってから `height` の止まり位置にする）。窓より高い分は切り抜く。
private struct SduiPanelSheet<Content: View>: View {
    let ground: Color?
    let content: () -> Content
    @StateObject private var measured = SduiPanelHeight()

    var body: some View {
        SduiIdealHeightLayout(report: { [measured] height in
            // 同じ高さなら何もしない（置くたびに書き直しを積まない）。
            guard abs(height - measured.reported) >= 0.5 else { return }
            measured.reported = height
            Task { @MainActor in measured.update(height) }
        }) {
            // 中身は掴むところの下から始める（上端から 48。Android の Material 3 のドラッグハンドルの領域と同じ）。
            content().padding(.top, SduiPanelLayout.sheetContentTop)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .clipped()
        // 地の色はシート全体（掴むところの領域・ホームの帯の下まで）に塗る。シートの角は OS が切る。
        .background { if let ground { ground.ignoresSafeArea() } }
        // 測る前（0）は止まり位置を作らない（高さ 0 のシートを出さない）。
        .presentationDetents(measured.height > 0 ? [.height(measured.height)] : [.medium])
        .presentationDragIndicator(.visible)
    }
}

/// パネルの寸法で、両 OS でそろえるもの。
enum SduiPanelLayout {
    /// 下から出るシートの、上端から中身までの長さ（掴むところの領域）。
    static let sheetContentTop: CGFloat = 48
}

/// シートの中身の、高さの制約が無いときの高さ。
@MainActor
private final class SduiPanelHeight: ObservableObject {
    @Published private(set) var height: CGFloat = 0
    /// 最後に知らせた高さ（置くときに読み書きする。`height` を書く前に同じ値を何度も送らないため）。
    nonisolated(unsafe) var reported: CGFloat = 0

    func update(_ value: CGFloat) {
        // 測るたびに書くと描き直しが続くので、変わったときだけ書く。
        guard value.isFinite, value > 0, abs(value - height) >= 0.5 else { return }
        height = value
    }
}

/// 中身を、置く幅・高さの制約なしで測った高さを [report] で知らせ、自分は与えられた高さ（中身の高さまで）に収めて置く。
/// 中身の `scroll` は収めた高さでスクロールする（高さの制約なしで置くと、`scroll` が中身の高さまで伸びて動かない）。
private struct SduiIdealHeightLayout: Layout {
    let report: (CGFloat) -> Void

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let child = subviews.first else { return .zero }
        let ideal = child.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil))
        let height = proposal.height.map { min(ideal.height, $0) } ?? ideal.height
        return CGSize(width: proposal.width ?? ideal.width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let child = subviews.first else { return }
        // 知らせるのは、確かな幅で置くときだけ（測るだけの問い合わせの幅 nil・0 の高さで止まり位置を揺らさない）。
        report(child.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil)).height)
        child.place(at: bounds.origin, anchor: .topLeading, proposal: ProposedViewSize(bounds.size))
    }
}

#if os(iOS)
/// 横から出る引き出しを、動きなしの全画面の重ねで出す。閉じるときは、引き出しが滑って出ていってから重ねを外す。
private struct SduiDrawerPresenter<Panel: View>: ViewModifier {
    let edge: SduiPanelEdge
    let ground: Color?
    let isOpen: Bool
    let dismiss: () -> Void
    let content: () -> Panel
    /// 重ねを出しているか（閉じる動きの間は、`isOpen` が偽でも出したまま）。
    @State private var presented = false

    func body(content base: Content) -> some View {
        base
            .fullScreenCover(isPresented: Binding(get: { presented }, set: { if !$0 { setPresented(false) } })) {
                SduiDrawer(edge: edge, ground: ground, isOpen: isOpen, dismiss: dismiss, closed: { setPresented(false) }, content: content)
                    .background(SduiClearPresentationBackground())
            }
            .onAppear { if isOpen { setPresented(true) } }
            .onChange(of: isOpen) { open in if open { setPresented(true) } }
    }

    /// 全画面の重ねの出し入れには、OS の下から上がる動きを付けない（引き出しは自分で滑らせる）。
    private func setPresented(_ value: Bool) {
        guard presented != value else { return }
        var transaction = Transaction()
        transaction.disablesAnimations = true
        withTransaction(transaction) { presented = value }
    }
}

/// 全画面の重ねの地を透明にする（iOS 16.4 からは `presentationBackground`。それより前は UIKit の地を透明にする）。
private struct SduiClearPresentationBackground: View {
    var body: some View {
        if #available(iOS 16.4, *), !SduiOldOS.forced {
            Color.clear.presentationBackground(.clear)
        } else {
            ClearHostingBackground()
        }
    }

    private struct ClearHostingBackground: UIViewRepresentable {
        func makeUIView(context: Context) -> UIView { ClearingView() }
        func updateUIView(_ uiView: UIView, context: Context) {}
    }

    /// 窓に入ったときに、全画面の重ねの器（窓の手前まで）の地を透明にする。窓の地は変えない。
    private final class ClearingView: UIView {
        override func didMoveToWindow() {
            super.didMoveToWindow()
            var current = superview
            while let next = current, !(next is UIWindow) {
                next.backgroundColor = .clear
                current = next.superview
            }
        }
    }
}

/// しまっている途中の引き出しの数。引き出しは自前の動きなので、OS の `isBeingDismissed` では分からない（共有シートが、閉じ終わるのを待つ）。
@MainActor
enum SduiDrawerClosing {
    static var count = 0
}

/// 幕と、書き始め側・書き終わり側から滑る引き出し。幕を押す・引き出しを出てきた辺へ払う・読み上げの「戻る」で [dismiss]。
/// [isOpen] が偽になったら滑って出ていき、出きったら [closed]。
private struct SduiDrawer<Panel: View>: View {
    let edge: SduiPanelEdge
    let ground: Color?
    let isOpen: Bool
    let dismiss: () -> Void
    let closed: () -> Void
    let content: () -> Panel

    @State private var shown = false
    @State private var dragged: CGFloat = 0
    /// 開いた回数。閉じる動きの途中で開き直しても、中身を作り直して `onAppear` を実行する（「開くたびに」）。
    @State private var openings = 0
    /// 閉じる動きを待って重ねを外す仕事（また開いた・また閉じたら取り消す）。
    @State private var closing: Task<Void, Never>?

    private static var duration: Double { 0.25 }

    var body: some View {
        GeometryReader { proxy in
            let window = proxy.size.width + proxy.safeAreaInsets.leading + proxy.safeAreaInsets.trailing
            let width = CGFloat(SduiComponent.Panel.drawerWidth(windowWidth: Double(window)))
            // 引き出しが隠れる向き（書き始め側が -1）。offset と払う量はどちらも書字方向に合わせて鏡写しになる座標で読むので、
            // 右から左に書くときも同じ符号でよい（start は右から出る）。
            let hidingSign: CGFloat = edge == .start ? -1 : 1
            ZStack(alignment: edge == .start ? .leading : .trailing) {
                Color.black
                    .opacity(shown ? 0.32 * (1 - min(1, dragged / max(width, 1))) : 0)
                    .ignoresSafeArea()
                    .contentShape(Rectangle())
                    .onTapGesture { dismiss() }
                    .accessibilityHidden(true)
                content()
                    .id(openings)
                    .frame(width: width, alignment: .topLeading)
                    .frame(maxHeight: .infinity, alignment: .top)
                    // 中身は引き出しの枠で切り、地の色は安全領域の外（状態バー・ホームの帯）まで塗る。
                    .clipped()
                    .background((ground ?? Color(uiColor: .systemBackground)).ignoresSafeArea())
                    .offset(x: hidingSign * (shown ? dragged : width + proxy.safeAreaInsets.leading + proxy.safeAreaInsets.trailing))
                    // 中の縦の scroll・ボタンを止めないよう、横に動かしたときだけ払う量にする（Android の横だけの draggable と同じ）。
                    .simultaneousGesture(
                        DragGesture(minimumDistance: 10)
                            .onChanged { value in
                                guard abs(value.translation.width) > abs(value.translation.height) else { return }
                                dragged = max(0, value.translation.width * hidingSign)
                            }
                            .onEnded { value in
                                let distance = max(value.translation.width * hidingSign, value.predictedEndTranslation.width * hidingSign)
                                if dragged > 0, distance > width / 3 {
                                    dismiss()
                                }
                                withAnimation(.easeOut(duration: Self.duration)) { dragged = 0 }
                            }
                    )
                    .accessibilityAddTraits(.isModal)
                    .accessibilityAction(.escape) { dismiss() }
            }
        }
        .onAppear {
            slide(to: isOpen)
            if !isOpen { closed() }
        }
        .onChange(of: isOpen) { isOpen in
            closing?.cancel()
            closing = nil
            if isOpen { openings += 1 }
            slide(to: isOpen)
            guard !isOpen else { return }
            SduiDrawerClosing.count += 1
            closing = Task { @MainActor in
                defer { SduiDrawerClosing.count -= 1 }
                if !SduiMotion.pausedForScreenshots {
                    try? await Task.sleep(nanoseconds: UInt64(Self.duration * 1_000_000_000))
                }
                // 待つ間にまた開いた・閉じ直したら、この仕事は外さない。
                guard !Task.isCancelled else { return }
                closed()
                // SwiftUI が重ねを外し終えるまで、閉じている途中とみなす（取り消された仕事も、最後に必ず数を戻す）。
                try? await Task.sleep(for: .milliseconds(100))
            }
        }
    }

    /// 引き出しを出す・しまう（スクショのテストでは動かさない）。
    private func slide(to open: Bool) {
        if SduiMotion.pausedForScreenshots {
            shown = open
        } else {
            withAnimation(open ? .easeOut(duration: Self.duration) : .easeIn(duration: Self.duration)) { shown = open }
        }
    }
}
#endif
#endif
