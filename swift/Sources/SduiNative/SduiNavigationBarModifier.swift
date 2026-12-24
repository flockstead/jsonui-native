#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// 画面ドキュメントの `navigation`（仕様 1.4 節）を、iOS の標準のナビゲーションバーに出す。
///
/// SwiftUI では画面の中から `navigationTitle`・`toolbar` でバーを決めるので、`SduiView` が自分に付ける
/// （`NavigationStack` の中に置けばそのバーに出る。外なら何も起きない）。Compose には同じ仕組みが無いので、
/// `SduiNavigationBarState` で外に渡す（両方とも、評価した `SduiNavigationBar` を描く）。
///
/// - iOS だけ（macOS などでは何も付けない）。
/// - `navigation` の無い画面には何も付けない（アプリが付けたタイトル・ボタンはそのまま）。
/// - `navigation` のある画面はタイトルを持つ（`title` が無いときは空のタイトル。式の値でタイトルの有無が変わっても、
///   画面の中身を作り直さないように同じ形で付ける）。
/// - `barStyle` はバーの背景の出し方（`standard` はいつも出す・`transparent` はいつも透かす・`scrollEdge` は中のスクロールが
///   先頭にある間だけ透かす。骨格の `navigationBar` の背景の出し方より画面の指定が勝つ）。`automatic` は何も掛けない。
/// - `titleDisplay` はタイトルの出し方（`inline` は小さなタイトル・`large` は大きなタイトルで、中のスクロールで縮む）。書かないときも
///   `inline` を掛ける（OS の既定では最初の画面が大きなタイトルになり、Android と違ってしまう。画面の中から掛けるので、アプリの指定より勝つ）。
/// - `bar: hidden` はバーを隠し、`back: hidden` は戻るボタンを隠す（iOS の標準のバーでは、スワイプで戻る操作も止まる。仕様 1.4 節）。
/// - `actions` は右側に並びどおりにボタンで出し、押すとその画面の `onTap` を実行する。`icon` を引ければアイコン（アプリの絵か
///   SF Symbols。`icon` の部品と同じ引き方）で描き、`label` を読み上げの名前にする。`icon` が無い・引けないなら文字で描く。
///   `leadingActions` は左側に、戻る・閉じるボタンの後ろに同じ描き方で出す。
/// - `titleImage` は題の代わりの画像を、画面の `imageProvider` でバーの真ん中に描く（`imageProvider` が無ければ題の文字）。
/// - `search` はタイトルの下にいつも出す検索欄（`searchable` の `navigationBarDrawer(displayMode: .always)`）。打った文字は
///   ``SduiNavigationSearchActions/input`` で `bind` に書き、確定キーで `onSubmit`、キャンセルで（OS が欄を空にした後に）`onCancel`
///   を実行する。`bar: hidden` の画面では出さない。
struct SduiNavigationBarModifier: ViewModifier {
    let bar: SduiNavigationBar?
    let onTap: @MainActor (SduiNavigationBar.Item) -> Void
    let search: SduiNavigationSearchActions
    @Environment(\.sduiIcons) private var custom
    @Environment(\.sduiNavigationBarContentColors) private var colors
    @Environment(\.sduiImageProvider) private var imageProvider
    @Environment(\.sduiNavigationClose) private var close

    @ViewBuilder
    func body(content: Content) -> some View {
        #if os(iOS)
        // 骨格の navigationBar.tint（仕様 18 節）は `NavigationStack` の `tint` でバーのボタンに掛かる。画面の中身には伝えず、
        // アプリの既定の色に戻す（バーのボタンは、この外で付ける `toolbar` が `NavigationStack` の色を受け継ぐ）。
        // 色を書かなければ何も掛けない（アプリが外で掛けた tint を消さない）。骨格を読み直さない限り枝は変わらない。
        if colors.tint != nil {
            withBar(content.tint(Color.accentColor))
        } else {
            withBar(content)
        }
        #else
        content
        #endif
    }

