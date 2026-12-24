#if canImport(SwiftUI)
import Foundation
import SduiNativeCore
import SwiftUI

/// アプリの骨格（仕様 18 節）の下のタブ。iOS の標準の `TabView` でタブを並べ、タブごとに ``SduiNavigationHost`` と同じ
/// 画面の履歴（`NavigationStack` とシート）を持つ（タブを切り替えても、ほかのタブの履歴と画面の状態は残る）。
///
/// ```swift
/// let app = try SduiAppDocument.parse(data)
/// SduiTabHost(app: app, env: ["unread": 3]) { entry, navigator in
///     MyScreen(route: entry.route, params: entry.params)   // SduiView(document:env:) で描く
/// }
/// .sduiActionHandler(MyHandler())
/// ```
///
/// - 選んでいるタブをもう一度押すと、そのタブの最初の画面に戻る。
/// - `navigate` の `presentation: "root"` で、`route` がタブの最初の画面なら、そのタブに移る（18.1 節）。ほかの `navigate`・`back` は
///   選んでいるタブの履歴に当てる（``SduiNavigationHost`` と同じ。`canOpen` が断った行き先と、最初の画面の `back` はアプリのハンドラへ）。
/// - ラベルとバッジの式は `env` で評価する（未読の件数など、アプリが持つ値を入れる）。
/// - `link` に URL を渡すと、骨格の `links`（仕様 18.2 節）で行き先を決め、選んでいるタブからの JSON の `navigate` と同じく開く
///   （`root` でタブの最初の画面ならそのタブに移る）。結果は `onLink` に届く（下の ``init(app:env:canOpen:link:onLink:screen:)``）。
/// - 履歴はこのビューが持つ（`app` のタブの並びが変わったら初めから。プロセスの作り直しの後には戻さない）。
/// - タブごとに自分の `NavigationStack` を持つので、``SduiNavigationHost`` の画面（`NavigationStack` の中）には置かない
///   （入れ子の `NavigationStack` は iOS が扱えない）。一覧から開くなら `fullScreenCover` などで出す。
public struct SduiTabHost<Screen: View>: View {
    private let app: SduiAppDocument
    private let env: JsonValue
    private let canOpen: @MainActor (String) -> Bool
    private let link: String?
    private let onLink: @MainActor (String, Bool) -> Void
    private let screen: @MainActor (SduiNavigationStack.Entry, SduiNavigator) -> Screen
    /// 最後に開いた `link`。タブの並びで作り直す中身（`.id(...)`）の外に置き、作り直しで開き直さない（仕様 18.2 節）。
    @State private var handledLink: String?

    /// - Parameters:
    ///   - app: アプリの骨格。
    ///   - env: ラベルとバッジの式の `env`。
    ///   - canOpen: `navigate` の `route` をここで開くか。`false` ならアプリのハンドラに回す。
    ///   - screen: 履歴の 1 項目の画面。アプリのコードから移るときは ``SduiNavigator`` を使う。
    public init(
        app: SduiAppDocument,
        env: JsonValue = .object([:]),
        canOpen: @escaping @MainActor (String) -> Bool = { _ in true },
        @ViewBuilder screen: @escaping @MainActor (SduiNavigationStack.Entry, SduiNavigator) -> Screen
    ) {
        self.init(app: app, env: env, canOpen: canOpen, link: nil, screen: screen)
    }

