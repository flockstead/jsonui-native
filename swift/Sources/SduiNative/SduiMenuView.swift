#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// `button`・`icon` の `menu`（仕様 13 節）の中身。項目を JSON の順に並べ、選ばれたら `select` に添字を渡す。
/// 項目の文字は描くたびに評価する。アイコンはアプリの絵（`.sduiIcons`）を先に引き、無ければ SF Symbols、
/// どちらにも無い名前は文字だけにする。
struct SduiMenuItems: View {
    let items: [SduiMenuItem]
    let scope: SduiScope
    /// ノードの `menu` の場所（`body.menu` など）。
    let location: String
    let report: SduiIssueReporter?
    let select: (Int) -> Void
    @Environment(\.sduiIcons) private var custom

    var body: some View {
        ForEach(Array(items.enumerated()), id: \.offset) { i, item in
            let title = item.title(in: scope, report: report, location: "\(location).\(i)")
            SwiftUI.Button(role: item.role == .destructive ? .destructive : nil) {
                select(i)
            } label: {
                if let image = image(item.icon) {
                    SwiftUI.Label { SwiftUI.Text(verbatim: title) } icon: { image }
                } else {
                    SwiftUI.Text(verbatim: title)
                }
            }
        }
    }

    private func image(_ name: String?) -> Image? {
        guard let name else { return nil }
        // 名前は正規化せず、コードポイントの並びで引く（icon と同じ。仕様 13.5 節）。
        if let app = custom[Array(name.unicodeScalars)] { return app.renderingMode(.template) }
        return SduiBuiltInIcons.symbol(for: name).map { Image(systemName: $0) }
    }
}

/// 項目があれば、中身をメニューを開くボタンにする（`icon` の枠全体。`button` はノードの側で `Menu` にする）。
struct SduiMenuTarget: ViewModifier {
    let items: [SduiMenuItem]
    let scope: SduiScope
    let location: String
    let report: SduiIssueReporter?
    /// 祖先に長押しがあるとき、長押しを受け止めて外へ渡さない（入れ子では内側だけが走る。仕様 13 節）。
    let swallowsLongPress: Bool
    let select: (Int) -> Void

    func body(content: Content) -> some View {
        if items.isEmpty {
            content
        } else {
            Menu {
                SduiMenuItems(items: items, scope: scope, location: location, report: report, select: select)
            } label: {
                content.contentShape(Rectangle())
            }
            .menuStyle(.button)
            .buttonStyle(SduiButtonStyle())
            .modifier(SduiSwallowLongPress(active: swallowsLongPress))
        }
    }
}

/// 祖先の長押し（`onLongPress`）に取られないように、長押しを受け止めるだけのジェスチャを足す（`SduiLongPressButton` と同じやり方）。
struct SduiSwallowLongPress: ViewModifier {
    let active: Bool

    func body(content: Content) -> some View {
        if active {
            content.simultaneousGesture(LongPressGesture())
        } else {
            content
        }
    }
}
#endif