    #if os(iOS)
    @ViewBuilder
    private func withBar(_ content: some View) -> some View {
        if let bar {
            // バーを隠した画面は、`barStyle` によらず中の縦のスクロールを安全領域の上の線で切る（``SduiTopSafeAreaClip``。
            // Compose のスクロールは自分の枠で切るので、Android と同じ見え方になる。仕様 1.4 節）。ルートの背景で帯を塗るのは
            // 透かさない画面だけ（Android も `transparent`・`scrollEdge` では塗らない）。
            content
                .environment(\.sduiClipsTopSafeArea, bar.bar == .hidden)
                .environment(\.sduiExtendsBackgroundToTop, bar.paintsStatusBarBand)
                .navigationTitle(Text(verbatim: bar.title ?? ""))
                .modifier(HiddenParts(bar: bar.bar == .hidden, back: bar.back == .hidden))
                .modifier(BarBackground(style: bar.barStyle, largeTitle: bar.titleDisplay == .large))
                .modifier(TitleDisplay(display: bar.titleDisplay))
                .modifier(SearchField(search: bar.bar == .hidden ? nil : bar.search, actions: search))
                .modifier(TitleContent(
                    title: bar.title, image: bar.titleImage, color: bar.titleDisplay == .inline ? colors.title : nil, provider: imageProvider
                ))
                .toolbar {
                    // 左のボタンは、OS の戻るボタンの後ろに並べる（SwiftUI は戻るボタンを残して並べる）。閉じるボタン（×）は、ホストの
                    // `toolbar` との並び順を SwiftUI が決めていないので、左のボタンのある画面ではここで先頭に描く（``SduiNavigationPage``）。
                    ToolbarItemGroup(placement: .topBarLeading) {
                        if let close, bar.back != .hidden, !bar.leadingItems.isEmpty { SduiCloseButton(action: close) }
                        ForEach(bar.leadingItems, id: \.id) { button($0) }
                    }
                    ToolbarItemGroup(placement: .primaryAction) {
                        ForEach(bar.items, id: \.id) { button($0) }
                    }
                }
        } else {
            // navigation の無い画面・入れ子の画面は、ルートの背景を広げない（スクロールの切り方は外の画面のものを受け継ぐ）。
            content.environment(\.sduiExtendsBackgroundToTop, false)
        }
    }

    /// バーのボタン 1 つ（左右とも同じ描き方）。
    @ViewBuilder
    private func button(_ item: SduiNavigationBar.Item) -> some View {
        if let badge = item.badge {
            // アイコンは右上に重ね、文字のボタンは文字の後ろに並べる（文字に重ねると読めない）。読み上げは値として読む。
            Button { onTap(item) } label: {
                if let image = image(item.icon) {
                    image.overlay(alignment: .topTrailing) {
                        SduiBarBadge(text: badge, overlaps: true).alignmentGuide(.top) { $0.height / 2 }
                    }
                } else {
                    HStack(spacing: 4) {
                        Text(verbatim: item.label)
                        SduiBarBadge(text: badge, overlaps: false)
                    }
                }
            }
            .accessibilityLabel(Text(verbatim: item.label))
            .accessibilityValue(Text(verbatim: badge))
        } else if let image = image(item.icon) {
            Button { onTap(item) } label: { image }
                .accessibilityLabel(Text(verbatim: item.label))
        } else {
            Button { onTap(item) } label: { Text(verbatim: item.label) }
        }
    }

    /// ボタンのアイコン。名前は正規化せず、コードポイントの並びで引く（`icon` の部品・メニューと同じ。仕様 13.5 節）。
    private func image(_ name: String?) -> Image? {
        guard let name else { return nil }
        if let app = custom[Array(name.unicodeScalars)] { return app.renderingMode(.template) }
        return SduiBuiltInIcons.symbol(for: name).map { Image(systemName: $0) }
    }
    #endif
}


#if os(iOS)
/// バーのボタンのバッジ（仕様 1.4 節）。空文字は印（点）だけ、それ以外はその文字を赤い丸に白で描く（OS のタブのバッジに合わせる）。
private struct SduiBarBadge: View {
    let text: String
    /// アイコンの右上に重ねるか（真なら中心を角に合わせる）。
    let overlaps: Bool