    /// URL から画面を開くホスト（仕様 18.2 節）。`link` が `nil` なら、上の init と同じ。
    ///
    /// ```swift
    /// @State private var link: String?
    ///
    /// SduiTabHost(app: app, link: link, onLink: { url, opened in
    ///     link = nil                                  // 同じ URL がもう一度来ても開けるように、受け取ったら消す
    ///     if !opened, let url = URL(string: url) { openURL(url) }   // 当たらなければブラウザで開くなど（アプリが決める）
    /// }) { entry, navigator in MyScreen(route: entry.route, params: entry.params) }
    /// .onOpenURL { link = $0.absoluteString }
    /// ```
    ///
    /// - `link` が `nil` でない値になったとき（最初に出たときも）、骨格の `links` の ``SduiDeepLinks/match(_:canOpen:)`` に
    ///   `canOpen` を渡して行き先を決め、選んでいるタブからの JSON の `navigate` と同じく開く（`presentation: "root"` でタブの最初の
    ///   画面ならそのタブに移る。18.1 節。ほかは選んでいるタブの履歴に積む）。
    /// - 開いたら `onLink(url, true)`。当たらない・`canOpen` が断った・上限で積めなかったときは `onLink(url, false)`（アプリが
    ///   ブラウザで開くなど）。
    /// - 同じ値のままでは 2 回開かない（描き直し・ほかの引数の変化・出し直し・タブの並びの作り直しでも）。`link` を `nil` に戻すと、
    ///   次に同じ URL が来たら開く。アプリは `onLink` で自分の値を `nil` に戻す。
    /// - 最後に入れた値が勝つ。開く前に別の値・`nil` に変わった URL は開かず、`onLink` も呼ばない。まだ開いていない URL は保存しない
    ///   （プロセスの作り直しの後には戻さない）。
    ///
    /// - Parameters:
    ///   - app: アプリの骨格。
    ///   - env: ラベルとバッジの式の `env`。
    ///   - canOpen: `navigate` の `route` をここで開くか。`false` ならアプリのハンドラに回す。URL の行き先にも使う。
    ///   - link: 開く URL（`nil` なら何もしない）。
    ///   - onLink: `link` を開いたか（URL と、開けたら `true`）。
    ///   - screen: 履歴の 1 項目の画面。アプリのコードから移るときは ``SduiNavigator`` を使う。
    public init(
        app: SduiAppDocument,
        env: JsonValue = .object([:]),
        canOpen: @escaping @MainActor (String) -> Bool = { _ in true },
        link: String?,
        onLink: @escaping @MainActor (String, Bool) -> Void = { _, _ in },
        @ViewBuilder screen: @escaping @MainActor (SduiNavigationStack.Entry, SduiNavigator) -> Screen
    ) {
        self.app = app
        self.env = env
        self.canOpen = canOpen
        self.link = link
        self.onLink = onLink
        self.screen = screen
    }

    public var body: some View {
        // タブの並び（id と最初の画面）が変わったら、履歴も画面の状態も初めからにする（同じ id のタブでも作り直す）。
        SduiTabHostContent(
            app: app, env: env, canOpen: canOpen, link: link, handledLink: $handledLink, onLink: onLink, screen: screen
        )
            .id(SduiTabModel.shape(of: app))
    }
}

/// ``SduiTabHost`` の中身。タブの並びごとに作り直す（``SduiTabModel`` を持つ）。
private struct SduiTabHostContent<Screen: View>: View {
    let app: SduiAppDocument
    let env: JsonValue
    let canOpen: @MainActor (String) -> Bool
    let link: String?
    @Binding var handledLink: String?
    let onLink: @MainActor (String, Bool) -> Void
    let screen: @MainActor (SduiNavigationStack.Entry, SduiNavigator) -> Screen
    @StateObject private var model: SduiTabModel
    @StateObject private var iconImages = SduiTabIconModel()

    @Environment(\.sduiActionHandler) private var outer
    @Environment(\.sduiTheme) private var theme
    @Environment(\.sduiFunctions) private var functions
    @Environment(\.sduiStrings) private var strings
    @Environment(\.sduiIssueReporter) private var report
    @Environment(\.sduiIcons) private var icons
    @Environment(\.colorScheme) private var systemScheme

    init(
        app: SduiAppDocument,
        env: JsonValue,
        canOpen: @escaping @MainActor (String) -> Bool,
        link: String?,
        handledLink: Binding<String?>,
        onLink: @escaping @MainActor (String, Bool) -> Void,
        screen: @escaping @MainActor (SduiNavigationStack.Entry, SduiNavigator) -> Screen
    ) {
        self.app = app
        self.env = env
        self.canOpen = canOpen
        self.link = link
        _handledLink = handledLink
        self.onLink = onLink
        self.screen = screen
        _model = StateObject(wrappedValue: SduiTabModel(app: app))
    }

