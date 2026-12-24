#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// `pager`（仕様 14.3 節）。1 項目を 1 ページとして、`template` を `item`・`index` を足したスコープで描き、空なら `empty`。
/// 枠いっぱいのページを横にめくる。今のページは `bind` の値（`SduiComponent.Pager.page`）で、値が変わればそのページへ動かし、
/// めくって止まったページが値と違えば `commit` で書く（`onChange` も `commit` の側で実行する）。
/// 点（ページの印）は今の選択（動いている間は行き先）のページを濃くし、下の中央に重ねる（ページが 2 つ以上で `showsIndicator` のとき）。
struct SduiPagerView: View {
    let node: SduiNode
    let location: String
    let locals: [String: JsonValue]
    let itemKeys: [String]
    let context: SduiRenderContext
    let pager: SduiComponent.Pager
    /// `bind` の値から決めたページ。
    let page: Int
    /// 今の Store の `bind` の値（めくったときに、描き直しを待たずに読む）。
    let latestValue: () -> JsonValue
    let commit: (Int) -> Void

    @State private var selection: Int

    init(
        node: SduiNode, location: String, locals: [String: JsonValue], itemKeys: [String], context: SduiRenderContext,
        pager: SduiComponent.Pager, page: Int, latestValue: @escaping () -> JsonValue, commit: @escaping (Int) -> Void
    ) {
        self.node = node
        self.location = location
        self.locals = locals
        self.itemKeys = itemKeys
        self.context = context
        self.pager = pager
        self.page = page
        self.latestValue = latestValue
        self.commit = commit
        _selection = State(initialValue: page)
    }

    var body: some View {
        if pager.entries.isEmpty {
            if let empty = node.slots["empty"] {
                // 入れ物で包み、空の部品が付ける layoutValue（panel の「並べ方の外」など）を pager の外へ出さない（#481 と同じ形）。
                ZStack(alignment: .topLeading) {
                    AnyView(SduiNodeView(node: empty, location: "\(location).empty", locals: locals, itemKeys: itemKeys, context: context))
                }
            }
        } else if let template = node.slots["template"] {
            pages(template)
                .overlay(alignment: .bottom) { indicator }
                // 項目が空から入ったときも、Store の値のページから始める（Compose と同じ）。
                // bind が無ければ page はいつも 0 なので合わせない（別の画面から戻っても onAppear は走る。めくったページのまま）。
                .onAppear { if pager.bind != nil, selection != page { selection = page } }
                .onChange(of: page) { newPage in
                    // Store の値が変わったら、そのページへ動かす（めくって書いた値なら同じなので動かない）。
                    if selection != newPage { withAnimation { selection = newPage } }
                }
                // 項目が減ったら、今のページを最後のページに収める（bind が無いときも。Compose と同じ）。
                .onChange(of: pager.entries.count) { count in
                    // 新しい数は引数から取る（`onChange` の閉包は前の描画の `self` を持つ）。
                    let current = Self.clamped(selection, count: count)
                    if selection != current { selection = current }
                }
        }
    }

    @ViewBuilder
    private func pages(_ template: SduiNode) -> some View {
        #if os(iOS) || os(tvOS) || os(visionOS)
        let binding = Binding<Int>(
            get: { current },
            set: { newPage in
                selection = newPage
                // めくって止まったページを書くか、コアの settle で決める（bind が無い・今の値と同じなら書かない）。
                let count = pager.entries.count
                guard let written = SduiComponent.Pager.settle(newPage, value: latestValue(), count: count, bound: pager.bind != nil)
                else { return }
                commit(written)
                // onChange が値を書き戻したとき・書けなかったときは、Store の値のページへ戻す（表示と Store をずらさない。Compose と同じ）。
                let now = SduiComponent.Pager.page(of: latestValue(), count: count, location: "", report: nil)
                if now != written { withAnimation { selection = now } }
            }
        )
        TabView(selection: binding) {
            ForEach(pager.entries) { entry in
                pageView(template, entry).tag(entry.index)
            }
        }
        .tabViewStyle(.page(indexDisplayMode: .never))
        #else
        // macOS にはページの TabView が無いので、今のページだけを描く（めくれない）。ZStack で包み、ページ（テンプレートの
        // ノード）が付ける並べ方の値（SduiStretchKey など。内側が勝つ）が、pager の値を上書きしないようにする。
        ZStack {
            if let entry = pager.entries.first(where: { $0.index == current }) {
                pageView(template, entry)
            }
        }
        #endif
    }

    /// 今のページ（項目の範囲に収めたもの）。
    private var current: Int { Self.clamped(selection, count: pager.entries.count) }

    private static func clamped(_ page: Int, count: Int) -> Int { min(max(page, 0), max(count - 1, 0)) }

    private func pageView(_ template: SduiNode, _ entry: SduiListEntry) -> some View {
        AnyView(SduiNodeView(
            node: template,
            location: "\(location).template",
            locals: locals.merging(entry.locals) { _, inner in inner },
            itemKeys: itemKeys + [entry.key],
            context: context
        ))
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    @ViewBuilder
    private var indicator: some View {
        if pager.showsIndicator, pager.entries.count >= 2 {
            HStack(spacing: Self.dotGap) {
                ForEach(0..<pager.entries.count, id: \.self) { index in
                    Circle()
                        .fill(index == current ? pager.indicatorActiveColor.swiftUI : pager.indicatorColor.swiftUI)
                        .frame(width: Self.dot, height: Self.dot)
                }
            }
            .padding(.bottom, Self.margin)
            .accessibilityHidden(true)
        }
    }

    /// 点の直径・間隔・下の余白（pt / dp。Compose と同じ）。
    private static let dot: CGFloat = 8
    private static let dotGap: CGFloat = 8
    private static let margin: CGFloat = 8
}
#endif