    var body: some View {
        if text.isEmpty {
            Circle().fill(Color.red).frame(width: 8, height: 8).alignmentGuide(.trailing) { overlaps ? $0.width / 2 : $0[.trailing] }
        } else {
            Text(verbatim: text)
                .font(.caption2.weight(.semibold))
                .monospacedDigit()
                .lineLimit(1)
                .foregroundStyle(.white)
                .padding(.horizontal, 4)
                .frame(minWidth: 16, minHeight: 16)
                .background(Capsule().fill(Color.red))
                .fixedSize()
                .alignmentGuide(.trailing) { overlaps ? $0.width / 2 : $0[.trailing] }
        }
    }
}
#endif

/// 骨格の `navigationBar` のボタンと題の色（仕様 18 節）。`SduiTabHost` が画面に渡す。どちらも `nil` なら OS の色。
struct SduiNavigationBarContentColors {
    /// バーのボタン（戻る・閉じる・`actions`）の色。
    var tint: Color?
    /// 題の文字の色。
    var title: Color?
}

private struct NavigationBarContentColorsKey: EnvironmentKey {
    static let defaultValue = SduiNavigationBarContentColors()
}

extension EnvironmentValues {
    /// 骨格の `navigationBar` のボタンと題の色（無ければどちらも `nil`）。
    var sduiNavigationBarContentColors: SduiNavigationBarContentColors {
        get { self[NavigationBarContentColorsKey.self] }
        set { self[NavigationBarContentColorsKey.self] = newValue }
    }
}

/// バーの検索欄（仕様 1.4 節の `search`）の入力・確定・打ち消しを、画面のモデルに渡す。
struct SduiNavigationSearchActions {
    /// 欄の今の文字（`bind` の今の値。Store から読むので、書いた直後でも古い値を返さない）。
    let current: @MainActor (SduiNavigationBar.Search) -> String
    /// 欄に文字が打たれた（`bind` の今の値と違えば書いて `onChange`）。
    let input: @MainActor (String, SduiNavigationBar.Search) -> Void
    /// 確定キー（検索）が押された（`onSubmit`）。
    let submit: @MainActor (SduiNavigationBar.Search) -> Void
    /// 打ち消した（欄を空にした後で `onCancel`）。
    let cancel: @MainActor (SduiNavigationBar.Search) -> Void
}

#if os(iOS)
/// バーの検索欄。`search` の有無は `bind` が読めるかで決まり、ドキュメントの中で変わらないので、条件で付けても中身は作り直さない。
///
/// キャンセルは、OS が欄を空にして（結んだ値に空を書く。`bind` に書いて `onChange`）検索を終えた（`isSearching` が偽になった）
/// ところで `onCancel` を実行する。`isSearching` は `searchable` を掛けた中でだけ読めるので、中身の背景に見張りを置く。
private struct SearchField: ViewModifier {
    let search: SduiNavigationBar.Search?
    let actions: SduiNavigationSearchActions

    @ViewBuilder
    func body(content: Content) -> some View {
        if let search {
            content
                .background(SearchBarExpander())
                .background(SearchEndWatcher { actions.cancel(search) })
                .searchable(
                    // 欄の文字は Store から読む（書いた後、バーを評価し直す前に読まれても、打った文字を戻さない）。
                    text: Binding(get: { actions.current(search) }, set: { actions.input($0, search) }),
                    placement: .navigationBarDrawer(displayMode: .always),
                    prompt: Text(verbatim: search.placeholder)
                )
                .onSubmit(of: .search) { actions.submit(search) }
        } else {
            content
        }
    }
}

/// 開いたときのバーの高さを、検索欄の分まで広げ直す。
///
/// 大きいタイトルと常に出す検索欄を持つ画面は、開いた瞬間の中身の描き方しだいで、検索欄の分だけ縮んだバー（本文が 52pt 上がる）で
/// 出ることがある。画面に乗った直後に一度だけバーの高さを測り直して、いつも広い形（タイトルと検索欄が両方見える）で始める。
/// スクロールで縮めた後には触らない（一度だけ）。
private struct SearchBarExpander: UIViewRepresentable {
    func makeUIView(context: Context) -> ExpanderView { ExpanderView() }
    func updateUIView(_ view: ExpanderView, context: Context) {}