    var body: some View {
        let _ = model.update(outer: outer, canOpen: canOpen)
        let model = model
        let screen = screen
        let scope = SduiScope(values: ["env": env], functions: functions, strings: strings)
        // ラベル・バッジと履歴を、同じ時に読んだ組にして並べる（数が違えば短い方に合わせる。並びごとに作り直すので同じ数）。
        let items = app.resolve(in: scope, report: report)
        let pairs = Array(zip(items, model.tabs).enumerated())
        // バーの色の `@color/…` は、固定した見た目（無ければ端末の見た目）のテーマの色で引く（仕様 18 節）。
        let scheme = model.selectedScreenScheme ?? fixedScheme ?? (systemScheme == .dark ? .dark : .light)
        let tabBar = app.tabBar?.resolved(theme: theme, scheme: scheme, report: report)
        let navigationBar = app.navigationBar?.resolved(theme: theme, scheme: scheme, report: report)
        TabView(selection: Binding(get: { model.selected }, set: { model.select($0) })) {
            ForEach(pairs, id: \.element.0.id) { index, pair in
                let (item, tab) = pair
                // 上のバーの色（仕様 18 節の navigationBar）は、NavigationStack の中の画面ごとに掛ける（積んだ画面・シートも同じ色）。
                SduiNavigationLayer(model: tab, layer: 0, fallback: nil) {
                    AnyView(screen($0, SduiNavigator(model: tab)).modifier(SduiNavigationBarColors(navigationBar: navigationBar)))
                }
                    .environment(\.sduiActionHandler, tab)
                    .environment(\.sduiTabSelected, index == model.selected)
                    // 上のバーのボタンの色（仕様 18 節の navigationBar.tint）。NavigationStack に掛け、戻るボタンとバーのボタンに効かせる
                    // （画面の中身には SduiNavigationBarModifier がアプリの既定の色を戻す）。タブのバーの色より内側に掛けて勝たせる。
                    .modifier(SduiNavigationBarTint(tint: navigationBar?.tint?.swiftUI))
                    .modifier(SduiTabBarColors(tabBar: tabBar))
                    // 取れた画像は値で渡す（モデルの参照を渡すと、後から取れたときに名札が描き直されないことがある）。
                    .tabItem {
                        TabLabel(
                            item: item, selected: index == model.selected, icons: icons,
                            picture: iconImages.image(for: item, selected: index == model.selected)
                        )
                    }
                    // 枝を作らない（バッジの有り無しが変わっても、タブの中の画面を作り直さない）。空文字は印だけ
                    // （`TabView` は空のバッジを描かないので、空白 1 つで小さな印にする）。
                    .badge(item.badge.map { SwiftUI.Text(verbatim: $0.isEmpty ? " " : $0) })
                    .tag(index)
            }
        }
        // 選んでいるタブの色（仕様 18 節の tabBar.tint）。中の画面には SduiTabBarColors で既定の色を戻す。
        .tint(tabBar?.tint?.swiftUI)
        // 骨格の appearance（無ければテーマの appearance）で見た目を固定したら、タブのバーを含めた画面全体をその見た目にする
        // （仕様 15.3・18 節）。
        // 選んでいるタブのいちばん上の画面が見た目を固定したら（navigation.appearance。仕様 1.4 節）、それが勝つ。
        .modifier(SduiHostColorScheme(scheme: model.selectedScreenScheme ?? fixedScheme))
        .modifier(SduiTabIconLoading(tabs: items, selected: model.selected, model: iconImages))
        // URL から開く（仕様 18.2 節）。選んでいるタブからの navigate と同じ。
        .modifier(SduiLinkOpener(link: link, handled: $handledLink) { [app, canOpen, onLink] url in
            onLink(url, model.open(url, links: app.links, canOpen: canOpen))
        })
    }

    private var fixedScheme: SduiColorScheme? {
        switch app.appearance {
        case nil: theme?.fixedScheme
        case .system?: nil
        case .light?: .light
        case .dark?: .dark
        }
    }
}

/// 上のバーの色（仕様 18 節の `navigationBar`）。`NavigationStack` の中の画面に掛ける（`toolbarBackground` は中から効く）。
/// ボタンと題の色は画面の `SduiNavigationBarModifier` に渡す（ボタンの色は `NavigationStack` の `tint` で、画面の中身には
/// アプリの既定の色を戻す。題の色はバーの真ん中に題を描いて付ける）。
private struct SduiNavigationBarColors: ViewModifier {
    let navigationBar: SduiAppNavigationBar?

    func body(content: Content) -> some View {
        #if os(iOS)
        let colors = SduiNavigationBarContentColors(tint: navigationBar?.tint?.swiftUI, title: navigationBar?.title?.swiftUI)
        let passed = content.environment(\.sduiNavigationBarContentColors, colors)
        // 背景を決めないときは何も掛けない（OS の既定のバーのまま）。骨格を読み直さない限り枝は変わらない。
        if let background = navigationBar?.background {
            // 出し方は画面の barStyle に従う（仕様 1.4 節。書いていなければいつも出す）。
            passed.sduiNavigationBarBackground(background.swiftUI)
        } else {
            passed
        }
        #else
        content
        #endif
    }
}

/// 上のバーのボタンの色（仕様 18 節の `navigationBar.tint`）。`NavigationStack` に掛ける。色が無ければ何も掛けない。
private struct SduiNavigationBarTint: ViewModifier {
    let tint: Color?

    @ViewBuilder
    func body(content: Content) -> some View {
        if let tint {
            content.tint(tint)
        } else {
            content
        }
    }
}

/// タブのバーの色（仕様 18 節の `tabBar`）。`TabView` の子に掛ける（iOS 16 の `toolbarBackground` は子から効く）。
/// `tint` を `TabView` に掛けると中の画面にも伝わるので、色を決めたときは中の画面の色をアプリの既定（`accentColor`）に戻す。
private struct SduiTabBarColors: ViewModifier {
    let tabBar: SduiAppTabBar?

    func body(content: Content) -> some View {
        let tinted = content.tint(tabBar?.tint == nil ? nil : Color.accentColor)
        #if os(iOS)
        // 背景を決めないときは何も掛けない（OS の既定の半透明のバーのまま）。骨格を読み直さない限り枝は変わらない。
        if let background = tabBar?.background {
            tinted
                .toolbarBackground(background.swiftUI, for: .tabBar)
                .toolbarBackground(.visible, for: .tabBar)
        } else {
            tinted
        }
        #else
        tinted
        #endif
    }
}

/// タブのアイコンと名前。画像（`iconImage`）が取れていればそれ、無ければ名前の絵。アイコンの名前の決め方はコアの ``SduiAppTab/iconName(selected:exists:)``（アプリの絵か組み込みにあるか）。
private struct TabLabel: View {
    let item: SduiAppTab
    let selected: Bool
    let icons: [[Unicode.Scalar]: Image]
    /// 取れた画像（`iconImage`）。無ければ `nil`。
    let picture: CGImage?

    var body: some View {
        if let picture {
            Label { SwiftUI.Text(verbatim: item.label) } icon: { SduiTabIconImage.image(picture) }
        } else if let name = item.iconName(selected: selected, exists: exists), let image = image(name) {
            Label { SwiftUI.Text(verbatim: item.label) } icon: { image }
        } else if item.iconImage != nil, let placeholder = SduiTabIconImage.placeholder {
            Label { SwiftUI.Text(verbatim: item.label) } icon: { SduiTabIconImage.image(placeholder) }
        } else {
            SwiftUI.Text(verbatim: item.label)
        }
    }

    private func exists(_ name: String) -> Bool {
        icons[Array(name.unicodeScalars)] != nil || SduiBuiltInIcons.symbol(for: name) != nil
    }

    private func image(_ name: String) -> Image? {
        if let custom = icons[Array(name.unicodeScalars)] { return custom.renderingMode(.template) }
        return SduiBuiltInIcons.symbol(for: name).map { Image(systemName: $0) }
    }
}