    final class ExpanderView: UIView {
        private var expanded = false

        override init(frame: CGRect) {
            super.init(frame: frame)
            isUserInteractionEnabled = false
        }

        required init?(coder: NSCoder) { nil }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            guard !expanded, window != nil else { return }
            expanded = true
            DispatchQueue.main.async { [weak self] in
                var responder: UIResponder? = self
                while let next = responder?.next {
                    if let controller = next as? UIViewController, let navigation = controller.navigationController {
                        navigation.navigationBar.sizeToFit()
                        return
                    }
                    responder = next
                }
            }
        }
    }
}

/// 検索が終わった（キャンセルした）ことを見張る。画面が出ている間だけ見る（検索中に画面を閉じた・タブを替えたときに
/// `isSearching` が偽になっても、打ち消しにしない。Android の ← を押したときだけと同じ）。
private struct SearchEndWatcher: View {
    let onEnd: @MainActor () -> Void
    @Environment(\.isSearching) private var isSearching
    @State private var shown = false

    var body: some View {
        Color.clear
            .accessibilityHidden(true)
            .onAppear { shown = true }
            .onDisappear { shown = false }
            .onChange(of: isSearching) { if !$0, shown { onEnd() } }
    }
}

/// バーの背景の出し方（仕様 1.4 節の `barStyle`）。画面の中から `.visible`・`.hidden` を掛け、外で
/// ``SwiftUI/View/sduiNavigationBarBackground(_:)`` を掛けた側にも同じ出し方を伝える（SwiftUI では外で掛けた出し方が勝つ）。
/// `scrollEdge` は、中の縦のスクロールが先頭から動いたかを自分で測って切り替える（``SduiScrollEdgeState``）。
/// `barStyle` は式を書けず、ドキュメントの中で変わらないので、条件で付けても中身は作り直さない。
///
/// 大きなタイトルの画面（`titleDisplay: large`）では、`transparent` のほかは `.automatic` を掛け、背景の出し方を OS に任せる
/// （大きなタイトルが出ている間は透かし、縮みきったら背景を付ける）。iOS 26 以降は大きなタイトルをバーの背景の下に描くので、
/// `.visible` で色の背景を出し続けると、大きなタイトルの文字が背景に隠れる（場所だけ空く）。`scrollEdge` もこの出し方と同じになる。
private struct BarBackground: ViewModifier {
    let style: SduiNavigation.BarStyle
    let largeTitle: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
        if largeTitle, style != .transparent {
            content.modifier(RequestBackground(visibility: .automatic))
        } else {
            styled(content)
        }
    }

    @ViewBuilder
    private func styled(_ content: Content) -> some View {
        switch style {
        case .automatic: content.modifier(RequestBackground(visibility: nil))
        case .standard: content.modifier(RequestBackground(visibility: .visible))
        case .transparent:
            content.modifier(RequestBackground(visibility: .hidden)).environment(\.sduiHidesTopScrollEdgeEffect, true)
        case .scrollEdge:
            content.modifier(ScrollEdgeBackground()).environment(\.sduiHidesTopScrollEdgeEffect, true)
        }
    }
}

/// `scrollEdge` のバー。中のスクロールが潜ったら背景を出し、先頭にある間は透かす。
private struct ScrollEdgeBackground: ViewModifier {
    @StateObject private var edge = SduiScrollEdgeState()

    func body(content: Content) -> some View {
        content
            .environment(\.sduiScrollEdge, edge)
            .modifier(RequestBackground(visibility: edge.scrolled ? .visible : .hidden))
    }
}

/// 画面の求める出し方を、画面の中で掛け、外の入れ物にも書く（`nil` は掛けずに、外に「決めない」と伝える）。
private struct RequestBackground: ViewModifier {
    let visibility: Visibility?
    @Environment(\.sduiBarBackground) private var outer

    @ViewBuilder
    func body(content: Content) -> some View {
        let requested = content
            .onAppear { outer?.request(visibility) }
            .onChange(of: visibility) { outer?.request($0) }
        if let visibility {
            requested.toolbarBackground(visibility, for: .navigationBar)
        } else {
            requested
        }
    }
}