/// 選んでいるタブと、タブごとの履歴（``SduiNavigationModel``）を持つ。タブの移動はコアの ``SduiTabNavigation`` で決める。
@MainActor
final class SduiTabModel: ObservableObject {
    @Published private(set) var selected: Int {
        didSet { selectedScreenScheme = tabs.indices.contains(selected) ? tabs[selected].topScreenScheme : nil }
    }
    /// 選んでいるタブの、下の層のいちばん上の画面の見た目（仕様 1.4 節の `navigation.appearance`）。
    @Published private(set) var selectedScreenScheme: SduiColorScheme?
    let tabs: [SduiNavigationModel]
    private let roots: [SduiTabNavigation.Root]

    init(app: SduiAppDocument) {
        let navigation = SduiTabNavigation(app: app)
        roots = navigation.roots
        selected = navigation.selected
        tabs = navigation.stacks.map { SduiNavigationModel(stack: $0) }
        tabs.forEach(wire)
    }

    /// 描くたびに呼ぶ。外側のハンドラと `canOpen` を各タブに渡す（並びが変わったときは、入れ物ごと作り直す）。
    func update(outer: (any SduiActionHandler)?, canOpen: @escaping @MainActor (String) -> Bool) {
        for tab in tabs where outer as AnyObject? !== tab { tab.update(outer: outer, canOpen: canOpen) }
    }

    /// URL を `links` で当てて、選んでいるタブからの `navigate` と同じく開く（仕様 18.2 節）。開けたら `true`。
    func open(_ url: String, links: SduiDeepLinks, canOpen: @MainActor (String) -> Bool) -> Bool {
        guard tabs.indices.contains(selected) else { return false }
        return SduiNavigator(model: tabs[selected]).open(url, links: links, canOpen: canOpen)
    }

    /// 下のタブを押した（同じタブならその最初の画面に戻る）。
    func select(_ index: Int) {
        apply { $0.select(index) }
    }

    private func wire(_ tab: SduiNavigationModel) {
        tab.onTopScreenScheme = { [weak self] tab in
            guard let self, self.tabs.indices.contains(self.selected), self.tabs[self.selected] === tab else { return }
            self.selectedScreenScheme = tab.topScreenScheme
        }
        tab.intercept = { [weak self, weak tab] route, params, presentation in
            guard let self, let current = self.current else { return nil }
            // タブの移動（root でタブの最初の画面）と、選んでいないタブの画面からの navigate は、コアが選んでいるタブに当てる
            // （18.1 節。完了のモーダルの「root でマイページ → 注文の履歴」の 2 つ目は、移った先のタブに積む）。
            let fromSelected = self.tabs.indices.contains(self.selected) && self.tabs[self.selected] === tab
            guard current.switchesTab(route, presentation: presentation) || !fromSelected else { return nil }
            self.apply { $0.navigate(route, params: params, presentation: presentation) }
            return true
        }
    }

    /// 今の選択と各タブの履歴から作ったコアの値（数が合わなければ `nil`。作り直しの途中だけ）。
    private var current: SduiTabNavigation? {
        SduiTabNavigation.restore(roots: roots, stacks: tabs.map(\.stack), selected: selected)
    }

    /// 今の履歴からコアの値を作って `operation` を当て、変わったタブの履歴と選択を書き戻す。
    private func apply(_ operation: (inout SduiTabNavigation) -> Bool) {
        guard var navigation = current else { return }
        guard operation(&navigation) else { return }
        // 選んでいるタブのままの変化だけを、開いた・閉じた画面の移り方で動かす（タブを移るときは tabTransition の動き）。
        let staying = navigation.selected == selected
        for (index, (tab, stack)) in zip(tabs, navigation.stacks).enumerated() {
            tab.replace(stack, moves: staying && index == selected)
        }
        if navigation.selected != selected { selected = navigation.selected }
    }

    /// タブの並びの印（id・最初の画面の route・params）。コードポイントの並びで持つ（正規化しない。コアと Kotlin と同じ）。
    nonisolated static func shape(of app: SduiAppDocument) -> [[[Unicode.Scalar]]] {
        app.tabs.map { [Array($0.id.unicodeScalars), Array($0.route.unicodeScalars), Array($0.params.canonicalJSON.unicodeScalars)] }
    }
}
#endif