/// バーの真ん中に描く題。どちらも無ければ何も足さず、OS の題（`navigationTitle`。戻るボタンの名前・読み上げのためにいつも付ける）に任せる。
///
/// - 題の画像（仕様 1.4 節の `titleImage`）: `imageProvider` で、高さ ``SduiNavigationBar/TitleImage/maxHeight`` までに描く。
/// - 題の色（仕様 18 節の `navigationBar.title`）: 小さなタイトルの画面だけ、その色で題を描く（OS のタイトルと同じ文字の大きさ・太さ）。
///   大きなタイトルの画面（`titleDisplay: large`）は OS の色のまま（仕様 8 節の既知の差）。
///
/// 画像の URL・題は式で変わるので、有無は `toolbar` の中で分ける（外で分けると、変わったときに画面の中身を作り直してしまう）。
private struct TitleContent: ViewModifier {
    let title: String?
    let image: SduiNavigationBar.TitleImage?
    let color: Color?
    let provider: SduiImageProvider?

    func body(content: Content) -> some View {
        content.toolbar {
            if let image, let provider {
                ToolbarItem(placement: .principal) {
                    SduiTitleImage(image: image, title: title, provider: provider)
                }
            } else if let color, let title {
                ToolbarItem(placement: .principal) {
                    Text(verbatim: title)
                        .font(.headline)
                        .lineLimit(1)
                        .foregroundStyle(color)
                        .accessibilityAddTraits(.isHeader)
                }
            }
        }
    }
}

/// 題の画像。高さの上限と比で大きさを決め、入らなければ比を保って縮める。読み上げは題（無ければ読まない）。
/// 文字の大きさ・太さは OS のタイトルにする（アプリのローダーが、取れなかった画像の代わりに `alt` を描くとき題の形になる）。
struct SduiTitleImage: View {
    let image: SduiNavigationBar.TitleImage
    let title: String?
    let provider: SduiImageProvider

    var body: some View {
        let height = SduiNavigationBar.TitleImage.maxHeight
        // 極端な比でも、長さの上限を超える枠を求めない（`image` の比の枠と同じ決め方）。
        let width = min(height * image.aspectRatio, SduiAspectRatioFit.limit)
        let name = title.flatMap { $0.isEmpty ? nil : $0 }
        let picture = AspectRatioFrame(ratio: image.aspectRatio) { Color.clear }
            .overlay { provider(SduiComponent.Image(url: image.url, contentMode: .fit, alt: name)) }
            .frame(minWidth: 0, idealWidth: width, maxWidth: width, minHeight: 0, idealHeight: height, maxHeight: height)
            .font(.headline)
        if let name {
            picture
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(verbatim: name))
                .accessibilityAddTraits(.isHeader)
        } else {
            picture.accessibilityHidden(true)
        }
    }
}

/// タイトルの出し方（仕様 1.4 節の `titleDisplay`）。`titleDisplay` は式を書けず、ドキュメントの中で変わらないので、
/// 条件で付けても中身は作り直さない。
private struct TitleDisplay: ViewModifier {
    let display: SduiNavigation.TitleDisplay

    @ViewBuilder
    func body(content: Content) -> some View {
        switch display {
        case .inline: content.navigationBarTitleDisplayMode(.inline)
        case .large: content.navigationBarTitleDisplayMode(.large)
        }
    }
}

/// `hidden` のときだけ隠す（既定の `visible`・`auto` はアプリの設定に任せる）。`bar`・`back` は式を書けず、
/// ドキュメントの中で変わらないので、条件で付けても中身は作り直さない。
private struct HiddenParts: ViewModifier {
    let bar: Bool
    let back: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
        switch (bar, back) {
        case (true, true): content.toolbar(.hidden, for: .navigationBar).navigationBarBackButtonHidden(true)
        case (true, false): content.toolbar(.hidden, for: .navigationBar)
        case (false, true): content.navigationBarBackButtonHidden(true)
        case (false, false): content
        }
    }
}
#endif
#endif
